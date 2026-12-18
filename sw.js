const CACHE_PREFIX = 'localcast-';
const CACHE_NAME = 'localcast-v226';

// Core local shell + startup-only dependencies. Heavy optional libraries
// (QRCode, Html5Qrcode, Chess, JSZip, JSNES, Three.js) load on demand via
// js/lazy-loader.js and are cached dynamically on first use.
const ASSETS = [
    './',
    './index.html',
    './style.css',
    './js/config.js',
    './js/lazy-loader.js',
    './js/encryption.js',
    './js/settings.js',
    './js/archive.js',
    './js/storage.js',
    './js/network.js',
    './js/transfers.js',
    './js/swarm.js',
    './js/vault.js',
    './js/ads.js',
    './js/privacy.js',
    './js/ui.js',
    './js/voice-masking.js',
    './js/markdown.js',
    './js/whiteboard.js',
    './js/screen-intercom.js',
    './js/privacy-inspector.js',
    './js/themes.js',
    './js/background-animation.js',
    './js/cli.js',
    './js/jukebox.js',
    './js/arcade.js',
    './js/code-runner.js',
    './js/watch-party.js',
    './js/cyberboard.js',
    './js/explorer.js',
    './app.js',
    './js/shortcuts.js',
    './plugins.js',
    './manifest.json',
    './hat-logo.png',
    './hatty-news-banner-970x250.gif',
    './icon-192.png',
    './icon-512.png',
    './icon-maskable-512.png',
    './apple-touch-icon.png',
    'https://cdnjs.cloudflare.com/ajax/libs/localforage/1.10.0/localforage.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.2/peerjs.min.js'
];

self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            const localAssets = ASSETS.filter((a) => a.startsWith('.'));
            const cdnAssets = ASSETS.filter((a) => !a.startsWith('.'));
            // Bypass the HTTP cache so an install never snapshots a stale shell.
            const localRequests = localAssets.map((url) => new Request(url, { cache: 'no-store' }));
            // An incomplete shell must never replace a working offline installation.
            await cache.addAll(localRequests);
            await Promise.allSettled(cdnAssets.map((url) => cache.add(url)));
        }).then(() => {
            // Only skipWaiting immediately if there is no active controller yet (first install).
            // For upgrades on an active session, wait for SKIP_WAITING so active transfers are never interrupted!
            if (!self.registration.active) {
                return self.skipWaiting();
            }
        })
    );
});

self.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

self.addEventListener('fetch', (e) => {
    const url = e.request.url;
    let parsedUrl = null;
    try { parsedUrl = new URL(url); } catch (err) {}
    const isSameOrigin = !!(parsedUrl && parsedUrl.origin === self.location.origin);

    // Intercept same-origin Web Share Target POST request only
    if (e.request.method === 'POST' && isSameOrigin && parsedUrl.pathname.endsWith('/index.html')) {
        e.respondWith((async () => {
            let shareFailed = false;
            try {
                const formData = await e.request.formData();
                const files = formData.getAll('shared_files');
                if (files && files.length > 0) {
                    const db = await new Promise((resolve, reject) => {
                        const req = indexedDB.open('LocalCastShareDB', 1);
                        req.onupgradeneeded = () => {
                            if (!req.result.objectStoreNames.contains('shares')) {
                                req.result.createObjectStore('shares');
                            }
                        };
                        req.onsuccess = () => resolve(req.result);
                        req.onerror = () => reject(req.error);
                    });
                    const tx = db.transaction('shares', 'readwrite');
                    const store = tx.objectStore('shares');
                    const get = store.get('pending_batches');
                    get.onsuccess = () => {
                        const batches = Array.isArray(get.result) ? get.result : [];
                        store.put([...batches, { id: crypto.randomUUID(), files }], 'pending_batches');
                    };
                    await new Promise((resolve, reject) => {
                        tx.oncomplete = () => { db.close(); resolve(); };
                        tx.onerror = () => { db.close(); reject(tx.error); };
                        tx.onabort = () => { db.close(); reject(tx.error); };
                    });
                }
            } catch (err) {
                shareFailed = true;
                console.error('SW Share Target Error:', err);
            }
            return Response.redirect(shareFailed ? './index.html?share_error=1' : './index.html', 303);
        })());
        return;
    }

    if (e.request.method !== 'GET') return;

    // CRITICAL: NEVER intercept PeerJS signaling, WebSockets, or live broker endpoints
    if (url.includes('0.peerjs.com') || (url.includes('/peerjs/') && !url.endsWith('.js')) || url.startsWith('ws:') || url.startsWith('wss:')) {
        return;
    }

    // Only intercept same-origin static requests or explicit CDN hostnames.
    const ALLOWED_CDN_HOSTS = ['cdnjs.cloudflare.com', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
    const isCdn = !!(parsedUrl && ALLOWED_CDN_HOSTS.includes(parsedUrl.hostname));

    if (!isSameOrigin && !isCdn) {
        return;
    }

    if (isCdn) {
        e.respondWith(
            caches.match(e.request).then((cached) => {
                if (cached) return cached;
                return fetch(e.request).then((response) => {
                    if (!response || response.status !== 200 || (response.type !== 'basic' && response.type !== 'cors')) {
                        return response;
                    }
                    const resClone = response.clone();
                    caches.open(CACHE_NAME).then((cache) => {
                        cache.put(e.request, resClone);
                    });
                    return response;
                }).catch(() => new Response('', { status: 503, statusText: 'Offline' }));
            })
        );
        return;
    }

    // Navigations bypass the HTTP cache so a new build is picked up on next load.
    let networkRequest = e.request;
    if (e.request.mode === 'navigate') {
        try {
            networkRequest = new Request(e.request.url, { cache: 'no-store', credentials: 'same-origin', redirect: 'follow' });
        } catch (err) {}
    }

    e.respondWith(
        fetch(networkRequest).then((response) => {
            if (!response || response.status !== 200 || (response.type !== 'basic' && response.type !== 'cors')) {
                return response;
            }
            if (e.request.mode !== 'navigate') {
                const resClone = response.clone();
                caches.open(CACHE_NAME).then((cache) => {
                    cache.put(e.request, resClone);
                });
            }
            return response;
        }).catch(async () => {
            const cached = await caches.match(e.request, { ignoreSearch: true });
            if (cached) return cached;
            if (e.request.mode === 'navigate') {
                const navFallback = await caches.match('./index.html');
                if (navFallback) return navFallback;
            }
            return new Response('Offline', { status: 503, statusText: 'Offline' });
        })
    );
});

// CRITICAL FIX (Audit Issue 8): Only delete caches owned by Local-Cast!
// Never remove unrelated caches that another application on the same origin owns.
self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then((keyList) => {
            return Promise.all(keyList.map((key) => {
                if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) {
                    return caches.delete(key);
                }
            }));
        }).then(() => self.clients.claim())
    );
});
