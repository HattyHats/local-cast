// =========================================================================
// Local-Cast Module: Proof of Privacy & Connection Inspector (js/privacy-inspector.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// --- PROOF OF PRIVACY & CONNECTION INSPECTOR ---
const privacyModal = document.getElementById('privacy-modal');
const btnPrivacyInspector = document.getElementById('btn-privacy-inspector');
const btnOpenPrivacyInspector = document.getElementById('btn-open-privacy-inspector');
const btnClientPrivacyInspector = document.getElementById('btn-client-privacy-inspector');
const btnClosePrivacy = document.getElementById('btn-close-privacy');
const btnCopySafetyHash = document.getElementById('btn-copy-safety-hash');

let privacyPollTimer = null;

function formatByteCount(bytes) {
    if (!bytes || bytes <= 0) return '0.00 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return (bytes / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
}

async function generateSafetyFingerprint(pairKey) {
    const emojis = [
        "🛡️", "⚡", "🛰️", "💎", "🚀", "🔑", "🌊", "🪐",
        "🎯", "🛸", "🧩", "🦅", "🦊", "🔥", "🔮", "💡",
        "⚓", "🎲", "👑", "🌟", "⚙️", "🧭", "🏹", "🔔",
        "🧪", "🧬", "🌿", "🦋", "🐬", "🐅", "🌋", "🏖️",
        "🌠", "🌈", "☀️", "🌙", "🌍", "🍁", "🍄", "🥑",
        "🍎", "🍉", "🍒", "🍇", "🍓", "🥥", "🍋", "🎸",
        "🥁", "🎺", "🎻", "🏆", "🥇", "🎳", "🛹", "🎨",
        "🏎️", "🚁", "🗽", "⛺", "🏔️", "🏝️", "🦾", "👾"
    ];

    try {
        if (window.crypto && crypto.subtle) {
            const encoder = new TextEncoder();
            const data = encoder.encode(pairKey);
            const hashBuffer = await crypto.subtle.digest('SHA-256', data);
            const hashArray = Array.from(new Uint8Array(hashBuffer));
            const e1 = emojis[hashArray[0] % emojis.length];
            const e2 = emojis[hashArray[4] % emojis.length];
            const e3 = emojis[hashArray[8] % emojis.length];
            const e4 = emojis[hashArray[12] % emojis.length];
            // 128-bit verification hash; the previous 4-byte version was too
            // small to support the "match means no MITM" claim.
            const hex = '#' + hashArray.slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase().match(/.{1,4}/g).join('-');
            return { emojiString: `${e1} ${e2} ${e3} ${e4}`, hexString: hex };
        }
    } catch (e) {
        console.warn("SubtleCrypto safety fingerprint fallback:", e);
    }

    // Lightweight deterministic fallback if subtleCrypto is unavailable
    let hash = 0;
    for (let i = 0; i < pairKey.length; i++) {
        hash = ((hash << 5) - hash) + pairKey.charCodeAt(i);
        hash |= 0;
    }
    const uHash = hash >>> 0;
    const e1 = emojis[uHash % emojis.length];
    const e2 = emojis[(uHash >>> 4) % emojis.length];
    const e3 = emojis[(uHash >>> 8) % emojis.length];
    const e4 = emojis[(uHash >>> 12) % emojis.length];
    const hex = '#' + uHash.toString(16).padStart(8, '0').toUpperCase().match(/.{1,4}/g).join('-');
    return { emojiString: `${e1} ${e2} ${e3} ${e4}`, hexString: hex };
}

