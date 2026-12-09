const express = require('express');
const { applyReward, pointsEarned } = require('../../public/js/shared/rewards');
const { TAX_RATE: SALES_TAX_RATE, roundMoney } = require('../../public/js/shared/money');
const { insertKioskOrder } = require('../services/kiosk-orders');
const { listPromotions } = require('../services/promotions');
const { applyPromotions } = require('../../public/js/shared/promotions');
const { categoryFor } = require('../../public/js/shared/menu');
const { buildToppingCatalog, toppingChargeCents, inventoryDemand } = require('../../public/js/shared/toppings');
const { parseDrinkOptions, customizationNotes, sizeChargeCents, sizeExtraCents, validateDrinkRules } = require('../../public/js/shared/drink-options');

const toppingSql = `SELECT m.menu_item_id, m.name AS topping_name, m.price, m.category,
        i.inventory_item_id, i.name AS ingredient_name, i.current_fill_level, r.quantity_required
    FROM menu_item m
    JOIN recipe r ON r.menu_item_id = m.menu_item_id
    JOIN inventory_item i ON i.inventory_item_id = r.inventory_item_id
    WHERE m.deleted_at IS NULL
    ORDER BY m.name, i.name`;

function parseToppingIds(value) {
    if (value == null) return [];
    if (!Array.isArray(value) || value.length > 20) return null;
    const ids = [];
    const seen = new Set();
    for (const entry of value) {
        const id = Number(entry);
        if (!Number.isInteger(id) || id <= 0 || seen.has(id)) return null;
        seen.add(id);
        ids.push(id);
    }
    ids.sort((a, b) => a - b);
    return ids;
}

