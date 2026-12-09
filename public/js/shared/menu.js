(() => {
    const categories = ['Milk Tea', 'Fruit Tea', 'Specialty', 'Seasonal', 'Food', 'Water', 'Toppings'];
    // Saved categories take priority. Legacy rows keep their name-based grouping.
    const toppings = new Set([
        'tapioca pearls', 'mango popping boba', 'grass jelly', 'aloe vera',
        'egg pudding', 'red bean', 'lychee jelly', 'cheese foam',
        'boba pearls', 'crystal boba', 'coffee jelly', 'ice cream',
        'honey jelly', 'creama', 'strawberry popping boba'
    ]);
    function categoryFor(name, category) {
        const normalized = name.trim().toLowerCase();
        if (/^water$/.test(normalized)) return 'Water';
        if (/popcorn chicken|chicken|food|snack/.test(normalized)) return 'Food';
        if (/seasonal|limited time|special edition/.test(normalized)) return 'Seasonal';
        if (categories.includes(category)) return category;
        if (toppings.has(normalized)) return 'Toppings';
        if (normalized.includes('milk tea') || normalized.includes('fresh milk')) return 'Milk Tea';
        if (normalized.includes('tea')) return 'Fruit Tea';
        return 'Specialty';
    }
    function matchesMenuItem(item, search, category) {
        return item.name.toLowerCase().includes(search.trim().toLowerCase())
            && (!category || categoryFor(item.name, item.category) === category);
    }
    const DRINK_IMAGES = {
        'classic milk tea': 'classic-milk-tea.svg',
        'taro milk tea': 'taro-milk-tea.svg',
        'thai milk tea': 'thai-milk-tea.svg',
        'brown sugar milk tea': 'brown-sugar-milk-tea.svg',
        'matcha milk tea': 'matcha-milk-tea.svg',
        'jasmine green milk tea': 'jasmine-green-milk-tea.svg',
        'oolong milk tea': 'oolong-milk-tea.svg',
        'wintermelon milk tea': 'wintermelon-milk-tea.svg',
        'coffee milk tea': 'coffee-milk-tea.svg',
        'chocolate milk tea': 'chocolate-milk-tea.svg',
        'coconut milk tea': 'coconut-milk-tea.svg',
        'mango green tea': 'mango-green-tea.svg',
        'strawberry green tea': 'strawberry-green-tea.svg',
        'peach oolong tea': 'peach-oolong-tea.svg',
        'passion fruit green tea': 'passion-fruit-green-tea.svg',
        'lychee black tea': 'lychee-black-tea.svg',
        'lemon green tea': 'lemon-green-tea.svg',
        'honey green tea': 'honey-green-tea.svg',
        'blackberry tea': 'blackberry-tea.svg',
        'matcha latte': 'matcha-latte.svg',
        'brown sugar fresh milk': 'brown-sugar-fresh-milk.svg'
    };
    const FLAVOR_IMAGE_RULES = [
        [['taro', 'ube'], 'taro-milk-tea.svg'],
        [['matcha'], 'matcha-latte.svg'],
        [['chocolate', 'oreo', 'cookie'], 'chocolate-milk-tea.svg'],
        [['brown sugar', 'okinawa', 'deerioca'], 'brown-sugar-milk-tea.svg'],
        [['thai'], 'thai-milk-tea.svg'],
        [['coffee'], 'coffee-milk-tea.svg'],
        [['coconut'], 'coconut-milk-tea.svg'],
        [['strawberry'], 'strawberry-green-tea.svg'],
        [['mango'], 'mango-green-tea.svg'],
        [['passion fruit', 'passionfruit', 'hawaii'], 'passion-fruit-green-tea.svg'],
        [['lychee'], 'lychee-black-tea.svg'],
        [['peach', 'four seasons'], 'peach-oolong-tea.svg'],
        [['lemon', 'grapefruit'], 'lemon-green-tea.svg'],
        [['wintermelon', 'winter melon'], 'wintermelon-milk-tea.svg'],
        [['oolong'], 'oolong-milk-tea.svg'],
        [['blackberry'], 'blackberry-tea.svg'],
        [['jasmine', 'green tea'], 'jasmine-green-milk-tea.svg'],
        [['honey'], 'honey-green-tea.svg'],
        [['milk tea', 'black tea', 'latte', 'macchiato'], 'classic-milk-tea.svg']
    ];
    function imageFor(name) {
        const normalized = name.trim().toLowerCase();
        if (DRINK_IMAGES[normalized]) return `/images/menu/${DRINK_IMAGES[normalized]}`;
        const matched = FLAVOR_IMAGE_RULES.find(([keywords]) =>
            keywords.some((keyword) => normalized.includes(keyword))
        );
        return `/images/menu/${matched ? matched[1] : 'signature-drink.svg'}`;
    }

    function kioskCategoryFor(name, category) {
        const normalized = name.trim().toLowerCase();
        if (/^water$/.test(normalized)) return 'Water';
        if (/popcorn chicken|chicken|food|snack/.test(normalized)) return 'Food';
        if (/seasonal|limited time|special edition/.test(normalized)) return 'Seasonal';
        if (categories.includes(category)) return category === 'Toppings' ? null : category;
        if (toppings.has(normalized)) {
            return null;
        }
        if (normalized.includes('milk tea')) {
            return 'Milk Tea';
        }
        if (normalized.includes('tea')) {
            return 'Fruit Tea';
        }
        return 'Specialty';
    }

    const helpers = { categories, categoryFor, kioskCategoryFor, matchesMenuItem, imageFor };
    if (typeof module !== 'undefined' && module.exports) module.exports = helpers;
    else globalThis.menuCategories = helpers;
})();
