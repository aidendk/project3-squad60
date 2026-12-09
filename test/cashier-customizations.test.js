const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createCashierRouter } = require('../server/routes/cashier');
const { roundMoney, TAX_RATE } = require('../public/js/shared/money');

function cashierHandler() {
    const calls = [];
    let insertedOrderItem;
    let insertedOrder;
    const client = {
        async query(query) {
            const text = typeof query === 'string' ? query : query.text;
            calls.push(text);
            if (text.includes('INSERT INTO order_item')) insertedOrderItem = query;
            if (text.includes('INSERT INTO orders')) insertedOrder = query;
            if (text.includes('INSERT INTO orders')) {
                return { rows: [{ order_id: 12, total_price: 5.41, order_timestamp: new Date() }] };
            }
            if (text.includes('SELECT menu_item_id, LOWER(name)')) {
                return { rows: [{ menu_item_id: 1, lower_name: 'milk tea', name: 'Milk Tea' }] };
            }
            if (text.includes('points_balance')) {
                return { rows: [{ points_balance: 100 }], rowCount: 1 };
            }
            if (text.includes('SELECT name, current_fill_level, reorder_threshold')) {
                return { rows: [], rowCount: 0 };
            }
            return { rows: [], rowCount: 0 };
        },
        release() {}
    };
    const pool = {
        async query() {
            return { rows: [] };
        },
        async connect() {
            return client;
        }
    };
    const router = createCashierRouter({ pool });
    const route = router.stack.find((layer) => layer.route?.path === '/api/cashier/order')?.route;
    return { calls, insertedOrder: () => insertedOrder, insertedOrderItem: () => insertedOrderItem, handler: route.stack.at(-1).handle };
}

async function postOrder(handler, body) {
    const response = {
        statusCode: 200,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        }
    };
    await handler({ body }, response);
    return response;
}

describe('cashier order customizations', () => {
    it('saves sweetness, ice, and size for kitchen tickets', async () => {
        const { handler, insertedOrder, insertedOrderItem } = cashierHandler();
        const response = await postOrder(handler, {
            payment_method: 'Card',
            customer_name: '  Aiden ',
            items: [{
                name: 'Milk Tea',
                menu_item_id: 1,
                quantity: 1,
                sweetness: '125%',
                ice: 'Hot',
                size: 'Large',
                toppings: []
            }],
            subtotal: 5,
            tax: 0.41,
            total: 5.41
        });
        assert.equal(response.statusCode, 201);
        assert.equal(insertedOrder().values[4], 'Aiden');
        assert.deepEqual(JSON.parse(insertedOrderItem().values[3]), [
            'Sweetness: 125%',
            'Ice: Hot',
            'Size: Large'
        ]);
    });

    it('rejects a reward that is not attached to a phone number', async () => {
        let connected = false;
        const pool = {
            async connect() {
                connected = true;
                return { query() {}, release() {} };
            },
            async query() {
                return { rows: [] };
            }
        };
        const router = createCashierRouter({ pool });
        const handler = router.stack.find((layer) => layer.route?.path === '/api/cashier/order').route.stack.at(-1).handle;
        const response = await postOrder(handler, {
            items: [{ name: 'Milk Tea', quantity: 1 }],
            total: 1,
            reward_id: 'FREE_TOPPING'
        });
        assert.equal(response.statusCode, 400);
        assert.equal(connected, false);
    });

    it('redeems a reward and records the new point balance', async () => {
        const subtotal = 10;
        const discounted = roundMoney(subtotal - 0.75);
        const tax = roundMoney(discounted * TAX_RATE);
        const { calls, handler } = cashierHandler();
        const response = await postOrder(handler, {
            payment_method: 'Card',
            customer_name: 'Aiden',
            customer_id: 4,
            reward_id: 'FREE_TOPPING',
            items: [{
                name: 'Milk Tea',
                menu_item_id: 1,
                quantity: 1,
                sweetness: '100%',
                ice: 'Regular Ice',
                size: 'Medium',
                toppings: []
            }],
            subtotal,
            tax,
            total: roundMoney(discounted + tax)
        });
        assert.equal(response.statusCode, 201);
        assert.equal(response.body.points_earned, 100);
        assert.equal(response.body.points_remaining, 125);
        assert.ok(calls.some((text) => text.includes('COMMIT')));
    });

    it('rings up the same drink deal the kiosk uses', async () => {
        const fruitTeaDeal = {
            promo_id: 7,
            title: 'Taco Tuesday Special - 20% Off Fruit Teas',
            promo_type: 'PERCENT',
            discount_value: 20,
            target_category: 'Fruit Tea',
            day_of_week: null,
            start_time: null,
            end_time: null,
            start_date: null,
            end_date: null,
            is_active: true
        };
        const calls = [];
        let savedDeal;
        const client = {
            async query(query) {
                const text = typeof query === 'string' ? query : query.text;
                calls.push(text);
                if (text.includes('UPDATE orders SET total_price')) savedDeal = query;
                if (text.includes('INSERT INTO orders')) {
                    return { rows: [{ order_id: 12, total_price: 4.33, order_timestamp: new Date() }] };
                }
                if (text.includes('SELECT menu_item_id, LOWER(name)')) {
                    return { rows: [{ menu_item_id: 2, lower_name: 'mango tea', name: 'Mango Tea', price: '5.00', category: 'Fruit Tea' }] };
                }
                if (text.includes('SELECT name, current_fill_level, reorder_threshold')) {
                    return { rows: [], rowCount: 0 };
                }
                return { rows: [], rowCount: 0 };
            },
            release() {}
        };
        const pool = {
            async query(query) {
                const text = typeof query === 'string' ? query : query.text;
                if (text.includes('FROM promotions')) return { rows: [fruitTeaDeal] };
                return { rows: [] };
            },
            async connect() {
                return client;
            }
        };
        const router = createCashierRouter({ pool });
        const handler = router.stack.find((layer) => layer.route?.path === '/api/cashier/order').route.stack.at(-1).handle;
        const subtotal = 5;
        const discounted = roundMoney(subtotal - 1);
        const tax = roundMoney(discounted * TAX_RATE);
        const response = await postOrder(handler, {
            payment_method: 'Card',
            customer_name: 'Aiden',
            items: [{
                name: 'Mango Tea',
                menu_item_id: 2,
                quantity: 1,
                sweetness: '100%',
                ice: 'Regular Ice',
                size: 'Medium',
                toppings: []
            }],
            subtotal,
            tax,
            total: roundMoney(discounted + tax)
        });
        assert.equal(response.statusCode, 201);
        assert.equal(savedDeal.values[0], roundMoney(discounted + tax));
        assert.equal(savedDeal.values[2], 1);
        assert.equal(JSON.parse(savedDeal.values[3])[0].title, fruitTeaDeal.title);
        assert.ok(calls.some((text) => text.includes('COMMIT')));

        const stale = await postOrder(handler, {
            payment_method: 'Card',
            customer_name: 'Aiden',
            items: [{
                name: 'Mango Tea',
                menu_item_id: 2,
                quantity: 1,
                sweetness: '100%',
                ice: 'Regular Ice',
                size: 'Medium',
                toppings: []
            }],
            subtotal,
            tax: roundMoney(subtotal * TAX_RATE),
            total: roundMoney(subtotal + roundMoney(subtotal * TAX_RATE))
        });
        assert.equal(stale.statusCode, 409);
        assert.equal(stale.body.active_promotions[0].promo_id, 7);
    });
});
