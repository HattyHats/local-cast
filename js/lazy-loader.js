// =========================================================================
// Local-Cast Module: On-Demand Pinned Dependency Loader (js/lazy-loader.js)
// =========================================================================
(function (global) {
    'use strict';

    const inFlight = new Map();
    const loadedLibs = new Set();

    function loadScriptTag(url, timeoutMs = 15000) {
        return new Promise((resolve, reject) => {
            const existing = document.querySelector(`script[data-lc-lazy-url="${url}"]`);
            if (existing && existing.dataset.lcLoaded === '1') {
                resolve();
                return;
            }
            const script = document.createElement('script');
            script.src = url;
            script.async = true;
            script.crossOrigin = 'anonymous';
            script.dataset.lcLazyUrl = url;

            let settled = false;
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                script.remove();
                reject(new Error(`Timed out loading ${url}`));
            }, timeoutMs);

            script.onload = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                script.dataset.lcLoaded = '1';
                resolve();
            };
            script.onerror = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                script.remove();
                reject(new Error(`Failed to load ${url}`));
            };
            document.head.appendChild(script);
        });
    }

    async function load(key, options = {}) {
        const libs = (global.LC_CONFIG && global.LC_CONFIG.LAZY_LIBS) || {};
        const entry = libs[key];
        if (!entry) {
            throw new Error(`Unknown optional library: ${key}`);
        }
        if (typeof entry.check === 'function' && entry.check()) {
            loadedLibs.add(key);
            return true;
        }
        if (inFlight.has(key)) {
            return inFlight.get(key);
        }

        const promise = (async () => {
            try {
                await loadScriptTag(entry.url, options.timeoutMs || 15000);
                if (typeof entry.check === 'function' && !entry.check()) {
                    throw new Error(`${entry.name} loaded but did not initialize cleanly.`);
                }
                loadedLibs.add(key);
                return true;
            } catch (err) {
                if (!options.silent && typeof global.showToast === 'function') {
                    global.showToast(`${entry.name} could not load (offline or blocked). Core file sharing still works.`, 'warning');
                }
                throw err;
            } finally {
                inFlight.delete(key);
            }
        })();

        inFlight.set(key, promise);
        return promise;
    }

    function isLoaded(key) {
        const libs = (global.LC_CONFIG && global.LC_CONFIG.LAZY_LIBS) || {};
        const entry = libs[key];
        if (!entry) return false;
        return loadedLibs.has(key) || (typeof entry.check === 'function' && entry.check());
    }

    function getStatusReport() {
        const libs = (global.LC_CONFIG && global.LC_CONFIG.LAZY_LIBS) || {};
        const out = {};
        Object.keys(libs).forEach((k) => {
            out[k] = {
                name: libs[k].name,
                url: libs[k].url,
                loaded: isLoaded(k)
            };
        });
        return out;
    }

    const loaderApi = { load, isLoaded, getStatusReport };
    global.LocalCast = global.LocalCast || {};
    global.LocalCast.lazyLoader = loaderApi;
    global.LocalCastLazyLoader = loaderApi;
})(window);
