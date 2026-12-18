// =========================================================================
// Local-Cast Module: WebRTC Network, TURN Fallback, Diagnostics & Reconnect
// (js/network.js)
// =========================================================================
(function (global) {
    'use strict';

    let diagnosticsTimer = null;
    let roomExpiryTimer = null;
    let roomExpiresAt = null;
    let lastConnectionError = null;
    let helpStage = '';
    let helpStageStartedAt = 0;
    let helpTimer = null;

    // Connection help uses the actual app stage, not merely navigator.onLine
    // or an open signaling socket (neither means a peer link is ready).
    function reportConnectionStage(text) {
        if (text !== helpStage) {
            helpStage = text;
            helpStageStartedAt = Date.now();
            clearTimeout(helpTimer);
            helpTimer = null;
            if (/CONNECTING|RETRYING/.test(text)) helpTimer = setTimeout(renderConnectionHelp, 3000);
        }
        renderConnectionHelp();
    }

    function renderConnectionHelp() {
        const panel = document.getElementById('connection-help');
        if (!panel) return;
        const titleEl = document.getElementById('connection-help-title');
        const messageEl = document.getElementById('connection-help-message');
        const action = document.getElementById('connection-help-action');
        const retry = document.getElementById('connection-help-retry');
        const type = lastConnectionError?.type;
        const host = !!global.isHost;
        const activePeer = getActiveDataConnections().length > 0;
        let copy = null;
        if (!navigator.onLine) {
            // The existing offline banner gives the offline instruction.
        } else if (helpStage === 'PASSWORD REQUIRED' || helpStage === 'NOT CONNECTED') {
            // Follow the password prompt or the initial join form, not Retry.
        } else if (helpStage === 'HOST NOT FOUND' || helpStage === 'INVALID ROOM CODE') {
            copy = ['Can’t find that room', 'Ask the host to keep Local-Cast open and send a fresh invite link.', 'edit'];
        } else if (helpStage === 'ROOM EXPIRED') {
            copy = host
                ? ['This room has expired', 'Start a fresh room, then share the new invite.', 'details', true]
                : ['This room has expired', 'Ask the host to start a new room and send a fresh invite.', 'edit'];
        } else if (helpStage === 'HOST DISCONNECTED') {
            copy = ['The connection to the host ended', 'Ask the host to keep Local-Cast open, then try again. If the invite changed, enter the new one.', 'edit', true];
        } else if (helpStage === 'PEERJS ERROR') {
            copy = ['Local-Cast couldn’t load its connection tools', 'Check your internet connection, then reload this page when you’re ready.', 'details'];
        } else if (['signaling-timeout', 'network', 'socket-error', 'socket-closed', 'server-error'].includes(type)) {
            copy = ['The room connection service isn’t responding', host
                ? 'Check your internet connection. Wait for Host Active before sharing a new invite.'
                : 'Check your internet connection, then try again. If it still fails, try another network.', 'details', true];
        } else if (helpStage === 'CONNECTION TIMED OUT' || helpStage === 'CONNECTION FAILED') {
            copy = ['The devices couldn’t connect', 'Keep Local-Cast open on both devices. Try the same Wi-Fi, or open Connection details if it still fails.', 'details', true];
        } else if ((helpStage === 'HOST OFFLINE' || helpStage === 'OFFLINE')) {
            copy = ['The connection stopped', host
                ? 'Check your internet connection and try again before sharing an invite.'
                : 'Ask the host to check their room, then try again.', 'details', true];
        } else if (Date.now() - helpStageStartedAt >= 3000 && /CONNECTING|RETRYING/.test(helpStage)) {
            copy = helpStage === 'CONNECTING TO HOST...'
                ? ['Still connecting to the host', 'Keep Local-Cast open on both devices. If it times out, try connecting them to the same Wi-Fi.', 'details']
                : ['Still opening a connection', host
                    ? 'Keep this page open. Wait for Host Active before sharing the invite.'
                    : 'Keep this page open and check that your internet connection is working.', 'details'];
        }

        panel.classList.toggle('hidden', !copy);
        if (!copy) return;
        const [title, message, button, allowRetry] = copy;
        if (titleEl.textContent !== title) titleEl.textContent = title;
        if (messageEl.textContent !== message) messageEl.textContent = message;
        const label = button === 'edit' ? 'Enter a new invite' : 'Connection details';
        if (action.textContent !== label) action.textContent = label;
        action.dataset.action = button;
        retry.classList.toggle('hidden', !allowRetry || activePeer);
    }

    function bindConnectionHelp() {
        document.getElementById('connection-help-retry')?.addEventListener('click', () => {
            if (navigator.onLine && !getActiveDataConnections().length) triggerManualReconnect();
        });
        document.getElementById('connection-help-action')?.addEventListener('click', event => {
            if (event.currentTarget.dataset.action === 'edit') {
                global.focusGuestJoinInput?.();
            } else {
                global.LocalCastUI?.openDiagnosticsModal();
            }
        });
        renderConnectionHelp();
    }
    let lastDiagnosticsSnapshot = {
        connected: false,
        mode: 'offline',          // 'offline' | 'direct' | 'relayed' | 'mixed'
        quality: 'offline',       // 'offline' | 'excellent' | 'good' | 'fair' | 'poor'
        rttMs: null,
        bytesSent: 0,
        bytesReceived: 0,
        peers: [],
        directOnly: false,
        turnConfiguredCount: 0
    };

    function sanitizeTurnServers(list) {
        if (!Array.isArray(list)) return [];
        const clean = [];
        for (const item of list) {
            if (!item || !item.urls) continue;
            const urls = String(item.urls).trim();
            if (!/^turns?:/i.test(urls)) continue;
            const entry = { urls };
            if (item.username) entry.username = String(item.username).trim();
            if (item.credential) entry.credential = String(item.credential).trim();
            clean.push(entry);
        }
        return clean;
    }

    function buildPeerConfig() {
        const cfg = global.LC_CONFIG || {};
        const signaling = cfg.SIGNALING || {
            debug: 1,
            host: '0.peerjs.com',
            port: 443,
            path: '/',
            secure: true
        };
        const stuns = (cfg.DEFAULT_STUN_SERVERS || [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun2.l.google.com:19302' },
            { urls: 'stun:stun3.l.google.com:19302' },
            { urls: 'stun:stun4.l.google.com:19302' }
        ]).map((s) => ({ ...s }));

        const settings = global.LocalCastSettings ? global.LocalCastSettings.get() : {};
        const directOnly = !!settings.directOnly;
        const turns = directOnly ? [] : sanitizeTurnServers(settings.turnServers);

        const iceServers = [...stuns, ...turns];
        const rtcConfig = { iceServers };
        // Direct P2P is always preferred; even with TURN configured, iceTransportPolicy stays 'all'
        // so WebRTC picks host/srflx direct routes first and falls back to TURN only if NAT blocks direct.
        rtcConfig.iceTransportPolicy = 'all';

        return {
            debug: signaling.debug ?? 1,
            host: signaling.host,
            port: signaling.port,
            path: signaling.path,
            secure: signaling.secure !== false,
            config: rtcConfig
        };
    }

    function explainConnectionError(errType, context = {}) {
        const type = String(errType || 'unknown').toLowerCase();
        const settings = global.LocalCastSettings ? global.LocalCastSettings.get() : {};
        const hasTurn = !settings.directOnly && sanitizeTurnServers(settings.turnServers).length > 0;

        switch (type) {
            case 'peer-unavailable':
                return {
                    title: 'Room Not Found or Host Offline',
                    summary: 'No active host matched that room code. The host may have closed their tab, rotated the room code, or let the room expire.',
                    steps: [
                        'Confirm the room code spelling (e.g. HATTY-7) or ask the host for a fresh link.',
                        'Verify the host still has Local-Cast open and shows "HOST ACTIVE".'
                    ]
                };
            case 'signaling-timeout':
            case 'network':
            case 'socket-error':
            case 'socket-closed':
            case 'server-error':
                return {
                    title: 'Signaling Server Unreachable',
                    summary: 'Your browser could not reach the PeerJS signaling broker (0.peerjs.com) needed to initiate the handshake.',
                    steps: [
                        'Check your internet connection or whether a firewall/ad-blocker is blocking 0.peerjs.com.',
                        'Click Retry Connection below; Local-Cast will also reconnect automatically when online.'
                    ]
                };
            case 'timeout':
            case 'ice-failed':
                return {
                    title: 'Devices Could Not Connect',
                    summary: 'The room connection started, but the devices did not establish a link. Their network settings or an unavailable host may be involved.',
                    steps: hasTurn
                        ? [
                            'Check your configured TURN relay credentials in Settings → Network & TURN.',
                            'Try switching off a strict VPN or connecting both devices to the same Wi-Fi network.'
                        ]
                        : [
                            'Try connecting both devices to the same Wi-Fi network or temporarily disabling a strict VPN.',
                            'Configure an optional TURN relay fallback in Settings → Network & TURN (keep Direct-Only unchecked) so blocked networks can connect.'
                        ]
                };
            case 'unavailable-id':
                return {
                    title: 'Room Code Already In Use',
                    summary: 'Another active session is currently using that vanity room code.',
                    steps: [
                        'Pick a different custom room code in the Share modal, or wait ~30 seconds if you just refreshed.'
                    ]
                };
            case 'disconnected':
                return {
                    title: 'Connection Interrupted',
                    summary: 'The peer-to-peer link dropped (network change, sleep mode, or host disconnected).',
                    steps: [
                        'Local-Cast automatically retries with exponential backoff.',
                        'Any partially downloaded files are cached locally and will resume from the last verified chunk.'
                    ]
                };
            default:
                return {
                    title: 'Connection Error',
                    summary: context.detail || 'Could not establish a WebRTC connection to the peer.',
                    steps: [
                        'Click Retry Connection or open Connection Diagnostics to inspect ICE candidate state.',
                        'If on a corporate or cellular network, configure an optional TURN relay in Settings.'
                    ]
                };
        }
    }

    function recordConnectionError(errType, detail = '') {
        lastConnectionError = {
            type: errType,
            detail,
            timestamp: Date.now(),
            explanation: explainConnectionError(errType, { detail })
        };
        updateConnectionBadgesUI();
        renderConnectionHelp();
        return lastConnectionError;
    }

    function clearConnectionError() {
        lastConnectionError = null;
        updateConnectionBadgesUI();
        renderConnectionHelp();
    }

    function getActiveDataConnections() {
        const list = [];
        try {
            if (typeof global.isHost !== 'undefined' && global.isHost) {
                if (Array.isArray(global.connections)) {
                    global.connections.forEach((c) => {
                        if (c && c.open) list.push(c);
                    });
                }
            } else {
                if (typeof global.hostConnection !== 'undefined' && global.hostConnection && global.hostConnection.open) {
                    list.push(global.hostConnection);
                }
                if (Array.isArray(global.swarmConnections)) {
                    global.swarmConnections.forEach((c) => {
                        if (c && c.open) list.push(c);
                    });
                }
            }
        } catch (e) {}
        return list;
    }

    function computeQuality(rttMs, isRelayed, isConnected) {
        if (!isConnected) return 'offline';
        if (rttMs === null || rttMs === undefined) return isRelayed ? 'fair' : 'good';
        if (!isRelayed && rttMs < 45) return 'excellent';
        if (rttMs < 130) return 'good';
        if (rttMs < 260) return 'fair';
        return 'poor';
    }

    async function inspectPeerConnections() {
        const settings = global.LocalCastSettings ? global.LocalCastSettings.get() : {};
        const turns = sanitizeTurnServers(settings.turnServers);
        const activeConns = getActiveDataConnections();
        let totalSent = 0;
        let totalRecv = 0;
        let bestRtt = null;
        let anyDirect = false;
        let anyRelayed = false;
        const peerReports = [];

        for (const conn of activeConns) {
            const pc = conn.peerConnection || conn._pc || null;
            const entry = {
                peerId: conn.peer || 'unknown',
                label: (conn.profile && conn.profile.name) || (conn.peer ? conn.peer.slice(-8) : 'Peer'),
                iceState: pc ? (pc.iceConnectionState || pc.connectionState || 'connected') : 'open',
                transport: 'direct',
                localType: 'host',
                remoteType: 'srflx',
                protocol: 'udp',
                rttMs: null,
                bytesSent: 0,
                bytesReceived: 0
            };

            if (pc && typeof pc.getStats === 'function') {
                try {
                    const stats = await pc.getStats();
                    let foundPair = false;
                    stats.forEach((report) => {
                        if (report.type === 'candidate-pair' && (report.state === 'succeeded' || report.nominated || report.selected)) {
                            foundPair = true;
                            if (typeof report.bytesSent === 'number') entry.bytesSent += report.bytesSent;
                            if (typeof report.bytesReceived === 'number') entry.bytesReceived += report.bytesReceived;
                            if (typeof report.currentRoundTripTime === 'number') {
                                entry.rttMs = Math.round(report.currentRoundTripTime * 1000);
                            }
                            const localCand = stats.get(report.localCandidateId);
                            const remoteCand = stats.get(report.remoteCandidateId);
                            if (localCand) {
                                entry.localType = localCand.candidateType || 'host';
                                if (localCand.protocol) entry.protocol = localCand.protocol;
                            }
                            if (remoteCand) {
                                entry.remoteType = remoteCand.candidateType || 'srflx';
                            }
                            if (entry.localType === 'relay' || entry.remoteType === 'relay') {
                                entry.transport = 'relayed';
                            } else {
                                entry.transport = 'direct';
                            }
                        } else if (!foundPair && report.type === 'data-channel') {
                            if (typeof report.bytesSent === 'number') entry.bytesSent += report.bytesSent;
                            if (typeof report.bytesReceived === 'number') entry.bytesReceived += report.bytesReceived;
                        }
                    });
                } catch (e) {}
            }

            if (entry.transport === 'relayed') anyRelayed = true;
            else anyDirect = true;

            if (entry.rttMs !== null && (bestRtt === null || entry.rttMs < bestRtt)) {
                bestRtt = entry.rttMs;
            }
            totalSent += entry.bytesSent;
            totalRecv += entry.bytesReceived;
            peerReports.push(entry);
        }

        const connected = activeConns.length > 0;
        let mode = 'offline';
        if (connected) {
            if (anyDirect && anyRelayed) mode = 'mixed';
            else if (anyRelayed) mode = 'relayed';
            else mode = 'direct';
        } else if (typeof global.peer !== 'undefined' && global.peer && global.peer.open) {
            mode = settings.directOnly ? 'standby-direct' : 'standby';
        }

        const quality = computeQuality(bestRtt, anyRelayed && !anyDirect, connected);
        lastDiagnosticsSnapshot = {
            connected,
            mode,
            quality,
            rttMs: bestRtt,
            bytesSent: totalSent,
            bytesReceived: totalRecv,
            peers: peerReports,
            directOnly: !!settings.directOnly,
            turnConfiguredCount: turns.length,
            signalingOpen: !!(typeof global.peer !== 'undefined' && global.peer && global.peer.open),
            peerId: (typeof global.peer !== 'undefined' && global.peer && global.peer.id) || null,
            online: navigator.onLine !== false,
            lastError: lastConnectionError
        };

        updateConnectionBadgesUI();
        renderConnectionHelp();
        return lastDiagnosticsSnapshot;
    }

    function updateConnectionBadgesUI() {
        const snap = lastDiagnosticsSnapshot;
        const badge = document.getElementById('connection-mode-badge');
        const heroStatus = document.getElementById('hero-connection-status');
        const heroQuality = document.getElementById('hero-connection-quality');
        const heroPeerCount = document.getElementById('hero-connected-peers');
        const offlineBanner = document.getElementById('offline-status-banner');

        if (offlineBanner) {
            offlineBanner.classList.toggle('hidden', navigator.onLine !== false);
        }

        let badgeText = 'No peer connected';
        let badgeClass = 'conn-badge conn-standby';
        if (!navigator.onLine) {
            badgeText = 'Offline (Local VFS Only)';
            badgeClass = 'conn-badge conn-offline';
        } else if (snap.mode === 'direct') {
            badgeText = snap.rttMs !== null ? `Direct P2P • ${snap.rttMs}ms` : 'Direct P2P';
            badgeClass = 'conn-badge conn-direct';
        } else if (snap.mode === 'relayed') {
            badgeText = snap.rttMs !== null ? `Relayed (TURN) • ${snap.rttMs}ms` : 'Relayed (TURN)';
            badgeClass = 'conn-badge conn-relayed';
        } else if (snap.mode === 'mixed') {
            badgeText = 'Direct + Relayed';
            badgeClass = 'conn-badge conn-relayed';
        } else if (snap.lastError) {
            badgeText = snap.lastError.explanation.title;
            badgeClass = 'conn-badge conn-error';
        } else if (snap.directOnly) {
            badgeText = 'Direct only · no peer connected';
            badgeClass = 'conn-badge conn-standby';
        }

        if (badge) {
            badge.textContent = badgeText;
            badge.className = badgeClass;
        }
        if (heroStatus) {
            heroStatus.textContent = badgeText;
            heroStatus.dataset.state = snap.mode;
        }
        if (heroQuality) {
            const qMap = {
                excellent: 'Excellent',
                good: 'Good',
                fair: 'Fair',
                poor: 'Poor (Slow / Relayed)',
                offline: navigator.onLine ? 'No link yet' : 'Offline'
            };
            heroQuality.textContent = qMap[snap.quality] || 'No link yet';
            heroQuality.dataset.quality = snap.quality;
        }
        if (heroPeerCount) {
            const count = snap.peers.length;
            heroPeerCount.textContent = count === 1 ? '1 device' : `${count} devices`;
        }
    }

    // Room expiration management (Host)
    function setRoomExpiration(minutes) {
        if (roomExpiryTimer) {
            clearInterval(roomExpiryTimer);
            roomExpiryTimer = null;
        }
        const mins = Math.max(0, Number(minutes) || 0);
        if (mins <= 0) {
            roomExpiresAt = null;
            updateRoomExpiryBadge();
            return;
        }
        roomExpiresAt = Date.now() + mins * 60 * 1000;
        updateRoomExpiryBadge();
        roomExpiryTimer = setInterval(() => {
            if (!roomExpiresAt) return;
            const remaining = roomExpiresAt - Date.now();
            updateRoomExpiryBadge();
            if (remaining <= 0) {
                clearInterval(roomExpiryTimer);
                roomExpiryTimer = null;
                handleRoomExpired();
            }
        }, 1000);
    }

    function updateRoomExpiryBadge() {
        const el = document.getElementById('room-expiry-badge');
        if (!el) return;
        if (!roomExpiresAt) {
            el.classList.add('hidden');
            return;
        }
        const remMs = Math.max(0, roomExpiresAt - Date.now());
        const mins = Math.floor(remMs / 60000);
        const secs = Math.floor((remMs % 60000) / 1000);
        el.textContent = `Room expires in ${mins}:${String(secs).padStart(2, '0')}`;
        el.classList.remove('hidden');
    }

    function handleRoomExpired() {
        roomExpiresAt = null;
        updateRoomExpiryBadge();
        if (typeof global.isHost !== 'undefined' && global.isHost) {
            try {
                if (Array.isArray(global.connections)) {
                    global.connections.forEach((c) => {
                        try { c.send({ type: 'ROOM_EXPIRED', message: 'The host room timer expired.' }); } catch (e) {}
                        try { c.close(); } catch (e) {}
                    });
                    global.connections.length = 0;
                }
                if (global.peer && !global.peer.destroyed) {
                    global.peer.destroy();
                }
            } catch (e) {}
            if (typeof global.updateStatus === 'function') global.updateStatus('ROOM EXPIRED', 'offline');
            if (typeof global.showToast === 'function') {
                global.showToast('Room timer expired. Click Retry or Share to start a fresh room.', 'warning');
            }
            if (typeof global.logRoomActivity === 'function') {
                global.logRoomActivity('Host room expired on schedule', 'warning');
            }
        }
    }

    function triggerManualReconnect() {
        clearConnectionError();
        if (typeof global.isHost !== 'undefined' && global.isHost) {
            // Reconnect the existing Peer when its signaling socket dropped so the
            // room ID stays the same and existing invites keep working.
            if (typeof global.peer !== 'undefined' && global.peer && !global.peer.destroyed && global.peer.disconnected && typeof global.peer.reconnect === 'function') {
                if (typeof global.updateStatus === 'function') global.updateStatus('RECONNECTING...', 'offline');
                try {
                    global.peer.reconnect();
                    return;
                } catch (e) {}
            }
            if (typeof global.setupHostPeer === 'function') {
                if (typeof global.updateStatus === 'function') global.updateStatus('RECONNECTING...', 'offline');
                global.setupHostPeer();
            }
        } else {
            if (typeof global.setupClientPeer === 'function') {
                if (typeof global.updateStatus === 'function') global.updateStatus('RECONNECTING...', 'offline');
                global.setupClientPeer();
            }
        }
    }

    function startDiagnosticsPolling() {
        if (diagnosticsTimer) return;
        bindConnectionHelp();
        diagnosticsTimer = setInterval(() => {
            inspectPeerConnections().catch(() => {});
        }, 2500);
        window.addEventListener('online', () => {
            updateConnectionBadgesUI();
            renderConnectionHelp();
            if (typeof global.showToast === 'function') global.showToast('Back online — reconnecting peer mesh...');
            if (typeof global.isHost !== 'undefined' && global.isHost) {
                const hostPeer = global.peer;
                if (hostPeer && !hostPeer.destroyed) {
                    if (hostPeer.disconnected && typeof hostPeer.reconnect === 'function') {
                        if (typeof global.updateStatus === 'function') global.updateStatus('RECONNECTING...', 'offline');
                        try {
                            hostPeer.reconnect();
                            return;
                        } catch (e) {}
                    } else if (!hostPeer.open) {
                        triggerManualReconnect();
                        return;
                    } else {
                        inspectPeerConnections().catch(() => {});
                        return;
                    }
                }
            }
            triggerManualReconnect();
        });
        window.addEventListener('offline', () => {
            updateConnectionBadgesUI();
            renderConnectionHelp();
            if (typeof global.showToast === 'function') {
                global.showToast('You are offline. Local file management stays available; peer transfers require network access.');
            }
        });
    }

    const networkApi = {
        buildPeerConfig,
        sanitizeTurnServers,
        explainConnectionError,
        recordConnectionError,
        clearConnectionError,
        reportConnectionStage,
        inspectPeerConnections,
        updateConnectionBadgesUI,
        setRoomExpiration,
        getRoomExpiresAt: () => roomExpiresAt,
        triggerManualReconnect,
        getLastSnapshot: () => ({ ...lastDiagnosticsSnapshot }),
        getLastError: () => lastConnectionError,
        startDiagnosticsPolling
    };

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.network = networkApi;
    global.LocalCastNetwork = networkApi;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startDiagnosticsPolling);
    } else {
        startDiagnosticsPolling();
    }
})(window);
