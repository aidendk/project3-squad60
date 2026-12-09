(() => {
    const { imageFor, kioskCategoryFor: categoryFor } = globalThis.menuCategories;
    const languageSelect = document.getElementById('kiosk-language');
    let savedLanguage = 'en';
    try {
        savedLanguage = localStorage.getItem('qb_kiosk_language') || 'en';
    } catch (error) {}
    if (!['en', 'es', 'hi'].includes(savedLanguage)) savedLanguage = 'en';
    languageSelect.value = savedLanguage;
    document.cookie = `googtrans=/en/${savedLanguage}; path=/`;

    function applyLanguage(targetLang) {
        document.documentElement.lang = targetLang;
        try {
            localStorage.setItem('qb_kiosk_language', targetLang);
        } catch (error) {}

        document.cookie = `googtrans=/en/${targetLang}; path=/`;
        window.location.reload();
    }

    window.googleTranslateElementInit = () => {
        if (!window.google?.translate?.TranslateElement) return;
        new window.google.translate.TranslateElement({
            pageLanguage: 'en',
            includedLanguages: 'en,es,hi',
            layout: window.google.translate.TranslateElement.InlineLayout.SIMPLE,
            autoDisplay: false
        }, 'google_translate_element');

        const waitForGoogleSelect = (attempt = 0) => {
            const googleSelect = document.querySelector('.goog-te-combo');
            if (googleSelect) {
                googleSelect.value = savedLanguage;
                googleSelect.dispatchEvent(new Event('change', { bubbles: true }));
            } else if (attempt < 40) {
                setTimeout(() => waitForGoogleSelect(attempt + 1), 100);
            }
        };
        waitForGoogleSelect();
    };

    languageSelect.addEventListener('change', () => applyLanguage(languageSelect.value));

    const menuGrid = document.getElementById('menu-grid');
    const menuStatus = document.getElementById('menu-status');
    const menuHeading = document.getElementById('menu-heading');
    const menuSearch = document.getElementById('menu-search');
    const tablist = document.querySelector('.category-tabs');
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const largeTextBtn = document.getElementById('large-text-btn');
    const contrastBtn = document.getElementById('contrast-btn');
    const kioskShell = document.querySelector('.kiosk-shell');
    const kioskHeader = document.querySelector('.kiosk-header');
    let activeCategory = 'Milk Tea';
    let menuDrinks = [];
    let weatherPick = null;
    let userChoseCategory = false;
    let activePromotions = [];
    let dealsReady = false;
    let promotionsRequest = null;
    let submitting = false;
    const { applyPromotions, matchesPromotion, promotionLabel } = globalThis.shopPromotions;
    const { SWEETNESS, ICE, SIZES, DEFAULTS, sizeLabel, sizeChargeCents, sizeExtraCents, parseDrinkOptions, isFrozenDrink, isHotOnlyDrink, validateDrinkRules } = globalThis.drinkOptions;
    const dealsBanner = document.getElementById('deals-banner');
    const dealsMessage = document.getElementById('deals-message');
    const promotionDiscounts = document.getElementById('promotion-discounts');

    const weatherFallback = {
        tempF: 75,
        condition: 'Sunny',
        icon: '',
        emoji: '🧋',
        bannerText: 'Good day for boba.',
        recommendationText: 'Try Classic Milk Tea',
        recommendationCategory: 'Milk Tea',
        badge: 'Boba Favorite',
        highlightNames: ['classic milk tea']
    };

    function selectCategory(category) {
        activeCategory = category;
        menuHeading.textContent = category;
        tabs.forEach((tab) => {
            const selected = tab.dataset.category === category;
            tab.setAttribute('aria-selected', selected ? 'true' : 'false');
            tab.tabIndex = selected ? 0 : -1;
            if (selected) {
                menuGrid.setAttribute('aria-labelledby', tab.id);
            }
        });
        renderMenu();
    }

    function setPressed(button, storageKey, className, enabled) {
        document.documentElement.classList.toggle(className, enabled);
        button.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        try {
            sessionStorage.setItem(storageKey, enabled ? 'on' : 'off');
            if (className === 'large-text') localStorage.setItem('qb_large_text', enabled ? 'large' : 'normal');
            if (className === 'high-contrast') localStorage.setItem('qb_contrast', enabled ? 'high' : 'normal');
        } catch (e) {}
    }

    function setBackgroundHidden(hidden) {
        kioskShell.toggleAttribute('aria-hidden', hidden);
        kioskHeader.toggleAttribute('aria-hidden', hidden);
        kioskShell.inert = hidden;
        kioskHeader.inert = hidden;
    }

    tablist.addEventListener('click', (event) => {
        const tab = event.target.closest('[role="tab"]');
        if (!tab) {
            return;
        }
        userChoseCategory = true;
        if (menuSearch.value) menuSearch.value = '';
        selectCategory(tab.dataset.category);
    });

    tablist.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
            return;
        }
        const index = tabs.indexOf(document.activeElement);
        if (index === -1) {
            return;
        }
        event.preventDefault();
        const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
        const nextIndex = forward
            ? (index + 1) % tabs.length
            : (index - 1 + tabs.length) % tabs.length;
        tabs[nextIndex].focus();
        userChoseCategory = true;
        if (menuSearch.value) menuSearch.value = '';
        selectCategory(tabs[nextIndex].dataset.category);
    });

    largeTextBtn.addEventListener('click', () => {
        const enabled = largeTextBtn.getAttribute('aria-pressed') !== 'true';
        setPressed(largeTextBtn, 'kiosk-large-text', 'large-text', enabled);
    });

    contrastBtn.addEventListener('click', () => {
        const enabled = contrastBtn.getAttribute('aria-pressed') !== 'true';
        setPressed(contrastBtn, 'kiosk-contrast', 'high-contrast', enabled);
    });

    if (sessionStorage.getItem('kiosk-large-text') === 'on' || localStorage.getItem('qb_large_text') === 'large') {
        setPressed(largeTextBtn, 'kiosk-large-text', 'large-text', true);
    }
    if (sessionStorage.getItem('kiosk-contrast') === 'on' || localStorage.getItem('qb_contrast') === 'high') {
        setPressed(contrastBtn, 'kiosk-contrast', 'high-contrast', true);
    }

    const { TAX_RATE, roundMoney, formatMoney } = globalThis.shopMoney;
    const cartItems = document.getElementById('cart-items');
    const cartEmpty = document.getElementById('cart-empty');
    const cartStatus = document.getElementById('cart-status');
    const subtotalEl = document.getElementById('subtotal');
    const taxEl = document.getElementById('tax');
    const rewardRow = document.getElementById('reward-row');
    const rewardAmount = document.getElementById('reward-amount');
    const redeemSection = document.getElementById('redeem');
    const rewardListEl = document.getElementById('reward-list');
    const pointsLabel = document.getElementById('points-label');
    const currentPoints = document.getElementById('current-points');
    const bagCount = document.getElementById('bag-count');
    const checkoutBtn = document.getElementById('checkout-btn');
    const checkoutLabel = document.getElementById('checkout-label');
    const checkoutTotal = document.getElementById('checkout-total');
    const checkoutSheet = document.getElementById('checkout-sheet');
    const checkoutBack = document.getElementById('checkout-back');
    const cart = new Map();
    let toppingCatalog = [];
    let pendingDrink = null;
    let editingCartKey = null;
    let pendingOptions = parseDrinkOptions(DEFAULTS);
    let pendingQuantity = 1;
    let lastColdIce = 'Regular Ice';
    let selectedToppingIds = new Set();
    let toppingReturnFocus = null;
    let checkoutReturnFocus = null;
    let customer = null;
    let selectedRewardId = null;
    const clearCartBtn = document.getElementById('clear-cart-btn');
    const clearCartDialog = document.getElementById('clear-cart-dialog');
    const confirmClearBtn = document.getElementById('confirm-clear-cart');
    const cancelClearBtn = document.getElementById('cancel-clear-cart');

    function configuredUnitCents(item) {
        const toppingCents = (item.toppings || []).reduce((sum, topping) => sum + Math.round(Number(topping.price) * 100), 0);
        return Math.round(roundMoney(item.price) * 100) + sizeExtraCents(item.size) + toppingCents;
    }

    function cartTotals() {
        const drinks = new Map();
        for (const item of cart.values()) {
            const units = Array.from({ length: item.quantity }, () => configuredUnitCents(item));
            const existing = drinks.get(item.menu_item_id);
            if (existing) {
                existing.quantity += item.quantity;
                existing.units.push(...units);
            } else drinks.set(item.menu_item_id, {
                menu_item_id: item.menu_item_id,
                name: item.name,
                price: item.price,
                category: item.category,
                quantity: item.quantity,
                units
            });
        }
        const promotions = applyPromotions([...drinks.values()], activePromotions);
        const toppingCharge = kioskToppings.toppingChargeCents([...cart.values()]) / 100;
        const sizeCharge = sizeChargeCents([...cart.values()]) / 100;
        const subtotal = roundMoney(promotions.subtotal + toppingCharge + sizeCharge);
        const rewardBase = roundMoney(promotions.discountedSubtotal + toppingCharge + sizeCharge);
        const applied = customer && selectedRewardId
            ? kioskRewards.applyReward(rewardBase, selectedRewardId)
            : { discount: 0, points: 0 };
        const discount = applied ? applied.discount : 0;
        const discounted = roundMoney(rewardBase - discount);
        const tax = roundMoney(discounted * TAX_RATE);
        return {
            subtotal,
            discount,
            promotionDiscount: promotions.discount,
            promotions: promotions.discounts,
            tax,
            total: roundMoney(discounted + tax),
            points: applied ? applied.points : 0
        };
    }

    function renderCart() {
        cartItems.replaceChildren();
        const totals = cartTotals();
        const count = [...cart.values()].reduce((sum, item) => sum + item.quantity, 0);
        cartEmpty.hidden = cart.size > 0;
        if (clearCartBtn) clearCartBtn.disabled = cart.size === 0;
        subtotalEl.textContent = formatMoney(totals.subtotal);
        promotionDiscounts.parentElement.querySelectorAll('.promotion-discount').forEach(row => row.remove());
        totals.promotions.forEach(promotion => {
            const row = document.createElement('div');
            row.className = 'promotion-discount';
            const label = document.createElement('dt');
            const amount = document.createElement('dd');
            label.textContent = promotion.title;
            amount.textContent = `-${formatMoney(promotion.discount)}`;
            row.append(label, amount);
            promotionDiscounts.before(row);
        });
        rewardRow.hidden = totals.discount <= 0;
        rewardAmount.textContent = `−${formatMoney(totals.discount)}`;
        taxEl.textContent = formatMoney(totals.tax);
        bagCount.hidden = count === 0;
        bagCount.textContent = String(count);
        if (count > 0) {
            bagCount.setAttribute('aria-label', `${count} in your order`);
        }

        cart.forEach((item) => {
            const row = document.createElement('li');
            row.className = 'cart-row';

            const thumb = document.createElement('img');
            thumb.className = 'bag-thumb';
            thumb.alt = '';
            thumb.src = item.image || imageFor(item.name);

            const body = document.createElement('div');
            body.className = 'cart-row-body';

            const top = document.createElement('div');
            top.className = 'cart-row-top';
            const name = document.createElement('span');
            name.textContent = item.name;
            const lineTotal = document.createElement('span');
            lineTotal.className = 'line-total';
            const toppingPrice = item.toppings.reduce((sum, topping) => sum + topping.price, 0);
            lineTotal.textContent = formatMoney(roundMoney(item.price + item.sizeExtra + toppingPrice) * item.quantity);
            top.append(name, lineTotal);

            const controls = document.createElement('div');
            controls.className = 'cart-controls';

            const decrease = document.createElement('button');
            decrease.type = 'button';
            decrease.className = 'qty-btn';
            decrease.textContent = '−';
            decrease.setAttribute('aria-label', `Decrease ${item.name}`);
            decrease.addEventListener('click', () => changeQuantity(item.key, -1));

            const qty = document.createElement('span');
            qty.className = 'qty';
            qty.textContent = String(item.quantity);

            const increase = document.createElement('button');
            increase.type = 'button';
            increase.className = 'qty-btn';
            increase.textContent = '+';
            const nextLines = [...cart.values()].map((line) => line.key === item.key ? { ...line, quantity: item.quantity + 1 } : line);
            const outOfToppings = item.toppings.length > 0 && Boolean(kioskToppings.inventoryShortfall(nextLines));
            increase.setAttribute('aria-label', outOfToppings ? `Increase ${item.name}. Not enough toppings in stock.` : `Increase ${item.name}`);
            increase.disabled = item.quantity >= 20 || outOfToppings;
            increase.addEventListener('click', () => changeQuantity(item.key, 1));

            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'remove-btn';
            remove.textContent = 'Remove';
            remove.setAttribute('aria-label', `Remove ${item.name}`);
            remove.addEventListener('click', () => {
                cart.delete(item.key);
                cartStatus.textContent = `Removed ${item.name}. Total ${formatMoney(cartTotals().total)}.`;
                renderCart();
            });

            if (item.category !== 'Water') {
                const edit = document.createElement('button');
                edit.type = 'button';
                edit.className = 'remove-btn';
                edit.textContent = 'Edit';
                edit.setAttribute('aria-label', `Edit ${item.name}`);
                edit.addEventListener('click', () => {
                    const drink = menuDrinks.find(entry => entry.menu_item_id === item.menu_item_id);
                    if (drink) openToppings({ ...drink }, item.key);
                });
                controls.append(decrease, qty, increase, edit, remove);
            } else {
                controls.append(decrease, qty, increase, remove);
            }
            body.append(top);
            const note = document.createElement('p');
            note.className = 'cart-toppings';
            note.textContent = itemSummaryText(item);
            body.append(note, controls);
            row.append(thumb, body);
            cartItems.append(row);
        });

        updatePlaceOrderState();
    }

    function itemSummaryText(item) {
        if (item.category === 'Water') return 'No customization options';
        if (item.category === 'Food') return 'Food item';
        const mods = [`${item.sweetness} sweet`, item.ice, item.size];
        if (item.toppings.length) mods.push(item.toppings.map((topping) => topping.name).join(', '));
        return mods.join(' · ');
    }
    let lastQtyClickTime = 0;
    function lineKey(menuItemId, toppings, options) {
        const ids = toppings.map((topping) => topping.menu_item_id).sort((a, b) => a - b);
        return `${menuItemId}:${ids.join(',')}:${options.sweetness}:${options.ice}:${options.size}`;
    }

    function changeQuantity(key, delta) {
        const now = Date.now();
        if (now - lastQtyClickTime < 300) {
            return;
        }
        lastQtyClickTime = now;
        const item = cart.get(key);
        if (!item) {
            return;
        }
        const nextQuantity = item.quantity + delta;
        if (nextQuantity <= 0) {
            cart.delete(key);
            cartStatus.textContent = `Removed ${item.name}. Total ${formatMoney(cartTotals().total)}.`;
        } else if (nextQuantity <= 20) {
            const drinkTotal = [...cart.values()].reduce((sum, line) => sum + (line.menu_item_id === item.menu_item_id && line.key !== key ? line.quantity : 0), 0) + nextQuantity;
            const nextLines = [...cart.values()].map((line) => line.key === key ? { ...line, quantity: nextQuantity } : line);
            const short = kioskToppings.inventoryShortfall(nextLines);
            if (drinkTotal > 20) {
                cartStatus.textContent = 'You can add up to 20 of each drink.';
                return;
            }
            if (short) {
                cartStatus.textContent = `${short.name} only has ${short.available} left.`;
                return;
            }
            item.quantity = nextQuantity;
            cartStatus.textContent = `${item.name} quantity ${item.quantity}. Total ${formatMoney(cartTotals().total)}.`;
        }
        renderCart();
    }

    function addToCart(drink, toppings, options, quantity = 1, editKey = null) {
        const qtyToUse = Math.max(1, Math.min(20, Number(quantity) || 1));
        if (editKey && cart.has(editKey)) {
            const old = cart.get(editKey);
            const key = lineKey(drink.menu_item_id, toppings, options);
            const duplicate = cart.get(key);
            const mergedQuantity = qtyToUse + (duplicate && key !== editKey ? duplicate.quantity : 0);
            const otherDrinkCount = [...cart.values()].filter(line => line.menu_item_id === drink.menu_item_id && line.key !== editKey).reduce((sum, line) => sum + line.quantity, 0);
            const short = kioskToppings.inventoryShortfall([...cart.values()].filter(line => line.key !== editKey).concat([{ quantity: qtyToUse, toppings }]));
            if (mergedQuantity > 20 || otherDrinkCount + qtyToUse > 20 || short) {
                cartStatus.textContent = short ? `${short.name} only has ${short.available} left.` : 'You can add up to 20 of each drink.';
                return;
            }
            if (duplicate && key !== editKey) duplicate.quantity += qtyToUse;
            else cart.set(key, { ...old, ...drink, key, sweetness: options.sweetness, ice: options.ice,
                size: options.size, sizeExtra: options.extraCents / 100, toppings, quantity: qtyToUse });
            if (key !== editKey) cart.delete(editKey);
            cartStatus.textContent = `Updated ${drink.name}. Total ${formatMoney(cartTotals().total)}.`;
            renderCart();
            return;
        }
        const key = lineKey(drink.menu_item_id, toppings, options);
        const existing = cart.get(key);
        const nextQuantity = (existing ? existing.quantity : 0) + qtyToUse;
        const drinkTotal = [...cart.values()].reduce((sum, line) => sum + (line.menu_item_id === drink.menu_item_id ? line.quantity : 0), 0) + qtyToUse;
        if (nextQuantity > 20 || drinkTotal > 20) {
            cartStatus.textContent = 'You can add up to 20 of each drink.';
            return;
        }
        if (existing) {
            existing.quantity = nextQuantity;
            existing.toppings = toppings;
        } else {
            cart.set(key, {
                key,
                menu_item_id: drink.menu_item_id,
                name: drink.name,
                price: drink.price,
                image: drink.image,
                category: drink.category,
                quantity: qtyToUse,
                sweetness: options.sweetness,
                ice: options.ice,
                size: options.size,
                sizeExtra: options.extraCents / 100,
                toppings
            });
        }
        const summary = drink.category === 'Water' || drink.category === 'Food'
            ? ''
            : `, ${options.size}, ${options.sweetness} sweet, ${options.ice}`;
        const toppingNote = toppings.length ? ` with ${toppings.map((topping) => topping.name).join(', ')}` : '';
        cartStatus.textContent = `Added ${qtyToUse}x ${drink.name}${summary}${toppingNote}. Total ${formatMoney(cartTotals().total)}.`;
        renderCart();
    }

    function renderMenu() {
        menuGrid.replaceChildren();
        const query = menuSearch.value.trim().toLowerCase();
        const visibleDrinks = menuDrinks
            .filter((drink) => query ? drink.name.toLowerCase().includes(query) : drink.category === activeCategory)
            .sort((a, b) => Number(isWeatherPick(b)) - Number(isWeatherPick(a)) || a.name.localeCompare(b.name));

        if (visibleDrinks.length === 0) {
            menuStatus.textContent = menuDrinks.length === 0
                ? menuStatus.textContent
                : query ? 'No menu items match your search.' : 'No items in this category.';
            return;
        }

        if (query) menuHeading.textContent = 'Search results';
        else menuHeading.textContent = activeCategory;
        menuStatus.textContent = `${visibleDrinks.length} menu items`;
        visibleDrinks.forEach((drink) => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'drink-card';
            card.dataset.id = String(drink.menu_item_id);
            card.dataset.price = drink.price.toFixed(2);
            card.dataset.category = drink.category;
            const picked = isWeatherPick(drink);
            card.classList.toggle('is-weather-pick', picked);

            const photo = document.createElement('span');
            photo.className = 'drink-photo';
            const img = document.createElement('img');
            img.alt = '';
            img.src = imageFor(drink.name);
            const add = document.createElement('span');
            add.className = 'add-mark';
            add.setAttribute('aria-hidden', 'true');
            add.textContent = '+';
            photo.append(img, add);

            const copy = document.createElement('span');
            copy.className = 'drink-copy';
            const name = document.createElement('span');
            name.className = 'drink-name';
            name.textContent = drink.name;
            const price = document.createElement('span');
            price.className = 'drink-price';
            price.textContent = formatMoney(drink.price);
            copy.append(name, price);
            const eligible = activePromotions.filter(promotion => matchesPromotion(drink, promotion));
            if (eligible.length) {
                const pricing = applyPromotions([{ ...drink, quantity: 1 }], eligible);
                const badge = document.createElement('span');
                badge.className = 'promotion-badge';
                const best = eligible.find(promotion => promotion.promo_id === pricing.items[0].promo_id);
                badge.textContent = best ? `Save ${formatMoney(pricing.discount)}` : 'Buy 1, get 1 free';
                badge.title = eligible.map(promotion => `${promotion.title}: ${promotionLabel(promotion)}`).join('; ');
                copy.append(badge);
            }
            if (picked) {
                const badge = document.createElement('span');
                badge.className = 'drink-badge';
                badge.textContent = weatherPick.badge;
                copy.append(badge);
            }

            card.append(photo, copy);
            menuGrid.append(card);
        });
    }

    menuSearch.addEventListener('input', renderMenu);

    async function loadMenu() {
        menuStatus.textContent = 'Loading drinks...';
        menuStatus.classList.remove('error');
        try {
            const response = await fetch('/api/menu');
            if (!response.ok) {
                throw new Error('Menu request failed');
            }
            const menu = await response.json();
            menuDrinks = menu
                .map((item) => ({
                    menu_item_id: item.menu_item_id,
                    name: item.name,
                    price: Number(item.price),
                    category: categoryFor(item.name, item.category)
                }))
                .filter((item) => item.category);
            renderMenu();
        } catch (err) {
            menuDrinks = [];
            menuGrid.replaceChildren();
            menuStatus.textContent = 'Menu unavailable. Try again in a moment.';
            menuStatus.classList.add('error');
        }
    }

    const orderForm = document.getElementById('order-form');
    const customerNameInput = document.getElementById('customer-name');
    const placeOrderBtn = document.getElementById('place-order-btn');
    const formStatus = document.getElementById('form-status');
    const confirmation = document.getElementById('confirmation');
    const confirmationNumber = document.getElementById('confirmation-number');
    const confirmationMessage = document.getElementById('confirmation-message');
    const confirmationDetails = document.getElementById('confirmation-details');
    const newOrderBtn = document.getElementById('new-order-btn');
    const checkoutSummary = document.getElementById('checkout-summary');
    const checkoutItems = document.getElementById('checkout-items');

    function renderCheckoutPreview() {
        checkoutItems.replaceChildren();
        for (const item of cart.values()) {
            const li = document.createElement('li');
            const title = document.createElement('strong');
            title.textContent = `${item.quantity}× ${item.name}`;
            const meta = document.createElement('span');
            meta.textContent = itemSummaryText(item);
            li.append(title, meta);
            checkoutItems.append(li);
        }
    }

    function updatePlaceOrderState() {
        const totals = cartTotals();
        checkoutBtn.disabled = cart.size === 0 || !dealsReady || submitting;
        checkoutLabel.textContent = cart.size === 0 ? 'Add a drink' : 'Checkout';
        checkoutTotal.hidden = cart.size === 0;
        checkoutTotal.textContent = formatMoney(totals.total);
        placeOrderBtn.disabled = customerNameInput.value.trim() === '' || !dealsReady || submitting || cart.size === 0;
        const saved = roundMoney(totals.promotionDiscount + totals.discount);
        checkoutSummary.textContent = dealsReady
            ? `Total ${formatMoney(totals.total)} with tax${saved > 0 ? `. You saved ${formatMoney(saved)}` : ''}.`
            : 'Checking deals…';
        if (cart.size === 0) {
            checkoutSheet.hidden = true;
            if (confirmation.hidden) {
                setBackgroundHidden(false);
            }
        }
    }

    async function openCheckout() {
        if (cart.size === 0) {
            return;
        }
        checkoutReturnFocus = document.activeElement;
        if (!await loadPromotions() || cart.size === 0) return;
        formStatus.textContent = '';
        renderCheckoutPreview();
        checkoutSheet.hidden = false;
        setBackgroundHidden(true);
        customerNameInput.focus();
    }

    function closeCheckout() {
        checkoutSheet.hidden = true;
        if (confirmation.hidden) {
            setBackgroundHidden(false);
        }
        if (checkoutReturnFocus && typeof checkoutReturnFocus.focus === 'function') {
            checkoutReturnFocus.focus();
        }
    }

    customerNameInput.addEventListener('input', updatePlaceOrderState);
    checkoutBtn.addEventListener('click', openCheckout);
    checkoutBack.addEventListener('click', closeCheckout);
    checkoutSheet.addEventListener('click', (event) => {
        if (event.target === checkoutSheet) {
            closeCheckout();
        }
    });
    checkoutSheet.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeCheckout();
            return;
        }
        if (event.key !== 'Tab') {
            return;
        }
        const focusable = [...checkoutSheet.querySelectorAll('button, input')].filter((el) => !el.disabled);
        if (focusable.length === 0) {
            return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });

    orderForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submitting || !dealsReady) return;
        const customerName = customerNameInput.value.trim();
        const totals = cartTotals();
        if (!customerName || cart.size === 0) {
            formStatus.textContent = 'Enter a name to place the order.';
            formStatus.classList.remove('ok');
            return;
        }

        submitting = true;
        updatePlaceOrderState();
        formStatus.textContent = 'Sending order...';
        formStatus.classList.remove('ok');

        try {
            const response = await fetch('/api/orders', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    items: [...cart.values()].map((item) => ({
                        menu_item_id: item.menu_item_id,
                        quantity: item.quantity,
                        sweetness: item.sweetness,
                        ice: item.ice,
                        size: item.size,
                        toppings: item.toppings.map((topping) => topping.menu_item_id)
                    })),
                    customer_name: customerName,
                    total_price: totals.total,
                    order_source: 'kiosk',
                    ...(customer ? { customer_id: customer.customerId } : {}),
                    ...(customer && selectedRewardId ? { reward_id: selectedRewardId } : {})
                })
            });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) {
                if (response.status === 409 && Array.isArray(body.active_promotions) && Array.isArray(body.menu_items)) {
                    activePromotions = body.active_promotions;
                    body.menu_items.forEach(item => {
                        for (const selected of cart.values()) {
                            if (selected.menu_item_id === item.menu_item_id) {
                                Object.assign(selected, { price: item.price, name: item.name, category: item.category });
                            }
                        }
                        const drink = menuDrinks.find(drink => drink.menu_item_id === item.menu_item_id);
                        if (drink) Object.assign(drink, { price: item.price, name: item.name, category: categoryFor(item.name, item.category) });
                    });
                    if (Array.isArray(body.toppings)) {
                        toppingCatalog = body.toppings;
                        for (const selected of cart.values()) {
                            selected.toppings = selected.toppings.map((topping) => (
                                toppingCatalog.find((entry) => entry.menu_item_id === topping.menu_item_id) || topping
                            ));
                        }
                    }
                    showDeals();
                    renderMenu();
                    renderCart();
                }
                throw new Error(body.error || 'The order could not be saved.');
            }

            if (customer && body.points_remaining != null) {
                customer.points = body.points_remaining;
                currentPoints.textContent = String(body.points_remaining);
                selectedRewardId = null;
                renderRewards();
            }

            const snapshot = [...cart.values()].map((item) => ({ ...item, summary: itemSummaryText(item) }));
            confirmationNumber.textContent = `#${body.order_id}`;
            const earnedLine = customer && body.points_remaining != null
                ? ` +${body.points_earned} points, ${body.points_remaining} total.`
                : '';
            confirmationMessage.textContent = `Thanks, ${body.customer_name}. Total ${formatMoney(body.total_price)}.${earnedLine}`;
            confirmationDetails.replaceChildren();
            const receiptHeading = document.createElement('h3');
            receiptHeading.textContent = 'Order Summary';
            const receiptList = document.createElement('ul');
            receiptList.className = 'confirmation-items';
            snapshot.forEach((item) => {
                const li = document.createElement('li');
                const left = document.createElement('span');
                left.textContent = `${item.quantity}× ${item.name}${item.summary ? ` (${item.summary})` : ''}`;
                const right = document.createElement('strong');
                const toppingPrice = item.toppings.reduce((sum, t) => sum + t.price, 0);
                right.textContent = formatMoney(roundMoney(item.price + item.sizeExtra + toppingPrice) * item.quantity);
                li.append(left, right);
                receiptList.append(li);
            });
            const receiptTotal = document.createElement('p');
            receiptTotal.className = 'confirmation-totals';
            receiptTotal.textContent = `Subtotal ${formatMoney(body.subtotal)} · Tax ${formatMoney(body.tax)} · Paid ${formatMoney(body.total_price)}`;
            confirmationDetails.append(receiptHeading, receiptList, receiptTotal);
            checkoutSheet.hidden = true;
            confirmation.hidden = false;
            setBackgroundHidden(true);
            cartStatus.textContent = confirmationMessage.textContent;
            newOrderBtn.focus();
        } catch (err) {
            formStatus.textContent = err.message;
            formStatus.classList.remove('ok');
        } finally {
            submitting = false;
            updatePlaceOrderState();
        }
    });

    newOrderBtn.addEventListener('click', () => {
        cart.clear();
        customerNameInput.value = customer ? customer.customerName : '';
        formStatus.textContent = '';
        cartStatus.textContent = '';
        confirmationDetails.replaceChildren();
        confirmation.hidden = true;
        setBackgroundHidden(false);
        renderCart();
        const selectedTab = tablist.querySelector('[aria-selected="true"]');
        if (selectedTab) {
            selectedTab.focus();
        }
    });

    // Carol Motor Tremor Protection: 350ms click debouncing
    let lastCardClickTime = 0;
    menuGrid.addEventListener('click', (event) => {
        const card = event.target.closest('.drink-card');
        if (!card) {
            return;
        }
        const now = Date.now();
        if (now - lastCardClickTime < 350) {
            return; // Ignore accidental double-tap jitter
        }
        lastCardClickTime = now;
        openToppings({
            menu_item_id: Number(card.dataset.id),
            name: card.querySelector('.drink-name').textContent,
            price: Number(card.dataset.price),
            category: card.dataset.category,
            image: card.querySelector('img').getAttribute('src')
        });
    });

    const toppingDialog = document.getElementById('topping-dialog');
    const toppingForm = document.getElementById('topping-form');
    const toppingTitle = document.getElementById('topping-title');
    const toppingDrink = document.getElementById('topping-drink');
    const toppingList = document.getElementById('topping-list');
    const toppingStatus = document.getElementById('topping-status');
    const toppingAdd = document.getElementById('topping-add');
    const toppingCancel = document.getElementById('topping-cancel');
    const sweetnessGroup = document.getElementById('sweetness-group');
    const temperatureGroup = document.getElementById('temperature-group');
    const temperatureOptions = document.getElementById('temperature-options');
    const iceGroup = document.getElementById('ice-group');
    const iceRuleNote = document.getElementById('ice-rule-note');
    const sizeGroup = document.getElementById('size-group');
    const toppingsLabel = document.getElementById('toppings-label');
    const modalQtyMinus = document.getElementById('modal-qty-minus');
    const modalQtyPlus = document.getElementById('modal-qty-plus');
    const modalQtyValue = document.getElementById('modal-qty-value');

    function syncCartToppings() {
        for (const item of cart.values()) {
            item.toppings = item.toppings.map((topping) => (
                toppingCatalog.find((entry) => entry.menu_item_id === topping.menu_item_id) || topping
            ));
        }
    }

    async function fetchToppings() {
        const response = await fetch('/api/kiosk/toppings', { cache: 'no-store' });
        const body = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(body)) {
            throw new Error(body?.error || 'Toppings unavailable');
        }
        toppingCatalog = body;
        syncCartToppings();
        return body;
    }

    function selectedToppings() {
        return toppingCatalog.filter((topping) => selectedToppingIds.has(topping.menu_item_id));
    }

    function cartWithoutPendingEdit() {
        return [...cart.values()].filter(line => line.key !== editingCartKey);
    }

    function maxModalQuantity() {
        if (!pendingDrink) return 20;
        const otherInCart = [...cart.values()]
            .filter((line) => line.menu_item_id === pendingDrink.menu_item_id && line.key !== editingCartKey)
            .reduce((sum, line) => sum + line.quantity, 0);
        return Math.max(1, 20 - otherInCart);
    }

    function updateConfiguredPrice() {
        if (!pendingDrink) return;
        const toppingPrice = selectedToppings().reduce((sum, topping) => sum + topping.price, 0);
        const unitTotal = roundMoney(pendingDrink.price + pendingOptions.extraCents / 100 + toppingPrice);
        const lineTotal = roundMoney(unitTotal * pendingQuantity);
        toppingDrink.textContent = pendingQuantity > 1
            ? `${formatMoney(unitTotal)} each · ${pendingQuantity}× = ${formatMoney(lineTotal)}`
            : formatMoney(unitTotal);
        const verb = editingCartKey ? 'Save changes' : (pendingDrink.category === 'Food' ? 'Add to order' : 'Add drink');
        toppingAdd.textContent = `${verb} · ${formatMoney(lineTotal)}`;
        modalQtyValue.textContent = String(pendingQuantity);
        modalQtyMinus.disabled = pendingQuantity <= 1;
        modalQtyPlus.disabled = pendingQuantity >= maxModalQuantity();
    }

    function renderOptionRow(container, choices, selected, onSelect) {
        container.replaceChildren();
        choices.forEach((choice) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'option-chip';
            button.dataset.value = choice.value;
            button.disabled = Boolean(choice.disabled);
            button.setAttribute('aria-pressed', choice.value === selected && !choice.disabled ? 'true' : 'false');
            button.textContent = choice.label;
            button.addEventListener('click', () => {
                if (choice.disabled) return;
                if (onSelect) {
                    onSelect(choice.value);
                    return;
                }
                const next = parseDrinkOptions({ ...pendingOptions, [container.dataset.field]: choice.value });
                if (!next) return;
                pendingOptions = next;
                if (container.dataset.field === 'ice' && next.ice !== 'Hot') {
                    lastColdIce = next.ice;
                }
                renderDrinkOptions();
                updateConfiguredPrice();
                [...container.querySelectorAll('.option-chip')].find((btn) => btn.dataset.value === choice.value)?.focus();
            });
            container.append(button);
        });
    }

    function renderDrinkOptions() {
        const frozen = isFrozenDrink(pendingDrink?.name);
        const hotOnly = isHotOnlyDrink(pendingDrink?.name);
        if (frozen && ['Hot', 'Less Ice'].includes(pendingOptions.ice)) {
            pendingOptions = parseDrinkOptions({ ...pendingOptions, ice: 'Regular Ice' });
        }
        if (hotOnly && pendingOptions.ice !== 'Hot') {
            pendingOptions = parseDrinkOptions({ ...pendingOptions, ice: 'Hot' });
        }

        const isHot = pendingOptions.ice === 'Hot';
        renderOptionRow(
            document.getElementById('sweetness-options'),
            SWEETNESS.map((value) => ({ value, label: value })),
            pendingOptions.sweetness
        );

        renderOptionRow(
            temperatureOptions,
            [
                { value: 'Iced', label: 'Iced / Cold', disabled: hotOnly },
                { value: 'Hot', label: 'Hot', disabled: frozen }
            ],
            isHot ? 'Hot' : 'Iced',
            (temp) => {
                const nextIce = temp === 'Hot'
                    ? 'Hot'
                    : (frozen && lastColdIce === 'Less Ice' ? 'Regular Ice' : lastColdIce);
                const next = parseDrinkOptions({ ...pendingOptions, ice: nextIce });
                if (!next) return;
                pendingOptions = next;
                renderDrinkOptions();
                updateConfiguredPrice();
                [...temperatureOptions.querySelectorAll('.option-chip')].find((btn) => btn.dataset.value === temp)?.focus();
            }
        );

        const coldIceChoices = ICE.filter((value) => value !== 'Hot');
        renderOptionRow(
            document.getElementById('ice-options'),
            coldIceChoices.map((value) => ({
                value,
                label: value,
                disabled: isHot || (frozen && value === 'Less Ice')
            })),
            isHot ? '' : pendingOptions.ice
        );

        if (isHot) {
            iceRuleNote.textContent = 'Hot drinks are served without ice.';
            iceRuleNote.hidden = false;
        } else if (frozen) {
            iceRuleNote.textContent = 'Slush and ice-blended drinks cannot be made Hot or Less Ice.';
            iceRuleNote.hidden = false;
        } else {
            iceRuleNote.textContent = '';
            iceRuleNote.hidden = true;
        }

        renderOptionRow(
            document.getElementById('size-options'),
            SIZES.map((size) => ({
                value: size.name,
                label: size.name === 'Medium' ? 'Medium (Regular)' : sizeLabel(size.name)
            })),
            pendingOptions.size
        );
    }

    function renderToppingChoices() {
        toppingList.replaceChildren();
        updateConfiguredPrice();
        if (toppingCatalog.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'checkout-copy';
            empty.textContent = 'No toppings right now.';
            toppingList.append(empty);
            return;
        }
        toppingCatalog.forEach((topping) => {
            const pressed = selectedToppingIds.has(topping.menu_item_id);
            const selected = toppingCatalog.filter((entry) => selectedToppingIds.has(entry.menu_item_id) || entry.menu_item_id === topping.menu_item_id);
            const short = kioskToppings.inventoryShortfall([...cartWithoutPendingEdit(), { quantity: pendingQuantity, toppings: selected }]);
            const blocked = !pressed && (topping.servings < 1 || Boolean(short));
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'topping-option';
            button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
            button.disabled = blocked;
            const title = document.createElement('span');
            title.className = 'topping-name';
            title.textContent = topping.name;
            const price = document.createElement('span');
            price.className = 'topping-price';
            price.textContent = `+${formatMoney(topping.price)}`;
            const stock = document.createElement('span');
            stock.className = 'topping-stock';
            stock.textContent = topping.servings < 1 ? 'Sold out' : 'No more left for this order';
            stock.hidden = !blocked;
            const mark = document.createElement('span');
            mark.className = 'topping-selected';
            mark.textContent = 'Selected';
            mark.hidden = !pressed;
            button.append(title, price, stock, mark);
            button.addEventListener('click', () => {
                if (pressed) selectedToppingIds.delete(topping.menu_item_id);
                else selectedToppingIds.add(topping.menu_item_id);
                toppingStatus.textContent = pressed ? `${topping.name} removed.` : `${topping.name} selected.`;
                toppingStatus.classList.remove('is-error');
                renderToppingChoices();
            });
            toppingList.append(button);
        });
    }

    async function openToppings(drink, editKey = null) {
        const water = drink.category === 'Water' || /^water$/i.test(drink.name);
        if (water) {
            addToCart(drink, [], parseDrinkOptions(DEFAULTS), 1, null);
            return;
        }
        const food = drink.category === 'Food';
        pendingDrink = drink;
        editingCartKey = editKey;
        const existing = editKey ? cart.get(editKey) : null;
        pendingOptions = parseDrinkOptions(existing || DEFAULTS);
        pendingQuantity = existing ? existing.quantity : 1;
        lastColdIce = pendingOptions.ice !== 'Hot' ? pendingOptions.ice : 'Regular Ice';
        selectedToppingIds = new Set(existing ? existing.toppings.map(topping => topping.menu_item_id) : []);

        sweetnessGroup.hidden = food;
        temperatureGroup.hidden = food;
        iceGroup.hidden = food;
        sizeGroup.hidden = food;
        toppingsLabel.hidden = food;
        toppingList.hidden = food;

        toppingReturnFocus = document.activeElement;
        toppingTitle.textContent = existing ? `Edit ${drink.name}` : drink.name;
        renderDrinkOptions();
        updateConfiguredPrice();
        toppingStatus.textContent = food ? '' : 'Loading toppings…';
        toppingStatus.classList.remove('is-error');
        toppingList.replaceChildren();
        toppingAdd.disabled = !food;
        toppingDialog.showModal();
        try {
            if (food) toppingCatalog = [];
            else await fetchToppings();
            renderToppingChoices();
            renderCart();
            toppingStatus.textContent = '';
        } catch (err) {
            toppingStatus.textContent = 'Toppings unavailable. You can still add the drink.';
            toppingStatus.classList.add('is-error');
        } finally {
            toppingAdd.disabled = false;
            toppingAdd.focus();
        }
    }

    modalQtyMinus.addEventListener('click', () => {
        if (pendingQuantity <= 1) return;
        pendingQuantity -= 1;
        updateConfiguredPrice();
        renderToppingChoices();
    });

    modalQtyPlus.addEventListener('click', () => {
        if (pendingQuantity >= maxModalQuantity()) return;
        const nextQty = pendingQuantity + 1;
        const short = kioskToppings.inventoryShortfall([...cartWithoutPendingEdit(), { quantity: nextQty, toppings: selectedToppings() }]);
        if (short) {
            toppingStatus.textContent = `${short.name} only has ${short.available} left.`;
            toppingStatus.classList.add('is-error');
            return;
        }
        toppingStatus.textContent = '';
        toppingStatus.classList.remove('is-error');
        pendingQuantity = nextQty;
        updateConfiguredPrice();
        renderToppingChoices();
    });

    toppingCancel.addEventListener('click', () => {
        toppingDialog.close();
    });
    toppingDialog.addEventListener('close', () => {
        pendingDrink = null;
        editingCartKey = null;
        if (toppingReturnFocus && typeof toppingReturnFocus.focus === 'function') {
            toppingReturnFocus.focus();
        }
    });
    toppingForm.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!pendingDrink) return;
        const selected = toppingCatalog.filter((topping) => selectedToppingIds.has(topping.menu_item_id));
        const ruleError = validateDrinkRules({
            name: pendingDrink.name,
            category: pendingDrink.category,
            sweetness: pendingOptions.sweetness,
            ice: pendingOptions.ice,
            size: pendingOptions.size,
            toppingCount: selected.length
        });
        if (ruleError) {
            toppingStatus.textContent = ruleError;
            toppingStatus.classList.add('is-error');
            return;
        }
        const short = kioskToppings.inventoryShortfall([...cartWithoutPendingEdit(), { quantity: pendingQuantity, toppings: selected }]);
        if (short) {
            toppingStatus.textContent = `${short.name} only has ${short.available} left.`;
            toppingStatus.classList.add('is-error');
            return;
        }
        const drink = pendingDrink;
        const options = pendingOptions;
        const quantity = pendingQuantity;
        const editKey = editingCartKey;
        toppingDialog.close();
        addToCart(drink, selected, options, quantity, editKey);
    });

    // Carol & Usability: Explicit Clear Cart Confirmation Flow
    if (clearCartBtn) {
        clearCartBtn.addEventListener('click', () => {
            if (cart.size === 0) return;
            if (clearCartDialog && typeof clearCartDialog.showModal === 'function') {
                clearCartDialog.showModal();
            } else if (confirm('Clear your order?')) {
                cart.clear();
                cartStatus.textContent = 'Order cleared.';
                renderCart();
            }
        });
    }

    if (confirmClearBtn) {
        confirmClearBtn.addEventListener('click', () => {
            cart.clear();
            if (clearCartDialog && clearCartDialog.open) {
                clearCartDialog.close();
            }
            cartStatus.textContent = 'Order cleared.';
            renderCart();
        });
    }

    if (cancelClearBtn) {
        cancelClearBtn.addEventListener('click', () => {
            if (clearCartDialog && clearCartDialog.open) {
                clearCartDialog.close();
            }
        });
    }

    const loyaltyOpen = document.getElementById('loyalty-open');
    const loyaltyWelcome = document.getElementById('loyalty-welcome');
    const loyaltySignout = document.getElementById('loyalty-signout');
    const loyaltyDialog = document.getElementById('loyalty-dialog');
    const loyaltyForm = document.getElementById('loyalty-form');
    const loyaltyPhone = document.getElementById('loyalty-phone');
    const loyaltyName = document.getElementById('loyalty-name');
    const loyaltyNameLabel = document.getElementById('loyalty-name-label');
    const loyaltyStatus = document.getElementById('loyalty-status');
    const loyaltySubmit = document.getElementById('loyalty-submit');
    const loyaltyCancel = document.getElementById('loyalty-cancel');

    function renderRewards() {
        const signedIn = Boolean(customer);
        loyaltyOpen.hidden = signedIn;
        loyaltyWelcome.hidden = !signedIn;
        loyaltySignout.hidden = !signedIn;
        pointsLabel.hidden = !signedIn;
        rewardListEl.replaceChildren();
        if (!signedIn) {
            return;
        }
        currentPoints.textContent = String(customer.points);
        const greeting = customer.returning ? 'Welcome back' : 'Welcome';
        loyaltyWelcome.textContent = `${greeting}, ${customer.customerName}. ${customer.points} points`;
        const rewards = kioskRewards.availableRewards(customer.points);
        if (selectedRewardId && !rewards.some((reward) => reward.id === selectedRewardId)) {
            selectedRewardId = null;
        }
        if (rewards.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'loyalty-welcome';
            empty.textContent = `First reward at ${kioskRewards.rewardList()[0].points} points.`;
            rewardListEl.append(empty);
            return;
        }
        rewards.forEach((reward) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'reward-btn';
            const pressed = selectedRewardId === reward.id;
            button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
            button.textContent = `${reward.label} · ${reward.points} points`;
            button.addEventListener('click', () => {
                selectedRewardId = pressed ? null : reward.id;
                renderRewards();
                renderCart();
                cartStatus.textContent = selectedRewardId
                    ? `${reward.label} applied. Total ${formatMoney(cartTotals().total)}.`
                    : `Reward removed. Total ${formatMoney(cartTotals().total)}.`;
            });
            rewardListEl.append(button);
        });
    }

    function applyCustomer(body, returning) {
        customer = {
            customerId: body.customer_id,
            customerName: body.full_name,
            points: body.points_balance,
            returning
        };
        selectedRewardId = null;
        if (!customerNameInput.value.trim()) {
            customerNameInput.value = customer.customerName;
            updatePlaceOrderState();
        }
        renderRewards();
        renderCart();
    }

    function setPhoneDigits(next) {
        loyaltyPhone.value = String(next).replace(/\D/g, '').slice(0, 10);
    }

    loyaltyOpen.addEventListener('click', () => {
        loyaltyStatus.textContent = '';
        setPhoneDigits('');
        loyaltyName.value = '';
        loyaltyName.hidden = true;
        loyaltyNameLabel.hidden = true;
        loyaltyName.required = false;
        loyaltyDialog.showModal();
        loyaltyPhone.focus();
    });

    loyaltyDialog.querySelector('.keypad').addEventListener('click', (event) => {
        const key = event.target.closest('button')?.dataset.key;
        if (!key) {
            return;
        }
        if (key === 'delete') {
            setPhoneDigits(loyaltyPhone.value.slice(0, -1));
        } else if (key === 'clear') {
            setPhoneDigits('');
        } else {
            setPhoneDigits(loyaltyPhone.value + key);
        }
        loyaltyPhone.focus();
    });

    loyaltyPhone.addEventListener('input', () => {
        setPhoneDigits(loyaltyPhone.value);
        loyaltyStatus.textContent = '';
    });

    loyaltyCancel.addEventListener('click', () => {
        loyaltyDialog.close();
    });

    loyaltyForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const phone = loyaltyPhone.value;
        if (!kioskRewards.normalizePhone(phone)) {
            loyaltyStatus.textContent = 'Enter a 10-digit phone number.';
            return;
        }
        loyaltySubmit.disabled = true;
        loyaltyStatus.textContent = 'Looking up rewards...';
        try {
            const response = await fetch('/api/loyalty/lookup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    phone,
                    name: loyaltyName.hidden ? '' : loyaltyName.value.trim()
                })
            });
            const body = await response.json().catch(() => ({}));
            if (response.status === 400 && body.needsName) {
                loyaltyName.hidden = false;
                loyaltyNameLabel.hidden = false;
                loyaltyName.required = true;
                loyaltyStatus.textContent = body.error;
                loyaltyName.focus();
                return;
            }
            if (!response.ok) {
                throw new Error(body.error || 'Unable to look up rewards');
            }
            applyCustomer(body, response.status === 200);
            loyaltyDialog.close();
            cartStatus.textContent = loyaltyWelcome.textContent;
        } catch (err) {
            loyaltyStatus.textContent = err.message;
        } finally {
            loyaltySubmit.disabled = false;
        }
    });

    loyaltySignout.addEventListener('click', () => {
        customer = null;
        selectedRewardId = null;
        renderRewards();
        renderCart();
        cartStatus.textContent = 'Signed out of rewards.';
    });

    const weatherEmoji = document.getElementById('weather-emoji');
    const weatherIcon = document.getElementById('weather-icon');
    const weatherTemp = document.getElementById('weather-temp');
    const weatherBannerText = document.getElementById('weather-banner-text');
    const weatherRecommendation = document.getElementById('weather-recommendation');

    function isWeatherPick(drink) {
        if (!weatherPick || drink.category !== weatherPick.recommendationCategory) {
            return false;
        }
        const names = weatherPick.highlightNames;
        if (!Array.isArray(names)) {
            return true;
        }
        return names.includes(drink.name.trim().toLowerCase());
    }

    function showWeather(body) {
        if (typeof body?.tempF !== 'number' || typeof body.bannerText !== 'string' || typeof body.recommendationText !== 'string') {
            return;
        }
        weatherPick = body;
        weatherTemp.textContent = `${body.tempF}°F`;
        weatherBannerText.textContent = body.bannerText;
        weatherRecommendation.textContent = body.recommendationText;
        weatherEmoji.textContent = body.emoji || '🧋';
        weatherIcon.onload = () => {
            weatherIcon.hidden = false;
            weatherEmoji.hidden = true;
        };
        weatherIcon.onerror = () => {
            weatherIcon.removeAttribute('src');
            weatherIcon.hidden = true;
            weatherEmoji.hidden = false;
        };
        if (body.icon) {
            weatherEmoji.hidden = true;
            weatherIcon.hidden = false;
            weatherIcon.src = body.icon;
        } else {
            weatherIcon.removeAttribute('src');
            weatherIcon.hidden = true;
            weatherEmoji.hidden = false;
        }
        if (!userChoseCategory && body.recommendationCategory) {
            selectCategory(body.recommendationCategory);
        } else {
            renderMenu();
        }
    }

    async function loadWeather() {
        try {
            const response = await fetch('/api/weather');
            const body = await response.json();
            if (!response.ok) {
                throw new Error(body.error || 'Weather request failed');
            }
            showWeather(body);
        } catch {
            showWeather(weatherFallback);
        }
    }

    function showDeals() {
        dealsBanner.hidden = activePromotions.length === 0;
        dealsMessage.textContent = activePromotions.map(promotion =>
            `${promotion.title}: ${promotionLabel(promotion)}${promotion.target_category === 'ALL' || !promotion.target_category ? '' : ` on ${promotion.target_category}`}`
        ).join(' · ');
    }

    async function loadPromotions() {
        if (promotionsRequest) return promotionsRequest;
        promotionsRequest = (async () => {
            let changed = false;
            try {
                const response = await fetch('/api/promotions/active', { cache: 'no-store' });
                const body = await response.json();
                if (!response.ok || !Array.isArray(body)) throw new Error('Deals unavailable');
                changed = !dealsReady || JSON.stringify(body) !== JSON.stringify(activePromotions);
                activePromotions = body;
                dealsReady = true;
                showDeals();
                return true;
            } catch {
                changed = dealsReady || activePromotions.length > 0;
                dealsReady = false;
                activePromotions = [];
                dealsBanner.hidden = false;
                dealsMessage.textContent = "Can't load deals. Checkout reopens once we reconnect.";
                return false;
            } finally {
                if (changed) {
                    renderMenu();
                    renderCart();
                }
            }
        })();
        try { return await promotionsRequest; }
        finally { promotionsRequest = null; }
    }

    const selectedTab = tablist.querySelector('[aria-selected="true"]');
    if (selectedTab) {
        selectedTab.focus();
    }
    KioskChat.init({ getCart: () => [...cart.values()].map(({ menu_item_id, quantity, toppings, sweetness, ice, size }) => ({ menu_item_id, quantity, sweetness, ice, size, toppings: toppings.map((topping) => topping.name) })) });
    renderCart();
    loadMenu();
    loadPromotions();
    loadWeather();
    window.setInterval(loadWeather, 15 * 60 * 1000);
    window.setInterval(() => { if (!submitting) loadPromotions(); }, 30 * 1000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && !submitting) loadPromotions();
    });

})();
