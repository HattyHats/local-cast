// =========================================================================
// Local-Cast Module: Keyboard Shortcuts Help (js/shortcuts.js)
// Opens the shortcut reference panel with the "?" key or the header button,
// and focuses the active explorer's folder filter with "/".
// Loaded after app.js; uses the shared modal a11y helpers from app.js.
// =========================================================================
(function initKeyboardShortcutsHelp() {
    const modal = document.getElementById('shortcuts-modal');
    if (!modal) return;

    function isEditableTarget(target) {
        if (!target || !target.tagName) return false;
        const tag = target.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true;
    }

    function isVisibleModal(el) {
        if (!el || el.classList.contains('hidden')) return false;
        if (typeof isModalOpen === 'function') return isModalOpen(el);
        return el.getClientRects().length > 0;
    }

    function anyModalOpen(exceptEl) {
        return Array.from(document.querySelectorAll('.modal')).some(el => el !== exceptEl && isVisibleModal(el));
    }

    function isBootActive() {
        const bootEl = document.getElementById('boot-sequence');
        if (!bootEl || bootEl.classList.contains('inactive') || bootEl.classList.contains('hidden')) return false;
        return bootEl.getClientRects().length > 0;
    }

    function openShortcutsModal() {
        modal.classList.remove('hidden');
    }

    function closeShortcutsModal() {
        modal.classList.add('hidden');
    }

    function toggleShortcutsModal() {
        if (modal.classList.contains('hidden')) openShortcutsModal();
        else closeShortcutsModal();
    }

    const headerBtn = document.getElementById('btn-shortcuts');
    if (headerBtn) {
        headerBtn.addEventListener('click', () => openShortcutsModal());
    }

    ['btn-close-shortcuts', 'btn-close-shortcuts-footer'].forEach(id => {
        const btn = document.getElementById(id);
        if (btn) btn.addEventListener('click', () => closeShortcutsModal());
    });

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeShortcutsModal();
    });

    document.addEventListener('keydown', (e) => {
        if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
        if (isEditableTarget(e.target)) return;
        if (isBootActive()) return;

        if (e.key === '?') {
            if (!modal.classList.contains('hidden')) {
                e.preventDefault();
                closeShortcutsModal();
                return;
            }
            if (anyModalOpen(modal)) return;
            e.preventDefault();
            openShortcutsModal();
            return;
        }

        if (e.key === '/') {
            if (anyModalOpen(null)) return;
            const hostView = document.getElementById('host-view');
            const clientView = document.getElementById('client-view');
            let input = null;
            if (hostView && !hostView.classList.contains('hidden')) input = document.getElementById('host-filter');
            else if (clientView && !clientView.classList.contains('hidden')) input = document.getElementById('client-filter');
            if (!input) return;
            e.preventDefault();
            input.focus();
            try { input.select(); } catch (err) {}
        }
    });
})();