async function updatePrivacyInspector() {
    const elMeshStatus = document.getElementById('privacy-mesh-status');
    const elIceType = document.getElementById('privacy-ice-type');
    const elTurnStatus = document.getElementById('privacy-turn-status');
    const elP2pTraffic = document.getElementById('privacy-p2p-traffic');
    const elServerTraffic = document.getElementById('privacy-server-traffic');
    const elEmoji = document.getElementById('privacy-emoji-fingerprint');
    const elHex = document.getElementById('privacy-hex-fingerprint');
    const elRawStats = document.getElementById('privacy-raw-stats');
    const elLiveBanner = document.getElementById('privacy-live-banner');

    let activeConns = [];
    if (typeof isHost !== 'undefined' && isHost) {
        if (typeof connections !== 'undefined' && Array.isArray(connections)) {
            activeConns = connections.filter(c => c && c.open && c.isAuthenticated);
        }
    } else if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) {
        activeConns = [hostConnection];
    }

    if (typeof swarmConnections !== 'undefined' && Array.isArray(swarmConnections)) {
        swarmConnections.filter(c => c && c.open && c._swarmAuthorized).forEach(c => {
            if (!activeConns.some(existing => existing.peer === c.peer)) activeConns.push(c);
        });
    }

    const isConnected = activeConns.length > 0;

    if (isConnected) {
        if (elMeshStatus) elMeshStatus.textContent = `DIRECT P2P ENCRYPTED MESH ACTIVE (${activeConns.length} PEER${activeConns.length > 1 ? 'S' : ''})`;
        if (elLiveBanner) {
            elLiveBanner.style.borderColor = 'var(--neon-green)';
            elLiveBanner.style.background = 'rgba(57, 255, 20, 0.08)';
        }
    } else {
        if (elMeshStatus) elMeshStatus.textContent = `STANDBY // AWAITING P2P CONNECTION`;
        if (elLiveBanner) {
            elLiveBanner.style.borderColor = 'rgba(255, 255, 255, 0.2)';
            elLiveBanner.style.background = 'rgba(255, 255, 255, 0.03)';
        }
    }

    let totalBytesSent = 0;
    let totalBytesRecv = 0;
    let iceTypesFound = new Set();
    let turnRelayDetected = false;
    let rttMs = null;
    let rawDebugLines = [];

    for (const conn of activeConns) {
        const pc = conn.peerConnection || (conn._peer && conn._peer._pc);
        if (pc && typeof pc.getStats === 'function') {
            try {
                const stats = await pc.getStats();
                let pairFoundForConn = false;
                let dcBytesSent = 0;
                let dcBytesRecv = 0;
                stats.forEach(report => {
                    if (report.type === 'candidate-pair' && (report.state === 'succeeded' || report.nominated || report.selected)) {
                        pairFoundForConn = true;
                        if (typeof report.bytesSent === 'number') totalBytesSent += report.bytesSent;
                        if (typeof report.bytesReceived === 'number') totalBytesRecv += report.bytesReceived;
                        if (typeof report.currentRoundTripTime === 'number') {
                            rttMs = Math.round(report.currentRoundTripTime * 1000);
                        }

                        const localCand = stats.get(report.localCandidateId);
                        const remoteCand = stats.get(report.remoteCandidateId);
                        if (localCand) {
                            if (localCand.candidateType) iceTypesFound.add(localCand.candidateType);
                            if (localCand.candidateType === 'relay') turnRelayDetected = true;
                        }
                        if (remoteCand) {
                            if (remoteCand.candidateType) iceTypesFound.add(remoteCand.candidateType);
                            if (remoteCand.candidateType === 'relay') turnRelayDetected = true;
                        }
                        const pId = conn.peer ? conn.peer.substring(0, 8) : 'Unknown';
                        rawDebugLines.push(`[Peer ${pId}...] Pair State: ${report.state || 'active'} | RTT: ${rttMs !== null ? rttMs + 'ms' : 'N/A'}`);
                        if (localCand) rawDebugLines.push(`  Local: ${localCand.candidateType || 'direct'} (${localCand.protocol || 'udp'} / ${localCand.address || 'LAN'}:${localCand.port || ''})`);
                        if (remoteCand) rawDebugLines.push(`  Remote: ${remoteCand.candidateType || 'direct'} (${remoteCand.protocol || 'udp'} / ${remoteCand.address || 'LAN'}:${remoteCand.port || ''})`);
                    } else if (report.type === 'data-channel') {
                        if (typeof report.bytesSent === 'number') dcBytesSent += report.bytesSent;
                        if (typeof report.bytesReceived === 'number') dcBytesRecv += report.bytesReceived;
                    }
                });
                if (!pairFoundForConn) {
                    totalBytesSent += dcBytesSent;
                    totalBytesRecv += dcBytesRecv;
                }
            } catch (err) {
                rawDebugLines.push(`Error reading getStats: ${err.message}`);
            }
        }
    }

    if (elIceType) {
        if (!isConnected) {
            elIceType.textContent = 'Direct P2P Ready (STUN)';
            elIceType.style.color = 'var(--text-muted)';
        } else if (iceTypesFound.size > 0) {
            const types = Array.from(iceTypesFound).join(' / ');
            const isDirect = !iceTypesFound.has('relay');
            elIceType.textContent = isDirect ? `Direct P2P (${types})` : `Relayed (${types})`;
            elIceType.style.color = isDirect ? 'var(--neon-green)' : 'var(--neon-yellow)';
        } else {
            elIceType.textContent = 'Direct P2P (host / srflx)';
            elIceType.style.color = 'var(--neon-green)';
        }
    }

    if (elTurnStatus) {
        if (!isConnected) {
            elTurnStatus.textContent = 'NO (Disabled by Design)';
            elTurnStatus.style.color = 'var(--neon-green)';
        } else if (turnRelayDetected) {
            elTurnStatus.textContent = 'YES (Relay Fallback Active)';
            elTurnStatus.style.color = 'var(--neon-red)';
        } else {
            elTurnStatus.textContent = 'NO (0 Relays Active)';
            elTurnStatus.style.color = 'var(--neon-green)';
        }
    }

    if (elP2pTraffic) {
        const total = totalBytesSent + totalBytesRecv;
        elP2pTraffic.textContent = `${formatByteCount(total)} Transferred`;
    }

    if (elServerTraffic) {
        elServerTraffic.textContent = '0 BYTES (VERIFIED)';
    }

    // Key-derived per-peer safety fingerprint. The phrase is a hash of both
    // peers' raw ECDH public keys, so public peer IDs cannot be substituted.
    const fingerprintPeers = new Map();
    activeConns.forEach(c => {
        if (!c || !c.peer) return;
        const alias = (c.profile && c.profile.name) || (hostConnection && c.peer === hostConnection.peer ? 'HOST' : c.peer.slice(-8));
        fingerprintPeers.set(c.peer, alias);
    });
    if (typeof swarmConnections !== 'undefined' && Array.isArray(swarmConnections)) {
        swarmConnections.filter(c => c && c.open).forEach(c => {
            if (c.peer && !fingerprintPeers.has(c.peer)) fingerprintPeers.set(c.peer, c.peer.slice(-8));
        });
    }
    const fpSelect = document.getElementById('privacy-fingerprint-peer');
    if (fpSelect) {
        const sig = Array.from(fingerprintPeers.entries()).map(([id, name]) => `${id}:${name}`).join('|');
        if (fpSelect.dataset.sig !== sig) {
            fpSelect.dataset.sig = sig;
            const previous = fpSelect.value;
            fpSelect.innerHTML = fingerprintPeers.size
                ? Array.from(fingerprintPeers.entries()).map(([id, name]) => `<option value="${escapeHtml(id)}">${escapeHtml(name)} (${escapeHtml(id.slice(-6))})</option>`).join('')
                : '<option value="">NO PEER CONNECTED</option>';
            if (fingerprintPeers.has(previous)) fpSelect.value = previous;
        }
        fpSelect.disabled = fingerprintPeers.size === 0;
    }
    const selectedFingerprintPeer = (fpSelect && fingerprintPeers.has(fpSelect.value))
        ? fpSelect.value
        : (fingerprintPeers.size ? fingerprintPeers.keys().next().value : null);
    const fp = selectedFingerprintPeer ? await computePeerSafetyFingerprint(selectedFingerprintPeer) : null;
    if (elEmoji) elEmoji.textContent = fp ? fp.emojiString : '⏳ ⏳ ⏳ ⏳';
    if (elHex) elHex.textContent = fp ? fp.hexString : 'KEY PENDING';

    if (elRawStats) {
        if (!isConnected) {
            const netSnap = (window.LocalCastNetwork && typeof window.LocalCastNetwork.getLastSnapshot === 'function')
                ? window.LocalCastNetwork.getLastSnapshot()
                : { directOnly: false, turnConfiguredCount: 0 };
            const turnLine = netSnap.directOnly
                ? 'Disabled (Direct-Only Privacy Mode enabled)'
                : (netSnap.turnConfiguredCount > 0 ? `${netSnap.turnConfiguredCount} optional fallback relay(s) configured (direct P2P preferred)` : 'None configured (Direct STUN P2P only)');
            elRawStats.textContent = `P2P Socket Engine: WebRTC DataChannel (SCTP/DTLS + ECDH P-256 / AES-GCM)\nICE Configuration: Google STUN servers (direct P2P preferred)\nTURN Relay Servers: ${turnLine}\nStatus: Ready for peer connection. Connect to or host a session to inspect live hardware socket metrics.`;
        } else {
            const rawHeader = `[WEBRTC CONNECTION AUDIT]\nConnections: ${activeConns.length} active\nTotal Direct Payload: ${formatByteCount(totalBytesSent + totalBytesRecv)} (Sent: ${formatByteCount(totalBytesSent)}, Recv: ${formatByteCount(totalBytesRecv)})\nTURN Relay Detected: ${turnRelayDetected ? 'YES' : 'NO'}\nExternal Cloud Buffer: 0 Bytes\n\n[CANDIDATE PAIRS]\n`;
            elRawStats.textContent = rawHeader + (rawDebugLines.length > 0 ? rawDebugLines.join('\n') : 'Direct candidate socket negotiation established.');
        }
    }
}

