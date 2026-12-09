const test = require('node:test');
const assert = require('node:assert/strict');
const {
    parseDrinkOptions,
    sizeChargeCents,
    customizationNotes,
    sizeLabel,
    isFrozenDrink,
    validateDrinkRules
} = require('../public/js/shared/drink-options');
const { categoryFor, kioskCategoryFor, imageFor } = require('../public/js/shared/menu');

test('sweetness and size options match the kiosk choices', () => {
    const options = parseDrinkOptions({ sweetness: '25%', ice: 'Less Ice', size: 'XL' });
    assert.equal(options.extraCents, 150);
    assert.deepEqual(customizationNotes(options), ['Sweetness: 25%', 'Ice: Less Ice', 'Size: XL']);
    assert.equal(sizeLabel('Small'), 'Small (−$0.50)');
    assert.equal(sizeLabel('Medium'), 'Medium');
    assert.equal(sizeLabel('Large'), 'Large (+$0.75)');
    assert.equal(parseDrinkOptions({ sweetness: '30%', ice: 'No Ice', size: 'Small' }), null);
    assert.equal(sizeChargeCents([
        { size: 'Small', quantity: 2 },
        { size: 'Large', quantity: 1 }
    ]), -25);
});

test('enforces slush, water, food, and hot drink rules', () => {
    assert.equal(isFrozenDrink('Mango Slushie'), true);
    assert.equal(isFrozenDrink('Taro Ice Blended with Pearl'), true);
    assert.equal(isFrozenDrink('Classic Milk Tea'), false);

    assert.ok(validateDrinkRules({ name: 'Mango Slushie', category: 'Specialty', sweetness: '75%', ice: 'Hot', size: 'Medium', toppingCount: 0 }));
    assert.ok(validateDrinkRules({ name: 'Mango Slushie', category: 'Specialty', sweetness: '75%', ice: 'No Ice', size: 'Medium', toppingCount: 0 }));
    assert.ok(validateDrinkRules({ name: 'Taro Ice Blended with Pearl', category: 'Specialty', sweetness: '75%', ice: 'Less Ice', size: 'Medium', toppingCount: 0 }));
    assert.equal(validateDrinkRules({ name: 'Mango Slushie', category: 'Specialty', sweetness: '75%', ice: 'Regular Ice', size: 'Medium', toppingCount: 1 }), null);

    assert.ok(validateDrinkRules({ name: 'Water', category: 'Water', sweetness: '50%', ice: 'Regular Ice', size: 'Medium', toppingCount: 0 }));
    assert.ok(validateDrinkRules({ name: 'Water', category: 'Water', sweetness: '100%', ice: 'Regular Ice', size: 'Medium', toppingCount: 1 }));
    assert.equal(validateDrinkRules({ name: 'Water', category: 'Water', sweetness: '100%', ice: 'Regular Ice', size: 'Medium', toppingCount: 0 }), null);

    assert.ok(validateDrinkRules({ name: 'Popcorn Chicken', category: 'Food', sweetness: '100%', ice: 'Regular Ice', size: 'Medium', toppingCount: 1 }));
    assert.equal(validateDrinkRules({ name: 'Popcorn Chicken', category: 'Food', sweetness: '100%', ice: 'Regular Ice', size: 'Medium', toppingCount: 0 }), null);

    assert.equal(categoryFor('Popcorn Chicken', 'Food'), 'Food');
    assert.equal(kioskCategoryFor('Water', 'Water'), 'Water');
    assert.equal(kioskCategoryFor('Pumpkin Spice Milk Tea', 'Seasonal'), 'Seasonal');
    assert.equal(kioskCategoryFor('Bamboo Charcoal Milk Tea', 'Milk Tea'), 'Milk Tea');
    assert.equal(imageFor('Water'), '/images/menu/water.svg');
    assert.equal(imageFor('Popcorn Chicken'), '/images/menu/popcorn-chicken.svg');
    assert.equal(imageFor('Bamboo Charcoal Milk Tea'), '/images/menu/bamboo-charcoal-milk-tea.svg');
    assert.equal(imageFor('Pumpkin Spice Milk Tea'), '/images/menu/pumpkin-spice-milk-tea.svg');
});
