// =========================================================================
// Local-Cast Module: Advertisement Lifecycle Manager (js/ads.js)
// Preserves all existing providers & IDs:
//   - Affizy Zone 1140 (#host-sidebar-ad, #client-sidebar-ad)
//   - Hatty's News banner (hatty-news-banner-970x250.gif -> https://hattynews.org/)
//   - TinyAdz corner script (data-site-id="6ad549d983f2058a67c6a721")
// Ensures zero duplicate ad requests on view switch & ad-blocker resilience.
// =========================================================================
(function (global) {
    'use strict';

    let viewSwitchCount = 0;

    function syncActiveViewAds() {
        try {
            const clientViewEl = document.getElementById('client-view');
            const isClientVisible = !!(clientViewEl && !clientViewEl.classList.contains('hidden'));
            const hostAdSlot = document.querySelector('#host-sidebar-ad .affizy-ad');
            const clientAdSlot = document.querySelector('#client-sidebar-ad .affizy-ad');

            // Move already-loaded Affizy DOM nodes between Host & Guest slots
            // without ever re-requesting https://affizy.network/delivery.js.
            if (isClientVisible && clientAdSlot && hostAdSlot) {
                if (clientAdSlot.children.length === 0 && hostAdSlot.children.length > 0) {
                    while (hostAdSlot.firstChild) {
                        clientAdSlot.appendChild(hostAdSlot.firstChild);
                    }
                    viewSwitchCount++;
                }
            } else if (!isClientVisible && hostAdSlot && clientAdSlot) {
                if (hostAdSlot.children.length === 0 && clientAdSlot.children.length > 0) {
                    while (clientAdSlot.firstChild) {
                        hostAdSlot.appendChild(clientAdSlot.firstChild);
                    }
                    viewSwitchCount++;
                }
            }

            requestAnimationFrame(() => {
                try { window.dispatchEvent(new Event('resize')); } catch (e) {}
            });
        } catch (e) {
            // Ad errors must never impact file sharing
        }
    }

    function getAdAuditStatus() {
        const affizyScripts = document.querySelectorAll('script[src*="affizy.network/delivery.js"]').length;
        const tinyAdzEmbedCount = document.querySelectorAll('script[data-site-id="6ad549d983f2058a67c6a721"]').length;
        const tinyAdzScripts = document.querySelectorAll('script[src*="apitiny.net"]').length;
        const hostAffizy = !!document.querySelector('#host-sidebar-ad .affizy-ad[data-zone="1140"]');
        const clientAffizy = !!document.querySelector('#client-sidebar-ad .affizy-ad[data-zone="1140"]');
        const hostHatty = !!document.querySelector('#hatty-news-ad a[href="https://hattynews.org/"] img[src*="hatty-news-banner-970x250.gif"]');
        const clientHatty = !!document.querySelector('#client-hatty-news-ad a[href="https://hattynews.org/"] img[src*="hatty-news-banner-970x250.gif"]');
        return {
            affizyScriptCount: affizyScripts,
            tinyAdzEmbedCount,
            tinyAdzScriptCount: tinyAdzScripts,
            hostAffizy,
            clientAffizy,
            hostHatty,
            clientHatty,
            viewSwitchMigrations: viewSwitchCount
        };
    }

    // Softly mark ad cards if third-party script was blocked by user's ad blocker,
    // keeping layout clean without throwing errors or breaking any feature.
    function checkAdBlockerFallback() {
        setTimeout(() => {
            try {
                ['host-sidebar-ad', 'client-sidebar-ad'].forEach((id) => {
                    const card = document.getElementById(id);
                    if (!card) return;
                    const slot = card.querySelector('.affizy-ad');
                    if (slot && slot.children.length === 0) {
                        card.classList.add('ad-slot-empty');
                    } else if (slot && slot.children.length > 0) {
                        card.classList.remove('ad-slot-empty');
                    }
                });
            } catch (e) {}
        }, 4500);
    }

    const adsApi = {
        syncActiveViewAds,
        getAdAuditStatus,
        checkAdBlockerFallback
    };

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.ads = adsApi;
    global.LocalCastAds = adsApi;
    global.syncActiveViewAds = syncActiveViewAds;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', checkAdBlockerFallback);
    } else {
        checkAdBlockerFallback();
    }
})(window);