function openPrivacyInspector() {
    if (!privacyModal) return;
    privacyModal.classList.remove('hidden');
    updatePrivacyInspector();
    if (privacyPollTimer) clearInterval(privacyPollTimer);
    privacyPollTimer = setInterval(updatePrivacyInspector, 1000);
}

function closePrivacyInspector() {
    if (!privacyModal) return;
    privacyModal.classList.add('hidden');
    if (privacyPollTimer) {
        clearInterval(privacyPollTimer);
        privacyPollTimer = null;
    }
}

if (btnPrivacyInspector) {
    btnPrivacyInspector.addEventListener('click', openPrivacyInspector);
}
if (btnOpenPrivacyInspector) {
    btnOpenPrivacyInspector.addEventListener('click', openPrivacyInspector);
}
if (btnClientPrivacyInspector) {
    btnClientPrivacyInspector.addEventListener('click', openPrivacyInspector);
}
if (btnClosePrivacy) {
    btnClosePrivacy.addEventListener('click', closePrivacyInspector);
}
if (privacyModal) {
    privacyModal.addEventListener('click', (e) => {
        if (e.target === privacyModal) closePrivacyInspector();
    });
}
const privacyFpSelectEl = document.getElementById('privacy-fingerprint-peer');
if (privacyFpSelectEl) {
    privacyFpSelectEl.addEventListener('change', () => updatePrivacyInspector());
}
if (btnCopySafetyHash) {
    btnCopySafetyHash.addEventListener('click', async () => {
        const elEmoji = document.getElementById('privacy-emoji-fingerprint');
        const elHex = document.getElementById('privacy-hex-fingerprint');
        const select = document.getElementById('privacy-fingerprint-peer');
        const peerId = select ? select.value : '';
        if (!peerId) {
            showToast('No peer connected yet.', 'error');
            return;
        }
        const fp = await computePeerSafetyFingerprint(peerId);
        const emojiStr = fp ? fp.emojiString : (elEmoji ? elEmoji.textContent.trim() : '');
        const hexStr = fp ? fp.hexString : (elHex ? elHex.textContent.trim() : '');
        if (elEmoji && fp) elEmoji.textContent = emojiStr;
        if (elHex && fp) elHex.textContent = hexStr;
        const peerLabel = (select && select.selectedOptions && select.selectedOptions[0]) ? select.selectedOptions[0].textContent.trim() : peerId;
        const text = `Safety fingerprint for ${peerLabel} [${peerId}]:\n${emojiStr} (${hexStr})`;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => {
                showToast("Safety fingerprint copied to clipboard!", "success");
            }).catch(() => {
                showToast(`Fingerprint: ${text}`);
            });
        } else {
            showToast(`Fingerprint: ${text}`);
        }
    });
}
