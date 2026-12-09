const express = require('express');
const { deductRecipeInventory } = require('../services/menu');
const { deductToppingInventory, applyLoyaltyPoints } = require('../services/kiosk-orders');
const { requireCashier } = require('../auth');
const { toppingSql, parseToppingIds } = require('./kiosk-orders');
const { parseDrinkOptions, customizationNotes } = require('../../public/js/shared/drink-options');
const { buildToppingCatalog, inventoryDemand } = require('../../public/js/shared/toppings');
const { applyReward, pointsEarned } = require('../../public/js/shared/rewards');
const { TAX_RATE, roundMoney } = require('../../public/js/shared/money');
const { listPromotions } = require('../services/promotions');
const { applyPromotions } = require('../../public/js/shared/promotions');

// Same deal math as the kiosk: one best offer per drink, then size and toppings.
function priceCashierDeals(items, menuById, promotions) {
    if (!promotions.length) return { priced: false, full: 0, discount: 0, discounts: [] };
    const pricedById = new Map();
    const pricedItems = [];
    let fullCents = 0;
    for (const item of items) {
        const menu = menuById.get(item.menu_item_id);
        const price = Number(menu?.price);
        if (!Number.isFinite(price)) return { priced: false, full: 0, discount: 0, discounts: [] };
        const options = parseDrinkOptions(item);
        const toppingCents = item.toppings.reduce((sum, topping) => sum + Math.round(Number(topping.price) * 100), 0);
        const configured = Math.round(price * 100) + (options ? options.extraCents : 0) + toppingCents;
        const quantity = item.quantity;
        fullCents += configured * quantity;
        let priced = pricedById.get(item.menu_item_id);
        if (!priced) {
            priced = {
                menu_item_id: item.menu_item_id,
                name: menu.name,
                category: menu.category,
                price,
                quantity: 0,
                units: []
            };
            pricedById.set(item.menu_item_id, priced);
            pricedItems.push(priced);
        }
        priced.quantity += quantity;
        for (let count = 0; count < quantity; count += 1) priced.units.push(configured);
    }
    const promotionPricing = applyPromotions(pricedItems, promotions);
    return {
        priced: true,
        full: fullCents / 100,
        discount: promotionPricing.discount,
        discounts: promotionPricing.discounts
    };
}

