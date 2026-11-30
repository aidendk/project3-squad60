const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { deductToppingInventory } = require('../server/services/kiosk-orders');

describe('cashier drink toppings', () => {
    it('rejects a topping once the drinks have used the remaining stock', async () => {
        const queries = [];
        const client = {
            async query(arg) {
                queries.push(arg.text);
                if (arg.text.includes('FOR UPDATE')) {
                    return { rows: [{ inventory_item_id: 5, current_fill_level: 1 }] };
                }
                return { rows: [] };
            }
        };

        await assert.rejects(
            () => deductToppingInventory(client, [{ inventory_item_id: 5, name: 'Tapioca pearls (g)', quantity: 2 }]),
            /Tapioca pearls \(g\) only has 1 left/
        );
        assert.deepEqual(queries, [queries[0]]);
        assert.match(queries[0], /FOR UPDATE/);
    });

    it('deducts the topping amount the customer catalog would use', async () => {
        let updateValues;
        const client = {
            async query(arg) {
                if (arg.text.includes('FOR UPDATE')) {
                    return { rows: [{ inventory_item_id: 5, current_fill_level: 4 }] };
                }
                updateValues = arg.values;
                return { rows: [] };
            }
        };

        await deductToppingInventory(client, [{ inventory_item_id: 5, name: 'Tapioca pearls (g)', quantity: 3 }]);
        assert.deepEqual(updateValues, [[5], [3]]);
    });
});
