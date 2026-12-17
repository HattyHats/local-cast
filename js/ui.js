// =========================================================================
// Local-Cast Module: Refined UI, Hero Transfer Hub, Settings, Diagnostics,
// Transfer History, SW Update Guard & Keyboard Accessibility (js/ui.js)
// =========================================================================
(function (global) {
    'use strict';

    let swUpdateRegistration = null;
    let swUpdateDeferred = false;

    function esc(str) {
        if (typeof global.escapeHtml === 'function') return global.escapeHtml(str);
        return String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    // --- SETTINGS MODAL ---
    function openSettingsModal() {
        const modal = document.getElementById('settings-modal');
        if (!modal || !global.LocalCastSettings) return;
        const s = global.LocalCastSettings.get();

        const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
        const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = !!val; };

        setVal('setting-ui-mode', s.uiMode || 'simple');
        setVal('setting-theme', s.theme || 'cyberpunk');
        setVal('setting-device-name', s.deviceName || (localStorage.getItem('localcast_alias') || ''));
        setVal('setting-boot-mode', s.bootMode || 'auto');
        setChk('setting-sound-enabled', s.soundEnabled !== false);
        setVal('setting-seeder-cache-mb', String(s.maxSeederCacheMB || 150));
        setVal('setting-room-expiry', String(s.roomExpiryMinutes || 0));
        setChk('setting-stream-large', s.streamLargeDownloads !== false);
        setChk('setting-direct-only', !!s.directOnly);

        const firstTurn = (Array.isArray(s.turnServers) && s.turnServers[0]) ? s.turnServers[0] : {};
        setVal('setting-turn-url', firstTurn.urls || '');
        setVal('setting-turn-user', firstTurn.username || '');
        setVal('setting-turn-pass', firstTurn.credential || '');

        toggleTurnFieldsDisabled(!!s.directOnly);
        modal.classList.remove('hidden');
    }

    function closeSettingsModal() {
        const modal = document.getElementById('settings-modal');
        if (modal) modal.classList.add('hidden');
    }

    function toggleTurnFieldsDisabled(directOnly) {
        ['setting-turn-url', 'setting-turn-user', 'setting-turn-pass'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.disabled = !!directOnly;
        });
    }

    function saveSettingsFromModal() {
        if (!global.LocalCastSettings) return;
        const getVal = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
        const getChk = (id) => { const el = document.getElementById(id); return !!(el && el.checked); };

        const prev = global.LocalCastSettings.get();
        const directOnly = getChk('setting-direct-only');
        const turnUrl = getVal('setting-turn-url').trim();
        const turnUser = getVal('setting-turn-user').trim();
        const turnPass = getVal('setting-turn-pass').trim();
        const turnServers = [];
        let invalidTurnUrl = false;
        if (turnUrl) {
            if (/^turns?:/i.test(turnUrl)) {
                const entry = { urls: turnUrl };
                if (turnUser) entry.username = turnUser;
                if (turnPass) entry.credential = turnPass;
                turnServers.push(entry);
            } else {
                invalidTurnUrl = true;
            }
        }

        const deviceName = getVal('setting-device-name').trim().slice(0, 32);
        const uiMode = getVal('setting-ui-mode') === 'advanced' ? 'advanced' : 'simple';
        const theme = getVal('setting-theme') || 'cyberpunk';
        const bootMode = getVal('setting-boot-mode') || 'auto';
        const soundEnabled = getChk('setting-sound-enabled');
        const maxSeederCacheMB = Number(getVal('setting-seeder-cache-mb')) || 150;
        const roomExpiryMinutes = Number(getVal('setting-room-expiry')) || 0;
        const streamLargeDownloads = getChk('setting-stream-large');

        global.LocalCastSettings.set({
            uiMode,
            theme,
            deviceName,
            bootMode,
            soundEnabled,
            maxSeederCacheMB,
            roomExpiryMinutes,
            streamLargeDownloads,
            directOnly,
            turnServers
        });

        // Apply theme immediately
        if (typeof global.applyTheme === 'function') {
            global.applyTheme(theme);
        }

        // Sync device name live
        if (deviceName) {
            if (typeof global.guestAlias !== 'undefined') global.guestAlias = deviceName;
            if (global.hostConnection && global.hostConnection.open) {
                try {
                    global.hostConnection.send({
                        type: 'PROFILE_UPDATE',
                        name: deviceName,
                        color: global.guestColor || '#00D9FF',
                        avatar: global.guestAvatar || ''
                    });
                } catch (e) {}
            }
            updateDeviceNameDisplay(deviceName);
        }

        // Update room expiration timer if host
        if (global.LocalCastNetwork && typeof global.isHost !== 'undefined' && global.isHost) {
            if (roomExpiryMinutes !== prev.roomExpiryMinutes) {
                global.LocalCastNetwork.setRoomExpiration(roomExpiryMinutes);
            }
        }

        // If TURN or directOnly changed, inform user & reconnect smoothly if requested
        const networkChanged = prev.directOnly !== directOnly || JSON.stringify(prev.turnServers) !== JSON.stringify(turnServers);
        if (invalidTurnUrl && typeof global.showToast === 'function') {
            global.showToast('Ignored invalid TURN URL — must start with turn: or turns:', 'warning');
        } else if (networkChanged && global.LocalCastNetwork) {
            if (typeof global.showToast === 'function') {
                global.showToast('Network ICE/TURN settings saved. Applying to peer session...');
            }
            global.LocalCastNetwork.triggerManualReconnect();
        } else if (typeof global.showToast === 'function') {
            global.showToast('Settings saved!');
        }

        closeSettingsModal();
    }

    function updateDeviceNameDisplay(name) {
        const badge = document.getElementById('hero-device-name');
        if (badge) {
            badge.textContent = name || (localStorage.getItem('localcast_alias') || (global.isHost ? 'This Device (Host)' : 'Guest Device'));
        }
    }

    // --- CONNECTION DIAGNOSTICS MODAL ---
    async function refreshDiagnosticsModal() {
        const modal = document.getElementById('diagnostics-modal');
        if (!modal || !global.LocalCastNetwork) return;

        const snap = await global.LocalCastNetwork.inspectPeerConnections();
        const fmt = global.LocalCastStorage ? global.LocalCastStorage.formatBytes : (n) => `${n} B`;
        const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };

        const modeLabels = {
            direct: 'Direct Peer-to-Peer (STUN/Host)',
            relayed: 'Relayed via TURN Server',
            mixed: 'Mixed (Direct + Relayed)',
            standby: 'Ready (Signaling Connected)',
            'standby-direct': 'Ready (Direct-Only Mode)',
            offline: snap.online ? 'Connecting / Offline' : 'Browser Offline (Local Mode)'
        };
        setText('diag-transport-mode', modeLabels[snap.mode] || snap.mode);
        setText('diag-quality', snap.quality.toUpperCase());
        setText('diag-rtt', snap.rttMs !== null ? `${snap.rttMs} ms` : '—');
        setText('diag-turn-policy', snap.directOnly
            ? 'Direct-Only (TURN Disabled)'
            : (snap.turnConfiguredCount > 0 ? `Fallback Enabled (${snap.turnConfiguredCount} server${snap.turnConfiguredCount === 1 ? '' : 's'})` : 'STUN Direct (No TURN Configured)'));
        setText('diag-traffic', `${fmt(snap.bytesSent)} sent · ${fmt(snap.bytesReceived)} received`);

        const errBox = document.getElementById('diag-error-explanation');
        if (errBox) {
            if (snap.lastError && snap.lastError.explanation) {
                const ex = snap.lastError.explanation;
                errBox.classList.remove('hidden');
                errBox.innerHTML = `
                    <div class="diag-err-title">⚠ ${esc(ex.title)}</div>
                    <p class="diag-err-summary">${esc(ex.summary)}</p>
                    <ul class="diag-err-steps">${ex.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
                `;
            } else {
                errBox.classList.add('hidden');
                errBox.innerHTML = '';
            }
        }

        const peersEl = document.getElementById('diag-peer-list');
        if (peersEl) {
            if (snap.peers.length === 0) {
                peersEl.innerHTML = '<div class="diag-empty">No active peer DataChannels yet. Share your room code or join a room to inspect live ICE pairs.</div>';
            } else {
                peersEl.innerHTML = snap.peers.map((p) => {
                    const pillClass = p.transport === 'relayed' ? 'diag-pill-relay' : 'diag-pill-direct';
                    const pillText = p.transport === 'relayed' ? 'RELAYED (TURN)' : 'DIRECT P2P';
                    return `
                        <div class="diag-peer-row">
                            <div>
                                <div class="diag-peer-name">${esc(p.label)} <span class="diag-peer-id">(${esc(p.peerId.slice(-8))})</span></div>
                                <div class="diag-peer-meta">ICE: ${esc(p.iceState)} · ${esc(p.localType)} ↔ ${esc(p.remoteType)} (${esc(p.protocol.toUpperCase())}) · RTT: ${p.rttMs !== null ? p.rttMs + 'ms' : '—'}</div>
                            </div>
                            <span class="diag-pill ${pillClass}">${pillText}</span>
                        </div>
                    `;
                }).join('');
            }
        }
    }

    function openDiagnosticsModal() {
        const modal = document.getElementById('diagnostics-modal');
        if (!modal) return;
        modal.classList.remove('hidden');
        refreshDiagnosticsModal();
    }

    function closeDiagnosticsModal() {
        const modal = document.getElementById('diagnostics-modal');
        if (modal) modal.classList.add('hidden');
    }

    // --- TRANSFER HISTORY MODAL ---
    function openTransferHistoryModal() {
        const modal = document.getElementById('transfer-history-modal');
        if (!modal) return;
        modal.classList.remove('hidden');
        if (global.LocalCastTransfers) global.LocalCastTransfers.renderTransferHistoryUI();
    }

    function closeTransferHistoryModal() {
        const modal = document.getElementById('transfer-history-modal');
        if (modal) modal.classList.add('hidden');
    }

    // --- SERVICE WORKER UPDATE BANNER (Protects active transfers!) ---
    function showSwUpdateBanner(registration) {
        swUpdateRegistration = registration;
        const banner = document.getElementById('sw-update-banner');
        const msg = document.getElementById('sw-update-message');
        if (!banner) return;
        const active = global.LocalCastTransfers && global.LocalCastTransfers.hasActiveTransfers();
        if (msg) {
            msg.textContent = active
                ? 'A new Local-Cast version is ready. Update deferred until your active transfer finishes.'
                : 'A new Local-Cast update is ready.';
        }
        swUpdateDeferred = active;
        banner.classList.remove('hidden');
    }

    function applySwUpdateNow() {
        if (global.LocalCastTransfers && global.LocalCastTransfers.hasActiveTransfers()) {
            if (typeof global.showToast === 'function') {
                global.showToast('Please wait for active file transfers to complete before reloading.', 'warning');
            }
            return;
        }
        if (swUpdateRegistration && swUpdateRegistration.waiting) {
            let reloaded = false;
            const doReload = () => {
                if (reloaded) return;
                reloaded = true;
                window.location.reload();
            };
            if ('serviceWorker' in navigator) {
                navigator.serviceWorker.addEventListener('controllerchange', doReload, { once: true });
            }
            swUpdateRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
            setTimeout(doReload, 1500);
            return;
        }
        window.location.reload();
    }

    function bindUiHandlers() {
        // Simple / Advanced mode segmented control
        const btnSimple = document.getElementById('btn-mode-simple');
        const btnAdvanced = document.getElementById('btn-mode-advanced');
        const btnHeroAdvanced = document.getElementById('btn-hero-advanced-tools');
        if (btnSimple) {
            btnSimple.addEventListener('click', () => {
                if (global.LocalCastSettings) global.LocalCastSettings.set({ uiMode: 'simple' });
            });
        }
        if (btnAdvanced) {
            btnAdvanced.addEventListener('click', () => {
                if (global.LocalCastSettings) global.LocalCastSettings.set({ uiMode: 'advanced' });
            });
        }
        if (btnHeroAdvanced) {
            btnHeroAdvanced.addEventListener('click', () => {
                if (!global.LocalCastSettings) return;
                const next = global.LocalCastSettings.get('uiMode') === 'advanced' ? 'simple' : 'advanced';
                global.LocalCastSettings.set({ uiMode: next });
                btnHeroAdvanced.textContent = next === 'advanced' ? 'Switch to Simple Mode' : 'Advanced Tools';
            });
        }

        // Hero Collapse Toggle (gives full vertical space to File Explorer when desired)
        const heroEl = document.getElementById('quick-transfer-hero');
        const btnToggleHero = document.getElementById('btn-toggle-hero');
        if (heroEl && btnToggleHero) {
            btnToggleHero.addEventListener('click', () => {
                const collapsed = heroEl.classList.toggle('collapsed');
                btnToggleHero.textContent = collapsed ? 'Show Quick Transfer' : 'Hide Panel';
                btnToggleHero.setAttribute('aria-expanded', String(!collapsed));
            });
        }

        // Hero Send Files actions
        const heroDrop = document.getElementById('hero-send-dropzone');
        const btnHeroBrowse = document.getElementById('btn-hero-browse-files');
        const btnHeroFolder = document.getElementById('btn-hero-browse-folder');
        const btnHeroShare = document.getElementById('btn-hero-share-room');
        if (btnHeroBrowse) {
            btnHeroBrowse.addEventListener('click', () => {
                const inp = document.getElementById('file-input');
                if (inp) inp.click();
            });
        }
        if (btnHeroFolder) {
            btnHeroFolder.addEventListener('click', () => {
                const inp = document.getElementById('folder-input');
                if (inp) inp.click();
            });
        }
        if (btnHeroShare) {
            btnHeroShare.addEventListener('click', () => {
                const shareBtn = document.getElementById('btn-share-server');
                if (shareBtn) shareBtn.click();
            });
        }
        if (heroDrop) {
            heroDrop.addEventListener('click', (e) => {
                if (e.target.closest('button')) return;
                const inp = document.getElementById('file-input');
                if (inp) inp.click();
            });
            heroDrop.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    const inp = document.getElementById('file-input');
                    if (inp) inp.click();
                }
            });
        }

        // Hero Receive Files actions
        const heroReceiveForm = document.getElementById('hero-receive-form');
        const heroRoomInput = document.getElementById('hero-room-code-input');
        const btnHeroScanQr = document.getElementById('btn-hero-scan-qr');
        if (heroReceiveForm) {
            heroReceiveForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const raw = heroRoomInput ? heroRoomInput.value.trim() : '';
                if (!raw) {
                    if (typeof global.showToast === 'function') global.showToast('Enter a room code or paste an invite link.');
                    if (heroRoomInput) heroRoomInput.focus();
                    return;
                }
                if (typeof global.getRoomDestination === 'function') {
                    const dest = global.getRoomDestination(raw);
                    if (!dest) {
                        if (typeof global.showToast === 'function') global.showToast('Enter a valid Room Code (min 3 characters) or ?room= link.');
                        return;
                    }
                    window.location.href = dest;
                }
            });
        }
        if (btnHeroScanQr) {
            btnHeroScanQr.addEventListener('click', async () => {
                const modal = document.getElementById('airgap-modal');
                const scanBtn = document.getElementById('btn-airgap-scan');
                if (modal) modal.classList.remove('hidden');
                if (scanBtn) scanBtn.click();
            });
        }

        // Settings modal bindings
        const btnSettingsHeader = document.getElementById('btn-settings-header');
        const btnHeroSettings = document.getElementById('btn-hero-settings');
        if (btnSettingsHeader) btnSettingsHeader.addEventListener('click', openSettingsModal);
        if (btnHeroSettings) btnHeroSettings.addEventListener('click', openSettingsModal);
        const btnCloseSettings = document.getElementById('btn-close-settings');
        if (btnCloseSettings) btnCloseSettings.addEventListener('click', closeSettingsModal);
        const btnSaveSettings = document.getElementById('btn-save-settings');
        if (btnSaveSettings) btnSaveSettings.addEventListener('click', saveSettingsFromModal);
        const chkDirectOnly = document.getElementById('setting-direct-only');
        if (chkDirectOnly) {
            chkDirectOnly.addEventListener('change', () => toggleTurnFieldsDisabled(chkDirectOnly.checked));
        }
        const settingsModal = document.getElementById('settings-modal');
        if (settingsModal) {
            settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) closeSettingsModal(); });
        }

        // Diagnostics modal bindings
        const diagOpeners = [
            document.getElementById('connection-mode-badge'),
            document.getElementById('btn-open-diagnostics')
        ].filter(Boolean);
        diagOpeners.forEach((el) => el.addEventListener('click', openDiagnosticsModal));

        const btnCloseDiag = document.getElementById('btn-close-diagnostics');
        if (btnCloseDiag) btnCloseDiag.addEventListener('click', closeDiagnosticsModal);
        const btnDiagRefresh = document.getElementById('btn-diag-refresh');
        if (btnDiagRefresh) btnDiagRefresh.addEventListener('click', refreshDiagnosticsModal);
        const btnDiagRetry = document.getElementById('btn-diag-retry');
        if (btnDiagRetry) {
            btnDiagRetry.addEventListener('click', () => {
                if (global.LocalCastNetwork) global.LocalCastNetwork.triggerManualReconnect();
                setTimeout(refreshDiagnosticsModal, 800);
            });
        }
        const btnDiagTurn = document.getElementById('btn-diag-config-turn');
        if (btnDiagTurn) {
            btnDiagTurn.addEventListener('click', () => {
                closeDiagnosticsModal();
                openSettingsModal();
            });
        }
        const diagModal = document.getElementById('diagnostics-modal');
        if (diagModal) {
            diagModal.addEventListener('click', (e) => { if (e.target === diagModal) closeDiagnosticsModal(); });
        }

        // Transfer History bindings
        const btnOpenHistory = document.getElementById('btn-transfer-history');
        const btnHeroHistory = document.getElementById('btn-hero-history');
        if (btnOpenHistory) btnOpenHistory.addEventListener('click', openTransferHistoryModal);
        if (btnHeroHistory) btnHeroHistory.addEventListener('click', openTransferHistoryModal);
        const btnCloseHistory = document.getElementById('btn-close-transfer-history');
        if (btnCloseHistory) btnCloseHistory.addEventListener('click', closeTransferHistoryModal);
        const btnClearHistory = document.getElementById('btn-clear-transfer-history');
        if (btnClearHistory) {
            btnClearHistory.addEventListener('click', () => {
                if (global.LocalCastTransfers) global.LocalCastTransfers.clearTransferHistory();
                if (typeof global.showToast === 'function') global.showToast('Transfer history cleared.');
            });
        }
        const histModal = document.getElementById('transfer-history-modal');
        if (histModal) {
            histModal.addEventListener('click', (e) => { if (e.target === histModal) closeTransferHistoryModal(); });
        }

        // SW update banner buttons
        const btnApplyUpdate = document.getElementById('btn-sw-apply-update');
        const btnDismissUpdate = document.getElementById('btn-sw-dismiss-update');
        if (btnApplyUpdate) btnApplyUpdate.addEventListener('click', applySwUpdateNow);
        if (btnDismissUpdate) {
            btnDismissUpdate.addEventListener('click', () => {
                const banner = document.getElementById('sw-update-banner');
                if (banner) banner.classList.add('hidden');
            });
        }

        // Offline banner retry
        const btnOfflineRetry = document.getElementById('btn-offline-retry');
        if (btnOfflineRetry) {
            btnOfflineRetry.addEventListener('click', () => {
                if (global.LocalCastNetwork) global.LocalCastNetwork.triggerManualReconnect();
            });
        }

        // Accessible Escape key handler for new modals
        window.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            closeSettingsModal();
            closeDiagnosticsModal();
            closeTransferHistoryModal();
            if (global.LocalCastPrivacy) global.LocalCastPrivacy.closePrivacyCenter();
        });

        // Initial render of device name & transfer history
        const savedName = global.LocalCastSettings ? global.LocalCastSettings.get('deviceName') : '';
        updateDeviceNameDisplay(savedName);
        if (global.LocalCastTransfers) global.LocalCastTransfers.renderTransferHistoryUI();
    }

    const uiApi = {
        openSettingsModal,
        closeSettingsModal,
        openDiagnosticsModal,
        closeDiagnosticsModal,
        refreshDiagnosticsModal,
        openTransferHistoryModal,
        closeTransferHistoryModal,
        showSwUpdateBanner,
        applySwUpdateNow,
        updateDeviceNameDisplay
    };

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.ui = uiApi;
    global.LocalCastUI = uiApi;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindUiHandlers);
    } else {
        bindUiHandlers();
    }
})(window);
