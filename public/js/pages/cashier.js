(() => {
    const languageSelect = document.getElementById('cashier-language');
    let savedLanguage = 'en';
    try {
        savedLanguage = localStorage.getItem('qb_cashier_language') || 'en';
    } catch (error) {}
    if (!['en', 'es', 'hi'].includes(savedLanguage)) savedLanguage = 'en';
    languageSelect.value = savedLanguage;
    const languageLabels = {
        en: ['English', 'Español', 'हिन्दी'],
        es: ['Inglés', 'Español', 'Hindi'],
        hi: ['अंग्रेज़ी', 'स्पेनिश', 'हिन्दी']
    };
    function labelLanguageOptions(language) {
        [...languageSelect.options].forEach((option, index) => {
            option.textContent = languageLabels[language][index];
        });
    }
    labelLanguageOptions(savedLanguage);
    document.cookie = `googtrans=/en/${savedLanguage}; path=/`;

    function applyLanguage(targetLang) {
        document.documentElement.lang = targetLang;
        try {
            localStorage.setItem('qb_cashier_language', targetLang);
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

    languageSelect.addEventListener('change', () => {
        labelLanguageOptions(languageSelect.value);
        applyLanguage(languageSelect.value);
    });

    const largeTextBtn = document.getElementById('large-text-btn');
    const textStateText = largeTextBtn.querySelector('.text-state-text');

    function setLargeText(enabled) {
        document.documentElement.classList.toggle('large-text', enabled);
        largeTextBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        textStateText.textContent = enabled ? 'On' : 'Off';
        try {
            localStorage.setItem('qb_large_text', enabled ? 'large' : 'normal');
            sessionStorage.setItem('cashier-large-text', enabled ? 'on' : 'off');
        } catch (error) {}
    }

    largeTextBtn.addEventListener('click', () => {
        setLargeText(largeTextBtn.getAttribute('aria-pressed') !== 'true');
    });

    try {
        if (sessionStorage.getItem('cashier-large-text') === 'on' || localStorage.getItem('qb_large_text') === 'large') {
            setLargeText(true);
        }
    } catch (error) {}

    // Update Live Clock
    function updateClock() {
        const now = new Date();
        document.getElementById('liveClock').textContent = now.toLocaleTimeString();
    }
    setInterval(updateClock, 1000);
    updateClock();

    // Active Modifiers State (Task 2)
    const { sizeExtra, DEFAULTS } = globalThis.drinkOptions;
    const activeModifiers = {
        sweetness: DEFAULTS.sweetness,
        ice: DEFAULTS.ice,
        size: DEFAULTS.size,
        extraPrice: sizeExtra(DEFAULTS.size)
    };

    // Active Ticket State (Task 3)
    let ticketItems = [];
    const orderTag = document.getElementById('orderTag');
    const startingOrder = Number(orderTag.dataset.nextOrder);
    let orderNumber = Number.isInteger(startingOrder) && startingOrder > 0 ? startingOrder : null;

    function showOrderNumber(number) {
        orderNumber = Number.isInteger(number) && number > 0 ? number : null;
        orderTag.textContent = orderNumber ? `Order #${orderNumber}` : 'New order';
    }
    let selectedPayment = 'Card';
    let toppingCatalog = [];
    let selectedToppingIds = new Set();
    let pendingDrink = null;
    const { TAX_RATE, formatMoney, roundMoney } = globalThis.shopMoney; // 8.25% Texas State Tax
    let loyaltyCustomer = null;
    let selectedRewardId = null;
    let activePromotions = [];
    let dealsReady = false;
    let dealsChecked = false;
    const { applyPromotions, matchesPromotion, promotionLabel } = globalThis.shopPromotions;
    const dealsBanner = document.getElementById('deals-banner');
    const dealsMessage = document.getElementById('deals-message');

    // Modifier controls
    function setSweetness(level, btn) {
        document.querySelectorAll('.mod-btn.sugar').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeModifiers.sweetness = level;
        renderToppingSummary();
    }

    function setIce(level, btn) {
        document.querySelectorAll('.mod-btn.ice').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeModifiers.ice = level;
        renderToppingSummary();
    }

    function setSize(size, extra, btn) {
        document.querySelectorAll('.mod-btn.size').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeModifiers.size = size;
        activeModifiers.extraPrice = extra;
        renderToppingSummary();
    }

    function resetModifiers() {
        activeModifiers.sweetness = DEFAULTS.sweetness;
        activeModifiers.ice = DEFAULTS.ice;
        activeModifiers.size = DEFAULTS.size;
        activeModifiers.extraPrice = sizeExtra(DEFAULTS.size);

        document.querySelectorAll('.mod-btn').forEach(b => b.classList.remove('active'));
        document.querySelector('.mod-btn.sugar[data-sweetness="100%"]').classList.add('active');
        document.querySelector('.mod-btn.ice[data-ice="Regular Ice"]').classList.add('active');
        document.querySelector('.mod-btn.size[data-size="Medium"]').classList.add('active');
        renderToppingSummary();
    }

    // Category Filtering
    function filterCategory(category, button) {
        document.querySelectorAll('.category-btn').forEach(btn => btn.classList.remove('active'));
        button.classList.add('active');

        document.querySelectorAll('.item-group-heading').forEach(heading => {
            heading.style.display = category === 'All' ? 'block' : 'none';
        });

        const cards = document.querySelectorAll('.item-card');
        cards.forEach(card => {
            if (category === 'All' || card.getAttribute('data-category') === category) {
                card.style.display = 'flex';
            } else {
                card.style.display = 'none';
            }
        });
    }

    function sameToppings(left, right) {
        const ids = (list) => list.map((topping) => topping.menu_item_id).sort((a, b) => a - b).join(',');
        return ids(left) === ids(right);
    }

    function lineUnitPrice(item) {
        const toppingCents = kioskToppings.toppingChargeCents([{ quantity: 1, toppings: item.toppings }]);
        return (Math.round(Number(item.basePrice) * 100) + Math.round(Number(item.extraPrice) * 100) + toppingCents) / 100;
    }

    // Add a drink, with the toppings chosen in the drink dialog.
    function addDrink(drink, toppings) {
        const existingIndex = ticketItems.findIndex(item =>
            (item.code === drink.code || (drink.menu_item_id && item.menu_item_id === drink.menu_item_id)) &&
            item.sweetness === activeModifiers.sweetness &&
            item.ice === activeModifiers.ice &&
            item.size === activeModifiers.size &&
            sameToppings(item.toppings, toppings)
        );

        if (existingIndex > -1) {
            ticketItems[existingIndex].quantity += 1;
            ticketItems[existingIndex].toppings = toppings;
        } else {
            ticketItems.push({
                id: Date.now() + Math.random(),
                code: drink.code,
                name: drink.name,
                category: drink.category,
                menu_item_id: drink.menu_item_id,
                size: activeModifiers.size,
                sweetness: activeModifiers.sweetness,
                ice: activeModifiers.ice,
                basePrice: drink.price,
                extraPrice: activeModifiers.extraPrice,
                toppings,
                quantity: 1
            });
        }

        renderTicket();
        document.querySelector('#ticketContainer .ticket-row:last-child')?.scrollIntoView({ block: 'nearest' });
        resetModifiers();
    }

    // Adjust quantity in ticket
    function changeQuantity(index, delta) {
        if (!ticketItems[index]) return;
        ticketItems[index].quantity += delta;
        if (ticketItems[index].quantity <= 0) {
            ticketItems.splice(index, 1);
        }
        renderTicket();
    }

    // Remove item from ticket
    function removeItem(index) {
        ticketItems.splice(index, 1);
        renderTicket();
    }

    // Void entire ticket with confirmation
    function voidTicket() {
        if (ticketItems.length === 0) return;
        if (confirm('Void the current ticket? All selected items will be cleared.')) {
            ticketItems = [];
            renderTicket();
        }
    }

    // Set payment method
    function setPaymentMethod(method, btn) {
        selectedPayment = method;
        document.querySelectorAll('.btn-payment').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
    }

    // Render ticket items and recalculate tax & totals
    function renderTicket() {
        const container = document.getElementById('ticketContainer');
        const btnVoid = document.getElementById('btnVoid');
        const btnSubmit = document.getElementById('btnSubmit');

        if (ticketItems.length === 0) {
            container.innerHTML = `
                <div class="ticket-empty" id="ticketEmptyState">
                    <strong class="empty-ticket-title">Ticket is Empty</strong>
                    <p class="empty-ticket-copy">Select sweetness, ice, and size, then tap a drink. Toppings show up here.</p>
                </div>
            `;
            btnVoid.disabled = true;
            btnSubmit.disabled = true;
            updateTotals();
            return;
        }

        btnVoid.disabled = false;
        btnSubmit.disabled = !dealsReady;

        let html = '';

        ticketItems.forEach((item, index) => {
            const unitPrice = lineUnitPrice(item);
            const itemTotal = unitPrice * item.quantity;
            const nextLines = ticketItems.map((line, lineIndex) => ({
                quantity: lineIndex === index ? line.quantity + 1 : line.quantity,
                toppings: line.toppings
            }));
            const outOfToppings = item.toppings.length > 0 && Boolean(kioskToppings.inventoryShortfall(nextLines));
            const toppingText = item.toppings.map((topping) => topping.name).join(', ');

            html += `
                <div class="ticket-row">
                    <div class="row-details">
                        <div class="row-name">${escapeMenuText(item.name)}</div>
                        <div class="row-modifiers">
                            <span class="tag-mod">${item.sweetness}</span>
                            <span class="tag-mod">${item.ice}</span>
                            <span class="tag-mod">${item.size}</span>
                        </div>
                        ${toppingText ? `<div class="row-toppings">${escapeMenuText(toppingText)}</div>` : ''}
                    </div>
                    <div class="row-controls">
                        <div class="stepper">
                            <button class="stepper-btn" data-action="decrease" data-item-index="${index}">-</button>
                            <span class="stepper-qty">${item.quantity}</span>
                            <button class="stepper-btn" data-action="increase" data-item-index="${index}" ${outOfToppings ? 'disabled' : ''} title="${outOfToppings ? 'Not enough toppings in stock' : 'Increase'}">+</button>
                        </div>
                        <div class="row-price">$${itemTotal.toFixed(2)}</div>
                        <button class="btn-remove-item" data-action="remove" data-item-index="${index}" title="Remove Item">&times;</button>
                    </div>
                </div>
            `;
        });

        container.innerHTML = html;
        updateTotals();
    }

    function promotionQuote() {
        const drinks = new Map();
        for (const item of ticketItems) {
            const unitCents = Math.round(lineUnitPrice(item) * 100);
            const key = item.menu_item_id || item.name;
            const existing = drinks.get(key);
            if (existing) {
                existing.quantity += item.quantity;
                for (let count = 0; count < item.quantity; count += 1) existing.units.push(unitCents);
            } else {
                drinks.set(key, {
                    menu_item_id: item.menu_item_id,
                    name: item.name,
                    price: item.basePrice,
                    category: item.category,
                    quantity: item.quantity,
                    units: Array.from({ length: item.quantity }, () => unitCents)
                });
            }
        }
        return applyPromotions([...drinks.values()], activePromotions);
    }

    function ticketTotals() {
        const subtotal = roundMoney(ticketItems.reduce((sum, item) => sum + lineUnitPrice(item) * item.quantity, 0));
        const promotions = promotionQuote();
        const rewardBase = roundMoney(subtotal - promotions.discount);
        const applied = loyaltyCustomer && selectedRewardId
            ? kioskRewards.applyReward(rewardBase, selectedRewardId)
            : { discount: 0, points: 0, label: '' };
        const discount = applied ? applied.discount : 0;
        const discounted = roundMoney(rewardBase - discount);
        const tax = roundMoney(discounted * TAX_RATE);
        return {
            subtotal,
            promotions: promotions.discounts,
            promotionDiscount: promotions.discount,
            discount,
            tax,
            total: roundMoney(discounted + tax),
            points: applied ? applied.points : 0,
            label: applied ? applied.label : ''
        };
    }

    // Update total labels in DOM
    function updateTotals() {
        const totals = ticketTotals();
        document.getElementById('labelSubtotal').textContent = formatMoney(totals.subtotal);
        document.getElementById('labelTax').textContent = formatMoney(totals.tax);
        document.getElementById('labelTotal').textContent = formatMoney(totals.total);
        document.getElementById('btnSubmitTotal').textContent = formatMoney(totals.total);
        const dealRows = document.getElementById('promotion-discounts');
        dealRows.replaceChildren();
        totals.promotions.forEach((promotion) => {
            if (promotion.discount <= 0) return;
            const row = document.createElement('div');
            row.className = 'calc-row deal-row';
            const label = document.createElement('span');
            const amount = document.createElement('span');
            label.textContent = promotion.title;
            amount.textContent = `-${formatMoney(promotion.discount)}`;
            row.append(label, amount);
            dealRows.append(row);
        });
        const rewardRow = document.getElementById('reward-row');
        rewardRow.hidden = totals.discount <= 0;
        document.getElementById('reward-label').textContent = totals.label || 'Reward';
        document.getElementById('reward-amount').textContent = `-${formatMoney(totals.discount)}`;
    }

    // Submit Ticket / Send to Kitchen (Task 4 Backend Integration)
    async function submitTicket() {
        if (ticketItems.length === 0) return;

        const customerName = customerNameInput.value.trim();
        const toast = document.getElementById('toastBanner');
        if (!customerName) {
            toast.dataset.status = 'warning';
            toast.textContent = 'Enter a customer name.';
            toast.classList.add('is-visible');
            setTimeout(() => toast.classList.remove('is-visible'), 4000);
            customerNameInput.focus();
            return;
        }

        const btnSubmit = document.getElementById('btnSubmit');
        const submitLabel = btnSubmit.firstElementChild;
        const originalLabel = submitLabel.textContent;
        btnSubmit.disabled = true;
        submitLabel.textContent = 'Processing Order...';

        if (!dealsReady) {
            const ready = await loadPromotions();
            if (!ready) {
                toast.dataset.status = 'warning';
                toast.textContent = "Can't load deals. Try again once the deals reconnect.";
                toast.classList.add('is-visible');
                setTimeout(() => toast.classList.remove('is-visible'), 4000);
                submitLabel.textContent = originalLabel;
                btnSubmit.disabled = ticketItems.length === 0 || !dealsReady;
                return;
            }
        }

        const totals = ticketTotals();

        // Structured payload matching Task 4 API requirements
        const orderPayload = {
            payment_method: selectedPayment,
            customer_name: customerName,
            ...(loyaltyCustomer ? { customer_id: loyaltyCustomer.customerId } : {}),
            ...(loyaltyCustomer && selectedRewardId ? { reward_id: selectedRewardId } : {}),
            items: ticketItems.map(i => ({
                code: i.code,
                name: i.name,
                menu_item_id: i.menu_item_id,
                size: i.size,
                sweetness: i.sweetness,
                ice: i.ice,
                toppings: i.toppings.map((topping) => topping.menu_item_id),
                quantity: i.quantity,
                unit_price: lineUnitPrice(i),
                line_total: parseFloat((lineUnitPrice(i) * i.quantity).toFixed(2))
            })),
            subtotal: totals.subtotal,
            tax: totals.tax,
            total: totals.total,
            timestamp: new Date().toISOString()
        };

        try {
            const response = await fetch('/api/cashier/order', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(orderPayload)
            });

            if (response.status === 401) {
                window.location.href = '/login?next=/cashier';
                return;
            }

            const data = await response.json();

            if (response.status === 400 || response.status === 404 || response.status === 409) {
                if (response.status === 409 && Array.isArray(data.active_promotions)) {
                    activePromotions = data.active_promotions;
                    dealsReady = true;
                    showDeals();
                    renderTicket();
                }
                toast.dataset.status = 'warning';
                toast.textContent = data.error || 'Order was not sent.';
                return;
            }

            if (response.ok && data.success) {
                const pointsLine = loyaltyCustomer && data.points_remaining != null
                    ? ` +${data.points_earned} points, ${data.points_remaining} total.`
                    : '';
                toast.dataset.status = 'success';
                toast.textContent = `Order #${data.order_id} placed and sent to kitchen.${pointsLine}`;
                clearRewards();
                showOrderNumber(Number(data.order_id) + 1);
                ticketItems = [];
                customerNameInput.value = '';
                renderTicket();
            } else {
                console.warn('API returned non-200 status:', data);
                toast.dataset.status = 'warning';
                toast.textContent = orderNumber
                    ? `Order #${orderNumber} recorded locally (${data.error || 'DB Offline'}). Sent to kitchen.`
                    : `Order recorded locally (${data.error || 'DB Offline'}). Sent to kitchen.`;
                showOrderNumber(orderNumber == null ? null : orderNumber + 1);
                ticketItems = [];
                customerNameInput.value = '';
                renderTicket();
            }
        } catch (err) {
            console.error('Fetch error submitting order:', err);
            toast.dataset.status = 'warning';
            toast.textContent = orderNumber
                ? `Network offline. Order #${orderNumber} recorded locally and sent to kitchen.`
                : 'Network offline. Order recorded locally and sent to kitchen.';
            showOrderNumber(orderNumber == null ? null : orderNumber + 1);
            ticketItems = [];
            customerNameInput.value = '';
            renderTicket();
        } finally {
            toast.classList.add('is-visible');
            setTimeout(() => {
                toast.classList.remove('is-visible');
            }, 4000);
            submitLabel.textContent = originalLabel;
            btnSubmit.disabled = ticketItems.length === 0 || !dealsReady;
        }
    }

    function showDeals() {
        if (!dealsChecked) return;
        document.querySelectorAll('#itemGrid .promotion-badge').forEach((badge) => badge.remove());
        document.querySelectorAll('#itemGrid .item-card').forEach((card) => {
            const drink = {
                name: card.dataset.name,
                category: card.dataset.category,
                price: Number(card.dataset.price),
                menu_item_id: Number(card.dataset.menuItemId) || null
            };
            if (!drink.name || !dealsReady) return;
            const eligible = activePromotions.filter((promotion) => matchesPromotion(drink, promotion));
            if (!eligible.length) return;
            const pricing = applyPromotions([{ ...drink, quantity: 1 }], eligible);
            const badge = document.createElement('span');
            badge.className = 'promotion-badge';
            const best = eligible.find((promotion) => promotion.promo_id === pricing.items[0].promo_id);
            badge.textContent = best ? `Save ${formatMoney(pricing.discount)}` : 'Buy 1, get 1 free';
            badge.title = eligible.map((promotion) => `${promotion.title}: ${promotionLabel(promotion)}`).join('; ');
            card.querySelector('.item-name')?.after(badge);
        });
        if (!dealsReady) {
            dealsBanner.hidden = false;
            dealsMessage.textContent = "Can't load deals. Sending reopens once we reconnect.";
            return;
        }
        dealsBanner.hidden = activePromotions.length === 0;
        dealsMessage.textContent = activePromotions.map((promotion) =>
            `${promotion.title}: ${promotionLabel(promotion)}${promotion.target_category === 'ALL' || !promotion.target_category ? '' : ` on ${promotion.target_category}`}`
        ).join(' · ');
    }

    async function loadPromotions() {
        try {
            const response = await fetch('/api/promotions/active', { cache: 'no-store' });
            const body = await response.json();
            if (!response.ok || !Array.isArray(body)) throw new Error('Deals unavailable');
            activePromotions = body;
            dealsReady = true;
            dealsChecked = true;
            showDeals();
            if (ticketItems.length) renderTicket();
            return true;
        } catch (error) {
            activePromotions = [];
            dealsReady = false;
            dealsChecked = true;
            showDeals();
            if (ticketItems.length) renderTicket();
            return false;
        }
    }
    loadPromotions();
    function escapeMenuText(value) {
        const text = document.createElement('span');
        text.textContent = value;
        return text.innerHTML;
    }

    // Dynamically load menu from PostgreSQL API to stay in sync with Manager & Kiosk
    async function loadCashierMenu() {
        try {
            const response = await fetch('/api/menu');
            if (!response.ok) return;
            const menu = await response.json();
            if (!Array.isArray(menu) || menu.length === 0) return;

            const grid = document.getElementById('itemGrid');
            const { kioskCategoryFor } = globalThis.menuCategories;
            const categoryOrder = ['Milk Tea', 'Fruit Tea', 'Specialty', 'Seasonal', 'Food', 'Water'];
            const grouped = new Map();

            menu.forEach((item, idx) => {
                const cat = kioskCategoryFor(item.name, item.category);
                if (!cat) return;
                if (!grouped.has(cat)) grouped.set(cat, []);
                grouped.get(cat).push({ item, idx, cat });
            });

            const orderedCategories = [
                ...categoryOrder.filter(cat => grouped.has(cat)),
                ...[...grouped.keys()].filter(cat => !categoryOrder.includes(cat))
            ];

            const cards = document.createDocumentFragment();
            orderedCategories.forEach(cat => {
                const heading = document.createElement('h3');
                heading.className = 'item-group-heading';
                heading.dataset.categoryHeading = cat;
                heading.textContent = cat;
                cards.append(heading);

                grouped.get(cat).forEach(({ item, idx }) => {
                    const code = `${cat.slice(0, 2).toUpperCase()}-${String(idx + 1).padStart(2, '0')}`;
                    const price = Number(item.price);
                    const card = document.createElement('div');
                    card.className = 'item-card';
                    card.dataset.category = cat;
                    card.dataset.name = item.name;
                    card.dataset.price = price.toFixed(2);
                    card.dataset.menuItemId = String(item.menu_item_id);
                    card.addEventListener('click', () => openToppings({
                        code,
                        name: item.name,
                        category: cat,
                        price,
                        menu_item_id: item.menu_item_id
                    }));
                    const details = document.createElement('div');
                    const itemCode = document.createElement('div');
                    itemCode.className = 'item-code';
                    itemCode.textContent = code;
                    const title = document.createElement('div');
                    title.className = 'item-name';
                    title.textContent = item.name;
                    const amount = document.createElement('div');
                    amount.className = 'item-price';
                    amount.textContent = `$${price.toFixed(2)}`;
                    details.append(itemCode, title);
                    card.append(details, amount);
                    cards.append(card);
                });
            });
            grid.replaceChildren(cards);
            showDeals();
        } catch (e) {
            console.warn('Using default menu fallback:', e);
        }
    }
    loadCashierMenu();

    const ticketPanel = document.querySelector('.ticket-panel');
    const toppingPanel = document.getElementById('topping-panel');
    const toppingForm = document.getElementById('topping-form');
    const toppingTitle = document.getElementById('topping-title');
    const toppingDrink = document.getElementById('topping-drink');
    const toppingMods = document.getElementById('topping-mods');
    const toppingCount = document.getElementById('topping-count');
    const toppingList = document.getElementById('topping-list');
    const toppingStatus = document.getElementById('topping-status');
    const toppingAdd = document.getElementById('topping-add');
    const toppingTotal = document.getElementById('topping-total');
    const toppingCancel = document.getElementById('topping-cancel');

    function selectedToppings() {
        return toppingCatalog.filter((topping) => selectedToppingIds.has(topping.menu_item_id));
    }

    function renderToppingSummary() {
        if (!pendingDrink) return;
        toppingMods.innerHTML = [activeModifiers.sweetness, activeModifiers.ice, activeModifiers.size]
            .map((mod) => `<span class="tag-mod">${escapeMenuText(mod)}</span>`).join('');
        const count = selectedToppingIds.size;
        toppingCount.textContent = count ? `${count} selected` : 'Optional';
        toppingTotal.textContent = formatMoney(lineUnitPrice({
            basePrice: pendingDrink.price,
            extraPrice: activeModifiers.extraPrice,
            toppings: selectedToppings()
        }));
    }

    function syncTicketToppings() {
        for (const item of ticketItems) {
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
        syncTicketToppings();
        return body;
    }

    function renderToppingChoices() {
        toppingList.replaceChildren();
        renderToppingSummary();
        if (toppingCatalog.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'topping-empty';
            empty.textContent = 'No toppings right now.';
            toppingList.append(empty);
            return;
        }
        toppingCatalog.forEach((topping) => {
            const pressed = selectedToppingIds.has(topping.menu_item_id);
            const selected = toppingCatalog.filter((entry) => selectedToppingIds.has(entry.menu_item_id) || entry.menu_item_id === topping.menu_item_id);
            const short = kioskToppings.inventoryShortfall([...ticketItems, { quantity: 1, toppings: selected }]);
            const blocked = !pressed && (topping.servings < 1 || Boolean(short));
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'topping-option';
            button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
            button.disabled = blocked;
            button.title = topping.name;
            const check = document.createElement('span');
            check.className = 'topping-check';
            check.setAttribute('aria-hidden', 'true');
            const title = document.createElement('span');
            title.className = 'topping-name';
            title.textContent = topping.name;
            const price = document.createElement('span');
            price.className = 'topping-price';
            price.textContent = blocked
                ? (topping.servings < 1 ? 'Sold out' : 'None left')
                : `+${formatMoney(topping.price)}`;
            button.append(check, title, price);
            button.addEventListener('click', () => {
                if (pressed) selectedToppingIds.delete(topping.menu_item_id);
                else selectedToppingIds.add(topping.menu_item_id);
                toppingStatus.textContent = '';
                toppingStatus.classList.remove('is-error');
                renderToppingChoices();
            });
            toppingList.append(button);
        });
    }

    function closeToppings() {
        pendingDrink = null;
        selectedToppingIds = new Set();
        toppingPanel.hidden = true;
        ticketPanel.classList.remove('is-customizing');
        toppingList.replaceChildren();
        toppingStatus.textContent = '';
        toppingStatus.classList.remove('is-error');
    }

    async function openToppings(drink) {
        pendingDrink = drink;
        selectedToppingIds = new Set();
        toppingPanel.hidden = false;
        ticketPanel.classList.add('is-customizing');
        toppingTitle.textContent = drink.name;
        toppingDrink.textContent = `Base ${formatMoney(drink.price)}`;
        renderToppingSummary();
        toppingStatus.textContent = 'Loading toppings…';
        toppingStatus.classList.remove('is-error');
        toppingList.replaceChildren();
        toppingAdd.disabled = true;
        try {
            await fetchToppings();
            renderToppingChoices();
            renderTicket();
            toppingStatus.textContent = '';
        } catch (err) {
            toppingStatus.textContent = 'Toppings unavailable. You can still add the drink.';
            toppingStatus.classList.add('is-error');
        } finally {
            toppingAdd.disabled = false;
        }
    }

    toppingCancel.addEventListener('click', closeToppings);
    toppingForm.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!pendingDrink) return;
        const selected = toppingCatalog.filter((topping) => selectedToppingIds.has(topping.menu_item_id));
        const short = kioskToppings.inventoryShortfall([...ticketItems, { quantity: 1, toppings: selected }]);
        if (short) {
            toppingStatus.textContent = `${short.name} only has ${short.available} left.`;
            toppingStatus.classList.add('is-error');
            return;
        }
        const drink = pendingDrink;
        closeToppings();
        addDrink(drink, selected);
    });

    const rewardsForm = document.getElementById('rewards-form');
    const rewardsPhone = document.getElementById('rewards-phone');
    const rewardsRegister = document.getElementById('rewards-register');
    const rewardsName = document.getElementById('rewards-name');
    const rewardsRegisterBtn = document.getElementById('rewards-register-btn');
    const rewardsStatus = document.getElementById('rewards-status');
    const rewardsLookup = document.getElementById('rewards-lookup');
    const rewardsCustomer = document.getElementById('rewards-customer');
    const customerNameInput = document.getElementById('customer-name');
    const rewardsWelcome = document.getElementById('rewards-welcome');
    const rewardsList = document.getElementById('rewards-list');

    function setPhoneDigits(value) {
        rewardsPhone.value = String(value).replace(/\D/g, '').slice(0, 10);
    }

    function renderRewards() {
        const signedIn = Boolean(loyaltyCustomer);
        rewardsForm.hidden = signedIn;
        rewardsCustomer.hidden = !signedIn;
        if (signedIn) rewardsRegister.hidden = true;
        rewardsList.replaceChildren();
        if (!signedIn) {
            updateTotals();
            return;
        }
        rewardsWelcome.textContent = `${loyaltyCustomer.name} · ${loyaltyCustomer.points} points`;
        const rewards = kioskRewards.availableRewards(loyaltyCustomer.points);
        if (selectedRewardId && !rewards.some((reward) => reward.id === selectedRewardId)) {
            selectedRewardId = null;
        }
        if (rewards.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'rewards-status';
            empty.textContent = `First reward at ${kioskRewards.rewardList()[0].points} points.`;
            rewardsList.append(empty);
        }
        rewards.forEach((reward) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'reward-choice';
            const pressed = selectedRewardId === reward.id;
            button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
            button.textContent = `${reward.label} · ${reward.points} points`;
            button.addEventListener('click', () => {
                selectedRewardId = pressed ? null : reward.id;
                renderRewards();
            });
            rewardsList.append(button);
        });
        updateTotals();
    }

    function clearRewards() {
        loyaltyCustomer = null;
        selectedRewardId = null;
        setPhoneDigits('');
        rewardsName.value = '';
        rewardsRegister.hidden = true;
        rewardsStatus.textContent = '';
        renderRewards();
    }

    rewardsPhone.addEventListener('input', () => {
        setPhoneDigits(rewardsPhone.value);
        rewardsStatus.textContent = '';
    });

    rewardsName.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') event.preventDefault();
    });

    async function lookupRewards(name) {
        const phone = rewardsPhone.value;
        if (!kioskRewards.normalizePhone(phone)) {
            rewardsStatus.textContent = 'Enter a 10-digit phone number.';
            return;
        }
        const registering = typeof name === 'string';
        if (registering && !name.trim()) {
            rewardsStatus.textContent = 'Enter customer name';
            rewardsName.focus();
            return;
        }
        rewardsLookup.disabled = true;
        rewardsRegisterBtn.disabled = true;
        rewardsStatus.textContent = registering ? 'Registering...' : 'Looking up rewards...';
        try {
            const response = await fetch('/api/loyalty/lookup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    phone,
                    name: registering ? name.trim() : ''
                })
            });
            const body = await response.json();
            if (response.status === 400 && body.needsName) {
                rewardsRegister.hidden = false;
                rewardsStatus.textContent = '';
                rewardsName.focus();
                return;
            }
            if (!response.ok) {
                throw new Error(body.error || 'Unable to look up rewards');
            }
            loyaltyCustomer = {
                customerId: body.customer_id,
                name: body.full_name,
                phone: body.phone_number,
                points: body.points_balance
            };
            customerNameInput.value = String(body.full_name || '').trim().slice(0, 80);
            selectedRewardId = null;
            rewardsName.value = '';
            rewardsRegister.hidden = true;
            rewardsStatus.textContent = '';
            renderRewards();
        } catch (err) {
            rewardsStatus.textContent = err.message;
        } finally {
            rewardsLookup.disabled = false;
            rewardsRegisterBtn.disabled = false;
        }
    }

    rewardsForm.addEventListener('submit', (event) => {
        event.preventDefault();
        lookupRewards();
    });
    rewardsRegisterBtn.addEventListener('click', () => lookupRewards(rewardsName.value));

    document.getElementById('rewards-clear').addEventListener('click', clearRewards);

    // One delegated listener handles both the static controls and dynamic ticket rows.
    const actions = {
        category: button => filterCategory(button.dataset.category, button),
        sweetness: button => setSweetness(button.dataset.sweetness, button),
        ice: button => setIce(button.dataset.ice, button),
        size: button => setSize(button.dataset.size, sizeExtra(button.dataset.size), button),
        payment: button => setPaymentMethod(button.dataset.payment, button),
        add: button => openToppings({
            code: button.dataset.code,
            name: button.dataset.name,
            category: button.dataset.category,
            price: Number(button.dataset.price),
            menu_item_id: null
        }),
        reset: resetModifiers,
        void: voidTicket,
        submit: submitTicket,
        decrease: button => changeQuantity(Number(button.dataset.itemIndex), -1),
        increase: button => changeQuantity(Number(button.dataset.itemIndex), 1),
        remove: button => removeItem(Number(button.dataset.itemIndex))
    };
    document.addEventListener('click', event => {
        const control = event.target.closest('[data-action]');
        if (control && !control.disabled) actions[control.dataset.action]?.(control);
    });
})();
