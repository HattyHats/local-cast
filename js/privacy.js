// =========================================================================
// Local-Cast Module: Privacy Center & Local Storage Manager (js/privacy.js)
// =========================================================================
(function (global) {
    'use strict';

    async function refreshStorageDashboard() {
        const modal = document.getElementById('privacy-center-modal');
        if (!modal || !global.LocalCastStorage) return;

        const fmt = global.LocalCastStorage.formatBytes;
        const report = await global.LocalCastStorage.getStorageUsageBreakdown();

        const setText = (id, text) => {
            const el = document.getElementById(id);
            if (el) el.textContent = text;
        };

        const pct = report.quotaBytes > 0
            ? Math.min(100, (report.usageBytes / report.quotaBytes) * 100)
            : 0;
        const barFill = document.getElementById('storage-quota-bar-fill');
        if (barFill) barFill.style.width = `${pct.toFixed(1)}%`;

        setText('storage-quota-summary', report.quotaBytes > 0
            ? `${fmt(report.usageBytes)} used of ${fmt(report.quotaBytes)} (${fmt(report.availableBytes)} available)`
            : 'Browser storage quota telemetry unavailable');

        setText('storage-vfs-usage', `${fmt(report.vfsBytes)} (${report.vfsFileCount} file${report.vfsFileCount === 1 ? '' : 's'})`);
        setText('storage-swarm-usage', `${fmt(report.swarmCacheBytes)} (${report.swarmCacheChunks} cached chunk${report.swarmCacheChunks === 1 ? '' : 's'})`);
        setText('storage-seeder-usage', `${fmt(report.ramSeederBytes)} (${report.ramSeederFiles} file${report.ramSeederFiles === 1 ? '' : 's'})`);
        setText('storage-localstorage-usage', `${fmt(report.localStorageBytes)} (${report.localStorageKeys} keys)`);
        setText('storage-sw-caches', report.swCacheNames.length > 0 ? report.swCacheNames.join(', ') : 'None');

        // Lazy-loaded library status
        const libsEl = document.getElementById('privacy-lazy-libs-status');
        if (libsEl && global.LocalCastLazyLoader) {
            const status = global.LocalCastLazyLoader.getStatusReport();
            libsEl.innerHTML = Object.values(status).map((lib) => {
                const badge = lib.loaded
                    ? '<span class="pc-pill pc-pill-loaded">Loaded on demand</span>'
                    : '<span class="pc-pill pc-pill-idle">Not loaded (deferred)</span>';
                return `<div class="pc-lib-row"><span>${escapeHtmlSafe(lib.name)}</span>${badge}</div>`;
            }).join('');
        }
    }

    function escapeHtmlSafe(str) {
        if (typeof global.escapeHtml === 'function') return global.escapeHtml(str);
        return String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function switchTab(tabName) {
        document.querySelectorAll('.pc-tab-btn').forEach((btn) => {
            const active = btn.dataset.pcTab === tabName;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('.pc-tab-panel').forEach((panel) => {
            panel.classList.toggle('hidden', panel.dataset.pcPanel !== tabName);
        });
        if (tabName === 'storage') {
            refreshStorageDashboard();
        }
    }

    function openPrivacyCenter(initialTab = 'overview') {
        const modal = document.getElementById('privacy-center-modal');
        if (!modal) return;
        modal.classList.remove('hidden');
        switchTab(initialTab);
        refreshStorageDashboard();
    }

    function closePrivacyCenter() {
        const modal = document.getElementById('privacy-center-modal');
        if (modal) modal.classList.add('hidden');
    }

    function bindEvents() {
        const openBtns = [
            document.getElementById('btn-privacy-center'),
            document.getElementById('btn-hero-privacy-link'),
            document.getElementById('btn-open-storage-manager')
        ].filter(Boolean);
        openBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                openPrivacyCenter(btn.id === 'btn-open-storage-manager' ? 'storage' : 'overview');
            });
        });

        const closeBtn = document.getElementById('btn-close-privacy-center');
        if (closeBtn) closeBtn.addEventListener('click', closePrivacyCenter);

        const modal = document.getElementById('privacy-center-modal');
        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) closePrivacyCenter();
            });
        }

        document.querySelectorAll('.pc-tab-btn').forEach((btn) => {
            btn.addEventListener('click', () => switchTab(btn.dataset.pcTab));
        });

        const btnClearSwarm = document.getElementById('btn-pc-clear-swarm');
        if (btnClearSwarm) {
            btnClearSwarm.addEventListener('click', async () => {
                const count = await global.LocalCastStorage.clearSwarmTransferCache();
                if (typeof global.showToast === 'function') global.showToast(`Cleared ${count} cached transfer entries.`);
                refreshStorageDashboard();
            });
        }

        const btnClearSeeder = document.getElementById('btn-pc-clear-seeder');
        if (btnClearSeeder) {
            btnClearSeeder.addEventListener('click', () => {
                const count = global.LocalCastStorage.clearRamSeederCache();
                if (typeof global.showToast === 'function') global.showToast(`Freed ${count} file(s) from RAM seeder cache.`);
                refreshStorageDashboard();
            });
        }

        const btnClearHistory = document.getElementById('btn-pc-clear-history');
        if (btnClearHistory) {
            btnClearHistory.addEventListener('click', () => {
                if (global.LocalCastTransfers) global.LocalCastTransfers.clearTransferHistory();
                if (typeof global.showToast === 'function') global.showToast('Transfer history cleared.');
                refreshStorageDashboard();
            });
        }

        const btnClearSw = document.getElementById('btn-pc-clear-sw');
        if (btnClearSw) {
            btnClearSw.addEventListener('click', async () => {
                const count = await global.LocalCastStorage.clearLocalCastSwCaches();
                if (typeof global.showToast === 'function') global.showToast(`Cleared ${count} Local-Cast offline cache(s).`);
                refreshStorageDashboard();
            });
        }

        const btnRefresh = document.getElementById('btn-pc-refresh-storage');
        if (btnRefresh) {
            btnRefresh.addEventListener('click', refreshStorageDashboard);
        }
    }

    const privacyApi = {
        openPrivacyCenter,
        closePrivacyCenter,
        refreshStorageDashboard,
        switchTab
    };

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.privacy = privacyApi;
    global.LocalCastPrivacy = privacyApi;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindEvents);
    } else {
        bindEvents();
    }
})(window);