function createCashierRouter({ pool, menuSchemaReady = Promise.resolve(), promotionsSchemaReady = Promise.resolve() }) {
    const router = express.Router();
    router.post('/api/cashier/order', requireCashier, async (req, res) => {
        const { cashier_id, payment_method, items, subtotal, tax, total, reward_id } = req.body;
        const rawCustomerId = req.body.customer_id;
        const customerId = rawCustomerId == null || rawCustomerId === '' ? null : Number(rawCustomerId);
        const rewardId = reward_id == null || reward_id === '' ? null : reward_id;

        if (customerId != null && (!Number.isInteger(customerId) || customerId <= 0)) {
            return res.status(400).json({ error: 'customer_id must be a loyalty account' });
        }
        if (rewardId != null && (typeof rewardId !== 'string' || !applyReward(0, rewardId))) {
            return res.status(400).json({ error: 'Unknown reward' });
        }
        if (rewardId && !customerId) {
            return res.status(400).json({ error: 'A reward requires a rewards phone number' });
        }

        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: 'Order must contain at least one item.' });
        }

        if (total === undefined || isNaN(parseFloat(total))) {
            return res.status(400).json({ error: 'Order must contain a valid total.' });
        }

        const customerName = typeof req.body.customer_name === 'string' ? req.body.customer_name.trim() : '';
        if (!customerName || customerName.length > 80) {
            return res.status(400).json({ error: 'Enter a customer name.' });
        }

        let catalogById;
        let activePromotions = [];
        try {
            await menuSchemaReady;
            const toppingResult = await pool.query({ text: toppingSql, query_timeout: 5000 });
            catalogById = new Map(buildToppingCatalog(toppingResult.rows).map((topping) => [topping.menu_item_id, topping]));
        } catch (err) {
            console.error('Error loading cashier toppings', err);
            return res.status(500).json({ error: 'Unable to load toppings' });
        }
        try {
            await promotionsSchemaReady;
            activePromotions = await listPromotions(pool, { activeOnly: true });
        } catch (err) {
            console.error('Error loading cashier deals', err);
            return res.status(503).json({ error: 'Deals could not be checked. Please try again.' });
        }

        const ordered = [];
        for (const item of items) {
            const toppingIds = parseToppingIds(item && item.toppings);
            if (!toppingIds) {
                return res.status(400).json({ error: 'Each drink can include each topping once' });
            }
            const toppings = toppingIds.map((id) => catalogById.get(id));
            if (toppings.some((topping) => !topping)) {
                return res.status(400).json({ error: 'One or more toppings are not available' });
            }
            ordered.push({ ...item, toppings });
        }

        let client;
        try {
            client = await pool.connect();
        } catch (connErr) {
            console.error('Database connection error in POST /api/cashier/order:', connErr.message);
            return res.status(503).json({
                error: 'Database connection failed. Ensure TAMU VPN is active if connecting to TAMU AWS.',
                details: connErr.message
            });
        }

        try {
            // Begin Transaction
            await client.query('BEGIN');

            // 1. Insert master order row matching the real orders table schema
            const orderResult = await client.query({
                text: `INSERT INTO orders (
                    order_id, employee_id, order_timestamp, total_price, tax, tip, payment_method, status, source, customer_name
                )
                VALUES (
                    (SELECT COALESCE(MAX(order_id), 0) + 1 FROM orders),
                    $1, (NOW() AT TIME ZONE 'UTC'), $2, $3, 0, $4, 'pending', 'Cashier', $5
                )
                RETURNING order_id, total_price, order_timestamp`,
                values: [1, parseFloat(total) || 0, parseFloat(tax) || 0, payment_method || 'Card', customerName],
                query_timeout: 5000
            });

            const newOrderId = orderResult.rows[0].order_id;

            // 2. Fetch menu items to map item names or menu_item_ids
            const menuResult = await client.query({
                text: 'SELECT menu_item_id, LOWER(name) AS lower_name, name, price, category FROM menu_item WHERE deleted_at IS NULL',
                query_timeout: 5000
            });
            const menuRows = menuResult.rows;

            function findMenuItemId(item) {
                if (item.menu_item_id && Number.isInteger(Number(item.menu_item_id))) {
                    const id = Number(item.menu_item_id);
                    return menuRows.some(menuItem => menuItem.menu_item_id === id) ? id : null;
                }
                const target = (item.name || '').trim().toLowerCase();
                const exact = menuRows.find(m => m.lower_name === target);
                if (exact) return exact.menu_item_id;

                const partial = menuRows.find(m => target.includes(m.lower_name) || m.lower_name.includes(target));
                if (partial) return partial.menu_item_id;

                return null;
            }

            // 3. Insert line items into order_item (singular, matching KDS and DB schema)
            const resolvedItems = [];
            for (const item of ordered) {
                const menuItemId = findMenuItemId(item);
                if (menuItemId === null) {
                    throw Object.assign(new Error('One or more drinks are no longer on the menu. Reload the menu before ordering.'), { statusCode: 409 });
                }
                const qty = parseInt(item.quantity, 10) || 1;
                const options = parseDrinkOptions(item);
                const customizations = [
                    ...(options ? customizationNotes(options) : []),
                    ...item.toppings.map((topping) => topping.name)
                ];
                resolvedItems.push({ ...item, menu_item_id: menuItemId, quantity: qty });

                await client.query({
                    text: `INSERT INTO order_item (order_item_id, order_id, menu_item_id, quantity, customizations)
                        VALUES (
                            (SELECT COALESCE(MAX(order_item_id), 0) + 1 FROM order_item),
                            $1, $2, $3, $4::jsonb
                        )`,
                    values: [newOrderId, menuItemId, qty, customizations.length ? JSON.stringify(customizations) : null],
                    query_timeout: 5000
                });
            }

            // Prefer exact recipe quantities; retain the fallback for legacy items
            // without recipes. Never apply both methods to the same drink.
            const recipeItemIds = await deductRecipeInventory(client, resolvedItems);
            await deductToppingInventory(client, inventoryDemand(resolvedItems));
            for (const item of resolvedItems) {
                if (recipeItemIds.has(item.menu_item_id)) continue;
                const qty = parseInt(item.quantity, 10) || 1;
                const itemNameLower = (item.name || '').toLowerCase();
                const itemCodeLower = (item.code || '').toLowerCase();

                // A. Deduct Cups for every ordered drink
                await client.query(`
                    UPDATE inventory_item
                    SET current_fill_level = GREATEST(0, current_fill_level - $1)
                    WHERE LOWER(name) LIKE '%cup%';
                `, [qty]);

                // B. Deduct Boba / Pearls if drink or toppings use pearls
                if (itemNameLower.includes('pearl') || itemNameLower.includes('boba') || itemCodeLower.includes('tp-01')) {
                    await client.query(`
                        UPDATE inventory_item
                        SET current_fill_level = GREATEST(0, current_fill_level - $1)
                        WHERE LOWER(name) LIKE '%boba%' OR LOWER(name) LIKE '%pearl%' OR LOWER(name) LIKE '%tapioca%';
                    `, [qty]);
                }

                // C. Deduct Milk for milk teas and specialty dairy
                if (itemNameLower.includes('milk') || itemNameLower.includes('latte')) {
                    await client.query(`
                        UPDATE inventory_item
                        SET current_fill_level = GREATEST(0, current_fill_level - $1)
                        WHERE LOWER(name) LIKE '%milk%' OR LOWER(name) LIKE '%dairy%';
                    `, [qty]);
                }

                // D. Deduct Tea Base
                if (itemNameLower.includes('tea') || itemNameLower.includes('oolong') || itemNameLower.includes('matcha')) {
                    await client.query(`
                        UPDATE inventory_item
                        SET current_fill_level = GREATEST(0, current_fill_level - $1)
                        WHERE LOWER(name) LIKE '%tea%' OR LOWER(name) LIKE '%leaves%';
                    `, [qty]);
                }

                // E. Deduct Taro
                if (itemNameLower.includes('taro')) {
                    await client.query(`
                        UPDATE inventory_item
                        SET current_fill_level = GREATEST(0, current_fill_level - $1)
                        WHERE LOWER(name) LIKE '%taro%';
                    `, [qty]);
                }

                // F. Deduct Pudding & Jelly
                if (itemNameLower.includes('pudding') || itemCodeLower.includes('tp-02')) {
                    await client.query(`
                        UPDATE inventory_item
                        SET current_fill_level = GREATEST(0, current_fill_level - $1)
                        WHERE LOWER(name) LIKE '%pudding%';
                    `, [qty]);
                }
                if (itemNameLower.includes('jelly') || itemCodeLower.includes('tp-03')) {
                    await client.query(`
                        UPDATE inventory_item
                        SET current_fill_level = GREATEST(0, current_fill_level - $1)
                        WHERE LOWER(name) LIKE '%jelly%';
                    `, [qty]);
                }
            }

            // Check for low stock warnings after deduction
            const lowStockCheck = await client.query(`
                SELECT name, current_fill_level, reorder_threshold
                FROM inventory_item
                WHERE current_fill_level <= reorder_threshold;
            `);

            if (lowStockCheck.rowCount > 0) {
                console.warn(`[Inventory Alert] Low stock detected after Order #${newOrderId}:`,
                    lowStockCheck.rows.map(r => `${r.name} (${r.current_fill_level}/${r.reorder_threshold})`).join(', ')
                );
            }

            const menuById = new Map(menuRows.map((row) => [row.menu_item_id, row]));
            const deals = priceCashierDeals(resolvedItems, menuById, activePromotions);
            const clientSubtotal = roundMoney(parseFloat(subtotal) || 0);
            const dealMismatch = Object.assign(
                new Error('Prices or deals changed. Review the ticket and send the order again.'),
                { statusCode: 409, activePromotions }
            );
            if (activePromotions.length && !deals.priced) throw dealMismatch;
            if (deals.priced && clientSubtotal !== roundMoney(deals.full)) throw dealMismatch;
            const pricedSubtotal = deals.priced ? roundMoney(deals.full) : clientSubtotal;
            const applied = applyReward(roundMoney(pricedSubtotal - deals.discount), rewardId);
            const discounted = roundMoney(pricedSubtotal - deals.discount - applied.discount);
            const expectedTax = roundMoney(discounted * TAX_RATE);
            const expectedTotal = roundMoney(discounted + expectedTax);
            if (roundMoney(parseFloat(tax) || 0) !== expectedTax || roundMoney(parseFloat(total) || 0) !== expectedTotal) {
                throw dealMismatch;
            }
            if (deals.priced) {
                await client.query({
                    text: `UPDATE orders SET total_price = $1, tax = $2, promotion_discount = $3, promotion_details = $4::jsonb
                        WHERE order_id = $5`,
                    values: [expectedTotal, expectedTax, deals.discount, JSON.stringify(deals.discounts), newOrderId],
                    query_timeout: 5000
                });
            }

            let loyalty = null;
            if (customerId) {
                loyalty = await applyLoyaltyPoints(client, {
                    customerId,
                    orderId: newOrderId,
                    pointsSpent: applied.points,
                    pointsEarned: pointsEarned(pricedSubtotal),
                    rewardReason: applied.label ? `Redeemed ${applied.label}` : ''
                });
            }

            // Commit Transaction (Atomically commits master order, line items, and inventory deductions)
            await client.query('COMMIT');

            console.log(`Order #${newOrderId} committed successfully with inventory stock deducted.`);

            res.status(201).json({
                success: true,
                order_id: newOrderId,
                message: `Order #${newOrderId} placed successfully and inventory updated!`,
                low_stock_alerts: lowStockCheck.rows,
                order: orderResult.rows[0],
                ...(loyalty ? { points_earned: loyalty.points_earned, points_remaining: loyalty.points_remaining } : {})
            });

        } catch (txErr) {
            console.error('Transaction error in POST /api/cashier/order, rolling back:', txErr);
            try {
                await client.query('ROLLBACK');
            } catch (rbErr) {
                console.error('Error during ROLLBACK:', rbErr);
            }

            if (txErr.statusCode === 400 || txErr.statusCode === 404 || txErr.statusCode === 409) {
                return res.status(txErr.statusCode).json({
                    error: txErr.message,
                    ...(txErr.activePromotions ? { active_promotions: txErr.activePromotions } : {})
                });
            }
            res.status(500).json({
                error: 'Failed to process order transaction.',
                details: txErr.message
            });
        } finally {
            if (client) {
                client.release();
            }
        }
    });
    return router;
}

module.exports = { createCashierRouter };
