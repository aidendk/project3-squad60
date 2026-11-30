const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildToppingCatalog, toppingChargeCents, inventoryShortfall } = require('../public/js/shared/toppings');

describe('drink toppings', () => {
    const rows = [
        {
            menu_item_id: 1, topping_name: 'Classic Milk Tea', price: '5.25', category: null,
            inventory_item_id: 1, ingredient_name: 'Black tea (mL)', quantity_required: 220, current_fill_level: 1000
        },
        {
            menu_item_id: 21, topping_name: 'Tapioca Pearls', price: '0.76', category: null,
            inventory_item_id: 23, ingredient_name: 'Tapioca pearls (g)', quantity_required: 45, current_fill_level: 100
        },
        {
            menu_item_id: 35, topping_name: 'Super expensive topping', price: '2.50', category: 'Toppings',
            inventory_item_id: 5, ingredient_name: 'Matcha powder (g)', quantity_required: 100, current_fill_level: 250
        },
        {
            menu_item_id: 35, topping_name: 'Super expensive topping', price: '2.50', category: 'Toppings',
            inventory_item_id: 12, ingredient_name: 'Brown sugar syrup (mL)', quantity_required: 40, current_fill_level: 50
        }
    ];

    it('lists topping inventory and the servings that stock can make', () => {
        const catalog = buildToppingCatalog(rows);
        assert.deepEqual(catalog.map((topping) => topping.name), ['Super expensive topping', 'Tapioca Pearls']);
        assert.equal(catalog.find((topping) => topping.menu_item_id === 21).servings, 2);
        const limited = catalog.find((topping) => topping.menu_item_id === 35);
        assert.equal(limited.servings, 1);
        assert.equal(limited.ingredients.length, 2);
        assert.equal(toppingChargeCents([{ quantity: 2, toppings: [catalog[1]] }]), 152);
        assert.equal(inventoryShortfall([{ quantity: 3, toppings: [catalog[1]] }]).name, 'Tapioca pearls (g)');
        assert.equal(inventoryShortfall([{ quantity: 2, toppings: [catalog[1]] }]), null);
    });
});
