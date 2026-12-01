const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDrinkOptions, sizeChargeCents, customizationNotes, sizeLabel } = require('../public/js/shared/drink-options');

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