function createKioskOrdersRouter({ pool, menuSchemaReady = Promise.resolve(), promotionsSchemaReady = Promise.resolve(), orderSchemaReady = Promise.resolve() }) {
    const router = express.Router();

    router.get('/api/kiosk/toppings', async (req, res) => {
        res.set('Cache-Control', 'no-store');
        try {
            await menuSchemaReady;
            const result = await pool.query({ text: toppingSql, query_timeout: 5000 });
            res.json(buildToppingCatalog(result.rows));
        } catch (err) {
            console.error('Error loading kiosk toppings', err);
            res.status(500).json({ error: 'Unable to load toppings' });
        }
    });

    router.post('/api/orders', express.json({ limit: '100kb' }), async (req, res) => {
        const { items, customer_name, total_price, order_source, customer_id, reward_id } = req.body || {};
        const customerName = typeof customer_name === 'string' ? customer_name.trim() : '';
        const rawCustomerId = customer_id == null ? '' : String(customer_id).trim();
        const parsedCustomerId = rawCustomerId === '' ? null : Number(rawCustomerId);
        const customerId = parsedCustomerId;
        const rewardId = reward_id == null || reward_id === '' ? null : reward_id;

        if (order_source !== 'kiosk') {
            return res.status(400).json({ error: 'order_source must be kiosk' });
        }
        if (customerId != null && (!Number.isInteger(customerId) || customerId <= 0)) {
            return res.status(400).json({ error: 'customer_id must be a loyalty account' });
        }
        if (rewardId != null && typeof rewardId !== 'string') {
            return res.status(400).json({ error: 'Unknown reward' });
        }
        if (rewardId && !customerId) {
            return res.status(400).json({ error: 'A reward requires a checked-in customer' });
        }
        if (!customerName || customerName.length > 80) {
            return res.status(400).json({ error: 'customer_name is required' });
        }
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: 'items are required' });
        }

        const pending = new Map();
        const drinkQty = new Map();
        for (const item of items) {
            const menuItemId = Number(item && item.menu_item_id);
            const quantity = Number(item && item.quantity);
            const toppingIds = parseToppingIds(item && item.toppings);
            const options = parseDrinkOptions(item);
            if (!Number.isInteger(menuItemId) || menuItemId <= 0) {
                return res.status(400).json({ error: 'Each item needs a menu_item_id' });
            }
            if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
                return res.status(400).json({ error: 'Each item quantity must be from 1 to 20' });
            }
            if (!toppingIds) {
                return res.status(400).json({ error: 'Each drink can include each topping once' });
            }
            if (!options) {
                return res.status(400).json({ error: 'Choose sweetness, ice, and size' });
            }
            const nextQuantity = (drinkQty.get(menuItemId) || 0) + quantity;
            if (nextQuantity > 20) {
                return res.status(400).json({ error: 'Each item quantity must be from 1 to 20' });
            }
            drinkQty.set(menuItemId, nextQuantity);
            const key = `${menuItemId}:${toppingIds.join(',')}:${options.sweetness}:${options.ice}:${options.size}`;
            const existing = pending.get(key);
            if (existing) existing.quantity += quantity;
            else pending.set(key, { menu_item_id: menuItemId, quantity, toppingIds, ...options });
        }

        try {
            await Promise.all([menuSchemaReady, promotionsSchemaReady, orderSchemaReady]);
            const [menuResult, toppingResult] = await Promise.all([
                pool.query({
                    text: 'SELECT menu_item_id, name, price, category FROM menu_item WHERE menu_item_id = ANY($1::int[]) AND deleted_at IS NULL',
                    values: [[...drinkQty.keys()]],
                    query_timeout: 5000
                }),
                pool.query({ text: toppingSql, query_timeout: 5000 })
            ]);
            if (menuResult.rowCount !== drinkQty.size) {
                return res.status(400).json({ error: 'One or more drinks are not on the menu' });
            }
            const drinks = new Map(menuResult.rows.map((row) => [Number(row.menu_item_id), row]));
            for (const menuItemId of drinkQty.keys()) {
                if (categoryFor(drinks.get(menuItemId).name, drinks.get(menuItemId).category) === 'Toppings') {
                    return res.status(400).json({ error: 'Add toppings onto a drink' });
                }
            }

            for (const line of pending.values()) {
                const drink = drinks.get(line.menu_item_id);
                const category = categoryFor(drink.name, drink.category);
                const ruleError = validateDrinkRules({
                    name: drink.name,
                    category,
                    sweetness: line.sweetness,
                    ice: line.ice,
                    size: line.size,
                    toppingCount: line.toppingIds.length
                });
                if (ruleError) {
                    return res.status(400).json({ error: ruleError });
                }
            }

            const catalog = buildToppingCatalog(toppingResult.rows);
            const catalogById = new Map(catalog.map((topping) => [topping.menu_item_id, topping]));
            const lines = [...pending.values()].map((line) => ({
                menu_item_id: line.menu_item_id,
                quantity: line.quantity,
                sweetness: line.sweetness,
                ice: line.ice,
                size: line.size,
                toppings: line.toppingIds.map((id) => catalogById.get(id))
            }));
            if (lines.some((line) => line.toppings.some((topping) => !topping))) {
                return res.status(400).json({ error: 'One or more toppings are not available' });
            }

            const pricedItems = [];
            const pricedById = new Map();
            for (const line of lines) {
                const drink = drinks.get(line.menu_item_id);
                const configuredCents = Math.round(Number(drink.price) * 100) + sizeExtraCents(line.size)
                    + line.toppings.reduce((sum, topping) => sum + Math.round(Number(topping.price) * 100), 0);
                let priced = pricedById.get(line.menu_item_id);
                if (!priced) {
                    priced = {
                        menu_item_id: drink.menu_item_id,
                        name: drink.name,
                        category: drink.category,
                        price: Number(drink.price),
                        quantity: 0,
                        units: []
                    };
                    pricedById.set(line.menu_item_id, priced);
                    pricedItems.push(priced);
                }
                priced.quantity += line.quantity;
                for (let count = 0; count < line.quantity; count += 1) priced.units.push(configuredCents);
            }
            const activePromotions = await listPromotions(pool, { activeOnly: true });
            const promotionPricing = applyPromotions(pricedItems, activePromotions);
            const toppingCharge = toppingChargeCents(lines) / 100;
            const sizeCharge = sizeChargeCents(lines) / 100;
            const subtotal = roundMoney(promotionPricing.subtotal + toppingCharge + sizeCharge);
            const rewardBase = roundMoney(promotionPricing.discountedSubtotal + toppingCharge + sizeCharge);
            const applied = applyReward(rewardBase, rewardId);
            if (!applied) {
                return res.status(400).json({ error: 'Unknown reward' });
            }
            const discountedSubtotal = roundMoney(rewardBase - applied.discount);
            const tax = roundMoney(discountedSubtotal * SALES_TAX_RATE);
            const expectedTotal = roundMoney(discountedSubtotal + tax);

            if (typeof total_price !== 'number' || !Number.isFinite(total_price) || roundMoney(total_price) !== expectedTotal) {
                return res.status(409).json({
                    error: 'Prices or deals changed. Review the updated total before placing your order again.',
                    expected_total: expectedTotal,
                    active_promotions: activePromotions,
                    menu_items: pricedItems.map(({ units, ...item }) => item),
                    toppings: catalog
                });
            }

            const savedOrder = await insertKioskOrder(pool, {
                items: lines.map((line) => {
                    const drink = drinks.get(line.menu_item_id);
                    const category = categoryFor(drink.name, drink.category);
                    const customizations = category === 'Water'
                        ? []
                        : category === 'Food'
                            ? ['Food item']
                            : [...customizationNotes(line), ...line.toppings.map((topping) => topping.name)];
                    return {
                        menu_item_id: line.menu_item_id,
                        quantity: line.quantity,
                        customizations
                    };
                }),
                toppingNeeds: inventoryDemand(lines),
                totalPrice: expectedTotal,
                tax,
                promotionDiscount: promotionPricing.discount,
                promotionDetails: promotionPricing.discounts,
                customerName,
                customerId,
                pointsSpent: applied.points,
                pointsEarned: customerId ? pointsEarned(subtotal) : 0,
                rewardReason: applied.label ? `Redeemed ${applied.label}` : ''
            });

            const payload = {
                order_id: savedOrder.order_id,
                customer_name: customerName,
                order_source: 'kiosk',
                items: pricedItems.map(({ units, ...item }) => item),
                subtotal,
                promotion_discount: promotionPricing.discount,
                promotions: promotionPricing.discounts,
                reward_discount: applied.discount,
                tax,
                total_price: expectedTotal
            };
            if (customerId) {
                payload.points_earned = savedOrder.points_earned;
                payload.points_remaining = savedOrder.points_remaining;
            }
            if (applied.points > 0) {
                payload.discount = applied.discount;
                payload.points_spent = applied.points;
            }
            res.status(201).json(payload);
        } catch (err) {
            if (err.statusCode === 404 || err.statusCode === 409) {
                return res.status(err.statusCode).json({ error: err.message });
            }
            console.error('Error saving kiosk order', err);
            res.status(500).json({ error: 'Unable to save order' });
        }
    });
    return router;
}

module.exports = { createKioskOrdersRouter, toppingSql, parseToppingIds };
