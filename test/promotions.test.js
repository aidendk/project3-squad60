const test = require('node:test');
const assert = require('node:assert/strict');
const { applyPromotions } = require('../public/js/shared/promotions');

const bogo = {
    promo_id: 1, title: 'BOGO', promo_type: 'BOGO', discount_value: 100, target_category: 'ALL'
};

test('BOGO frees the cheaper configured drink, including size and toppings', () => {
    const sameDrink = applyPromotions([{
        menu_item_id: 1, name: 'Brown Sugar Milk Tea', category: 'Milk Tea', price: 6.5, quantity: 2, units: [910, 910]
    }], [bogo]);
    assert.equal(sameDrink.discount, 9.1);

    const mixed = applyPromotions([{
        menu_item_id: 1, name: 'Brown Sugar Milk Tea', category: 'Milk Tea', price: 6.5, quantity: 2, units: [600, 910]
    }], [bogo]);
    assert.equal(mixed.discount, 6);

    const baseOnly = applyPromotions([{
        menu_item_id: 1, name: 'Brown Sugar Milk Tea', category: 'Milk Tea', price: 6.5, quantity: 2
    }], [bogo]);
    assert.equal(baseOnly.discount, 6.5);
});
