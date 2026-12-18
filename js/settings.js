// =========================================================================
// Local-Cast Module: User Preferences & Settings Manager (js/settings.js)
// =========================================================================
(function (global) {
    'use strict';

    const STORAGE_KEY = 'localcast_settings_v4';
    const listeners = new Set();

    const DEFAULTS = {
        uiMode: 'simple',            // 'simple' | 'advanced'
        theme: 'cyberpunk',          // 'cyberpunk' | 'light' | 'synthwave' | 'matrix' | 'nightcity' | 'bloodmoon'
        bootMode: 'auto',            // 'auto' | 'always' | 'skip'
        soundEnabled: true,
        directOnly: false,           // If true, disables TURN relays strictly
        turnServers: [],             // Array of { urls, username, credential }
        maxSeederCacheMB: 150,       // Configurable RAM seeder cache limit (50 - 500 MB)
        roomExpiryMinutes: 0,        // 0 = never expire automatically
        streamLargeDownloads: true,  // Use streaming disk/OPFS save when supported for large files
        deviceName: ''               // Custom device name synced to peers
    };

    function loadSettings() {
        let saved = {};
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) saved = JSON.parse(raw) || {};
        } catch (e) {}

        // Hydrate legacy keys for seamless upgrades
        const merged = { ...DEFAULTS, ...saved };
        try {
            if (saved.soundEnabled === undefined && localStorage.getItem('localcast_sound_muted') === 'true') {
                merged.soundEnabled = false;
            }
            if (!saved.theme && localStorage.getItem('localcast_theme')) {
                merged.theme = localStorage.getItem('localcast_theme');
            }
            if (!saved.deviceName && localStorage.getItem('localcast_alias')) {
                merged.deviceName = localStorage.getItem('localcast_alias');
            }
        } catch (e) {}

        if (!['simple', 'advanced'].includes(merged.uiMode)) merged.uiMode = 'simple';
        if (!['auto', 'always', 'skip'].includes(merged.bootMode)) merged.bootMode = 'auto';
        merged.maxSeederCacheMB = Math.min(1024, Math.max(10, Number(merged.maxSeederCacheMB) || 150));
        merged.roomExpiryMinutes = Math.max(0, Number(merged.roomExpiryMinutes) || 0);
        merged.directOnly = !!merged.directOnly;
        merged.soundEnabled = merged.soundEnabled !== false;
        merged.streamLargeDownloads = merged.streamLargeDownloads !== false;
        if (!Array.isArray(merged.turnServers)) merged.turnServers = [];
        return merged;
    }

    let current = loadSettings();

    function persist() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
            localStorage.setItem('localcast_sound_muted', current.soundEnabled ? 'false' : 'true');
            if (current.deviceName) {
                localStorage.setItem('localcast_alias', current.deviceName);
            } else {
                localStorage.removeItem('localcast_alias');
            }
            if (current.theme) {
                localStorage.setItem('localcast_theme', current.theme);
            }
        } catch (e) {}
    }

    function get(key) {
        return key ? current[key] : { ...current };
    }

    function set(patch) {
        if (!patch || typeof patch !== 'object') return get();
        const prev = { ...current };
        current = { ...current, ...patch };
        current.maxSeederCacheMB = Math.min(1024, Math.max(10, Number(current.maxSeederCacheMB) || 150));
        current.roomExpiryMinutes = Math.max(0, Number(current.roomExpiryMinutes) || 0);
        if (!Array.isArray(current.turnServers)) current.turnServers = [];
        persist();
        applyVisualModes();
        listeners.forEach((fn) => {
            try { fn(current, prev); } catch (e) {}
        });
        return get();
    }

    function onChange(fn) {
        if (typeof fn === 'function') listeners.add(fn);
        return () => listeners.delete(fn);
    }

    function applyVisualModes() {
        try {
            const mode = current.uiMode === 'advanced' ? 'advanced' : 'simple';
            document.body.dataset.uiMode = mode;
            document.body.classList.toggle('ui-mode-simple', mode === 'simple');
            document.body.classList.toggle('ui-mode-advanced', mode === 'advanced');
            document.body.classList.toggle('theme-light', current.theme === 'light');

            const btnSimple = document.getElementById('btn-mode-simple');
            const btnAdvanced = document.getElementById('btn-mode-advanced');
            if (btnSimple) {
                btnSimple.classList.toggle('active', mode === 'simple');
                btnSimple.setAttribute('aria-pressed', String(mode === 'simple'));
            }
            if (btnAdvanced) {
                btnAdvanced.classList.toggle('active', mode === 'advanced');
                btnAdvanced.setAttribute('aria-pressed', String(mode === 'advanced'));
            }
            const btnHeroAdvanced = document.getElementById('btn-hero-advanced-tools');
            if (btnHeroAdvanced) {
                btnHeroAdvanced.textContent = mode === 'advanced' ? 'Switch to Simple Mode' : 'Advanced Tools';
            }
        } catch (e) {}
    }

    function getMaxSeederBytes() {
        return (Number(current.maxSeederCacheMB) || 150) * 1024 * 1024;
    }

    function shouldShowBootSequence() {
        const params = new URLSearchParams(window.location.search);
        // Disable startup animation when opening a direct room/magic invite
        if (params.get('room') || (params.get('peer') && params.get('file'))) {
            return false;
        }
        // Respect reduced-motion accessibility preference
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            return false;
        }
        if (current.bootMode === 'skip') return false;
        if (current.bootMode === 'always') return true;
        // 'auto': show short skippable boot on first visit, skip for returning visitors
        try {
            if (localStorage.getItem('localcast_visited_before') === '1') {
                return false;
            }
        } catch (e) {}
        return true;
    }

    function markVisited() {
        try {
            localStorage.setItem('localcast_visited_before', '1');
        } catch (e) {}
    }

    const settingsApi = {
        DEFAULTS,
        get,
        set,
        onChange,
        applyVisualModes,
        getMaxSeederBytes,
        shouldShowBootSequence,
        markVisited,
        reload() {
            current = loadSettings();
            applyVisualModes();
            return get();
        }
    };

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.settings = settingsApi;
    global.LocalCastSettings = settingsApi;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyVisualModes);
    } else {
        applyVisualModes();
    }
})(window);
