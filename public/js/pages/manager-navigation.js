(() => {
    const languageSelect = document.getElementById('manager-language');
    let savedLanguage = 'en';
    try {
        savedLanguage = localStorage.getItem('qb_manager_language') || 'en';
    } catch (error) {}
    if (!['en', 'es', 'hi'].includes(savedLanguage)) savedLanguage = 'en';
    languageSelect.value = savedLanguage;
    document.cookie = `googtrans=/en/${savedLanguage}; path=/`;

    function applyLanguage(targetLang) {
        document.documentElement.lang = targetLang;
        try {
            localStorage.setItem('qb_manager_language', targetLang);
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

    const panels = [...document.querySelectorAll('[data-manager-panel]')];
    const links = [...document.querySelectorAll('[data-manager-link]')];

    function showWorkspace(moveFocus = false) {
        const selected = panels.find(panel => `#${panel.id}` === location.hash) || panels[0];
        if (!selected) return;
        panels.forEach(panel => { panel.hidden = panel !== selected; });
        links.forEach(link => {
            if (link.getAttribute('href') === `#${selected.id}`) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        });
        if (moveFocus) {
            selected.querySelector('h2').focus({ preventScroll: true });
            window.scrollTo({ top: 0, behavior: 'instant' });
        }
    }

    window.addEventListener('hashchange', () => showWorkspace(true));
    showWorkspace();
})();
