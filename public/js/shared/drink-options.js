(() => {
    const isNode = typeof module !== 'undefined' && module.exports;

    const SWEETNESS = ['0%', '25%', '50%', '75%', '100%', '125%'];
    const ICE = ['No Ice', 'Less Ice', 'Regular Ice', 'Hot'];
    const SIZES = [
        { name: 'Small', extraCents: -50 },
        { name: 'Medium', extraCents: 0 },
        { name: 'Large', extraCents: 75 },
        { name: 'XL', extraCents: 150 }
    ];
    const DEFAULTS = { sweetness: '100%', ice: 'Regular Ice', size: 'Medium' };

    function sizeExtraCents(name) {
        const size = SIZES.find((entry) => entry.name === name);
        return size ? size.extraCents : null;
    }

    function sizeExtra(name) {
        const cents = sizeExtraCents(name);
        return cents == null ? null : cents / 100;
    }

    function sizeLabel(name) {
        const cents = sizeExtraCents(name);
        if (cents == null || cents === 0) return name;
        const sign = cents > 0 ? '+' : '−';
        return `${name} (${sign}$${(Math.abs(cents) / 100).toFixed(2)})`;
    }

    function parseDrinkOptions(item) {
        const sweetness = item && item.sweetness;
        const ice = item && item.ice;
        const size = item && item.size;
        const extraCents = sizeExtraCents(size);
        if (!SWEETNESS.includes(sweetness) || !ICE.includes(ice) || extraCents == null) return null;
        return { sweetness, ice, size, extraCents };
    }

    function customizationNotes(options) {
        return [`Sweetness: ${options.sweetness}`, `Ice: ${options.ice}`, `Size: ${options.size}`];
    }

    function sizeChargeCents(lines) {
        return lines.reduce((sum, line) => sum + sizeExtraCents(line.size) * line.quantity, 0);
    }

    function isFrozenDrink(name) {
        return /\b(?:slush(?:ie)?|ice blended|smoothie)\b/i.test(String(name || ''));
    }

    function isHotOnlyDrink(name) {
        return /\bhot\b/i.test(String(name || ''));
    }

    function validateDrinkRules({ name, category, sweetness, ice, size, toppingCount = 0 }) {
        if (category === 'Water') {
            if (sweetness !== DEFAULTS.sweetness || ice !== DEFAULTS.ice || size !== DEFAULTS.size || toppingCount > 0) {
                return 'Water has no customization options';
            }
            return null;
        }
        if (category === 'Food') {
            if (sweetness !== DEFAULTS.sweetness || ice !== DEFAULTS.ice || toppingCount > 0) {
                return 'Food items do not take sweetness, ice, or drink toppings';
            }
            return null;
        }
        if (isFrozenDrink(name) && ice !== DEFAULTS.ice) {
            return 'Slush drinks require Regular Ice and cannot be Hot, Less Ice, or No Ice';
        }
        if (isHotOnlyDrink(name) && ice !== 'Hot') {
            return 'Hot drinks cannot include ice';
        }
        return null;
    }

    const helpers = {
        SWEETNESS,
        ICE,
        SIZES,
        DEFAULTS,
        sizeExtraCents,
        sizeExtra,
        sizeLabel,
        parseDrinkOptions,
        customizationNotes,
        sizeChargeCents,
        isFrozenDrink,
        isHotOnlyDrink,
        validateDrinkRules
    };
    if (isNode) module.exports = helpers;
    else globalThis.drinkOptions = helpers;
})();
