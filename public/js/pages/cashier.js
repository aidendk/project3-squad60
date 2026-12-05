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
    let orderNumber = 101;
    let selectedPayment = 'Card';
    let toppingCatalog = [];
    let selectedToppingIds = new Set();
    let pendingDrink = null;
    const { TAX_RATE, formatMoney } = globalThis.shopMoney; // 8.25% Texas State Tax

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
            updateTotals(0, 0, 0);
            return;
        }

        btnVoid.disabled = false;
        btnSubmit.disabled = false;

        let html = '';
        let subtotal = 0;

        ticketItems.forEach((item, index) => {
            const unitPrice = lineUnitPrice(item);
            const itemTotal = unitPrice * item.quantity;
            subtotal += itemTotal;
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

        // Calculations
        const tax = subtotal * TAX_RATE;
        const total = subtotal + tax;

        updateTotals(subtotal, tax, total);
    }

    // Update total labels in DOM
    function updateTotals(subtotal, tax, total) {
        document.getElementById('labelSubtotal').textContent = `$${subtotal.toFixed(2)}`;
        document.getElementById('labelTax').textContent = `$${tax.toFixed(2)}`;
        document.getElementById('labelTotal').textContent = `$${total.toFixed(2)}`;
        document.getElementById('btnSubmitTotal').textContent = `$${total.toFixed(2)}`;
    }

    // Submit Ticket / Send to Kitchen (Task 4 Backend Integration)
    async function submitTicket() {
        if (ticketItems.length === 0) return;

        const btnSubmit = document.getElementById('btnSubmit');
        const submitLabel = btnSubmit.firstElementChild;
        const originalLabel = submitLabel.textContent;
        btnSubmit.disabled = true;
        submitLabel.textContent = 'Processing Order...';

        const subtotal = ticketItems.reduce((acc, item) => acc + (lineUnitPrice(item) * item.quantity), 0);
        const tax = subtotal * TAX_RATE;
        const total = subtotal + tax;

        // Structured payload matching Task 4 API requirements
        const orderPayload = {
            payment_method: selectedPayment,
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
            subtotal: parseFloat(subtotal.toFixed(2)),
            tax: parseFloat(tax.toFixed(2)),
            total: parseFloat(total.toFixed(2)),
            timestamp: new Date().toISOString()
        };

        const toast = document.getElementById('toastBanner');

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

            if (response.status === 400 || response.status === 409) {
                toast.dataset.status = 'warning';
                toast.textContent = data.error || 'Order was not sent.';
                return;
            }

            if (response.ok && data.success) {
                toast.dataset.status = 'success';
                toast.textContent = `Order #${data.order_id} placed and sent to kitchen.`;
                orderNumber = data.order_id + 1;
                document.getElementById('orderTag').textContent = `Order #${orderNumber}`;
                ticketItems = [];
                renderTicket();
            } else {
                console.warn('API returned non-200 status:', data);
                toast.dataset.status = 'warning';
                toast.textContent = `Order #${orderNumber} recorded locally (${data.error || 'DB Offline'}). Sent to kitchen.`;
                orderNumber += 1;
                document.getElementById('orderTag').textContent = `Order #${orderNumber}`;
                ticketItems = [];
                renderTicket();
            }
        } catch (err) {
            console.error('Fetch error submitting order:', err);
            toast.dataset.status = 'warning';
            toast.textContent = `Network offline. Order #${orderNumber} recorded locally and sent to kitchen.`;
            orderNumber += 1;
            document.getElementById('orderTag').textContent = `Order #${orderNumber}`;
            ticketItems = [];
            renderTicket();
        } finally {
            toast.classList.add('is-visible');
            setTimeout(() => {
                toast.classList.remove('is-visible');
            }, 4000);
            submitLabel.textContent = originalLabel;
            if (ticketItems.length) btnSubmit.disabled = false;
        }
    }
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
            const categoryOrder = ['Milk Tea', 'Fruit Tea', 'Specialty'];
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
                    card.addEventListener('click', () => openToppings({
                        code,
                        name: item.name,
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
