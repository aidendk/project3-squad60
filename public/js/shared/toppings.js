(() => {
    const isNode = typeof module !== 'undefined' && module.exports;
    const { categoryFor } = isNode ? require('./menu') : globalThis.menuCategories;

    function servingsAvailable(ingredients) {
        if (!ingredients.length) return 0;
        return ingredients.reduce((min, ingredient) => {
            const need = ingredient.quantity_required;
            const have = Number(ingredient.available);
            if (!Number.isInteger(need) || need < 1 || !Number.isFinite(have)) return 0;
            return Math.min(min, Math.floor(have / need));
        }, Infinity);
    }

    // One customer topping per menu item whose category is Toppings, including legacy rows grouped by name.
    function buildToppingCatalog(rows) {
        const byId = new Map();
        for (const row of rows) {
            if (categoryFor(row.topping_name, row.category) !== 'Toppings') continue;
            const menuItemId = Number(row.menu_item_id);
            let topping = byId.get(menuItemId);
            if (!topping) {
                topping = {
                    menu_item_id: menuItemId,
                    name: row.topping_name,
                    price: Number(row.price),
                    ingredients: []
                };
                byId.set(menuItemId, topping);
            }
            const inventoryItemId = Number(row.inventory_item_id);
            if (topping.ingredients.some((ingredient) => ingredient.inventory_item_id === inventoryItemId)) continue;
            topping.ingredients.push({
                inventory_item_id: inventoryItemId,
                name: row.ingredient_name,
                quantity_required: Number(row.quantity_required),
                available: Number(row.current_fill_level)
            });
        }
        return [...byId.values()].map((topping) => ({
            ...topping,
            servings: servingsAvailable(topping.ingredients)
        })).sort((a, b) => a.name.localeCompare(b.name) || a.menu_item_id - b.menu_item_id);
    }

    function toppingChargeCents(lines) {
        let cents = 0;
        for (const line of lines) {
            for (const topping of line.toppings || []) {
                cents += Math.round(Number(topping.price) * 100) * line.quantity;
            }
        }
        return cents;
    }

    function inventoryDemand(lines) {
        const need = new Map();
        for (const line of lines) {
            for (const topping of line.toppings || []) {
                for (const ingredient of topping.ingredients || []) {
                    const entry = need.get(ingredient.inventory_item_id) || {
                        inventory_item_id: ingredient.inventory_item_id,
                        name: ingredient.name,
                        quantity: 0,
                        available: Number(ingredient.available)
                    };
                    entry.quantity += ingredient.quantity_required * line.quantity;
                    need.set(ingredient.inventory_item_id, entry);
                }
            }
        }
        return [...need.values()];
    }

    function inventoryShortfall(lines) {
        return inventoryDemand(lines).find((entry) => entry.quantity > entry.available) || null;
    }

    const helpers = { buildToppingCatalog, toppingChargeCents, inventoryDemand, inventoryShortfall, servingsAvailable };
    if (isNode) module.exports = helpers;
    else globalThis.kioskToppings = helpers;
})();
