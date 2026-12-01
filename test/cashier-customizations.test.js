const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createCashierRouter } = require('../server/routes/cashier');

describe('cashier order customizations', () => {
    it('saves sweetness, ice, and size for kitchen tickets', async () => {
        let insertedOrderItem;
        const client = {
            async query(query) {
                const text = typeof query === 'string' ? query : query.text;
                if (text.includes('INSERT INTO orders')) {
                    return { rows: [{ order_id: 12, total_price: 5.41, order_timestamp: new Date() }] };
                }
                if (text.includes('SELECT menu_item_id, LOWER(name)')) {
                    return { rows: [{ menu_item_id: 1, lower_name: 'milk tea', name: 'Milk Tea' }] };
                }
                if (text.includes('INSERT INTO order_item')) insertedOrderItem = query;
                if (text.includes('WITH ordered AS')) return { rows: [] };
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
        const handler = route?.stack.at(-1).handle;
        const response = {
            statusCode: 200,
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(body) {
                this.body = body;
                return this;
            }
        };

        assert.ok(handler);
        await handler({
            body: {
                payment_method: 'Card',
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
            }
        }, response);

        assert.equal(response.statusCode, 201);
        assert.deepEqual(JSON.parse(insertedOrderItem.values[3]), [
            'Sweetness: 125%',
            'Ice: Hot',
            'Size: Large'
        ]);
    });
});
