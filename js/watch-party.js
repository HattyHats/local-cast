// =========================================================================
// Local-Cast Module: P2P Watch Party Theater (js/watch-party.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// =========================================================================
// FEATURE 2: P2P WATCH PARTY (SYNCHRONIZED MEDIA THEATER & LIVE REACTIONS)
// =========================================================================

const ctxWatchParty = document.getElementById('ctx-watch-party');
const btnWatchPartyToggle = document.getElementById('btn-watch-party-toggle');
const watchPartyBar = document.getElementById('watch-party-bar');
const watchPartySyncStatus = document.getElementById('watch-party-sync-status');
const btnWpResync = document.getElementById('btn-wp-resync');
const watchPartyReactionsLayer = document.getElementById('watch-party-reactions-layer');
const watchPartyEmojiBar = document.getElementById('watch-party-emoji-bar');

let isWatchPartyActive = false;
let watchPartyFileId = null;
let _wpSuppressEvents = false;
let _wpSuppressTimer = null;
let pendingWatchPartySync = null;

function setWatchPartyUIActive(active, statusText = 'Synced across swarm') {
    isWatchPartyActive = !!active;
    if (watchPartyBar) watchPartyBar.classList.toggle('hidden', !active);
    if (watchPartyEmojiBar) watchPartyEmojiBar.classList.toggle('hidden', !active);
    if (watchPartySyncStatus && statusText) watchPartySyncStatus.textContent = statusText;
    if (btnWatchPartyToggle) {
        btnWatchPartyToggle.innerHTML = active ? '<span>🍿 PARTY LIVE</span>' : '<span>🍿 WATCH PARTY</span>';
        btnWatchPartyToggle.style.background = active ? 'rgba(255, 0, 127, 0.3)' : 'rgba(255, 0, 127, 0.14)';
        btnWatchPartyToggle.style.boxShadow = active ? '0 0 14px rgba(255, 0, 127, 0.5)' : 'none';
    }
}

function getActiveMediaPlayerElement() {
    if (!mediaContainer) return null;
    return mediaContainer.querySelector('video, audio');
}

function broadcastWatchPartyPacket(packet) {
    if (isHost) {
        const wpNode = (packet && packet.fileId && typeof vfs !== 'undefined' && vfs)
            ? vfs.findNode(packet.fileId)
            : null;
        connections.forEach(c => {
            if (c.open && c.isAuthenticated && (!wpNode || isNodeAuthorizedForConnection(wpNode, c))) {
                safeSend(c, packet);
            }
        });
    } else if (hostConnection && hostConnection.open) {
        safeSend(hostConnection, packet);
    }
}

function bindWatchPartyMediaEvents(mediaEl) {
    if (!mediaEl || mediaEl._wpBound) return;
    mediaEl._wpBound = true;

    const sendSyncState = (action) => {
        if (!isWatchPartyActive || _wpSuppressEvents || !watchPartyFileId) return;
        const senderName = (typeof getMyAlias === 'function') ? getMyAlias() : (isHost ? 'Host' : guestAlias);
        broadcastWatchPartyPacket({
            type: 'WATCH_PARTY_SYNC',
            fileId: watchPartyFileId,
            action,
            currentTime: mediaEl.currentTime || 0,
            paused: mediaEl.paused,
            playbackRate: mediaEl.playbackRate || 1,
            sender: senderName
        });
        if (watchPartySyncStatus) {
            watchPartySyncStatus.textContent = `You ${action} @ ${ formatDurationTime(mediaEl.currentTime || 0) }`;
        }
    };

    mediaEl.addEventListener('play', () => sendSyncState('played'));
    mediaEl.addEventListener('pause', () => sendSyncState('paused'));
    mediaEl.addEventListener('seeked', () => sendSyncState('seeked'));
    mediaEl.addEventListener('ratechange', () => sendSyncState('changed speed'));
}

function formatDurationTime(seconds) {
    const s = Math.max(0, Math.floor(seconds || 0));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function applyPendingWatchPartyState(mediaEl) {
    if (!mediaEl || !pendingWatchPartySync) return;
    const st = pendingWatchPartySync;
    pendingWatchPartySync = null;
    _wpSuppressEvents = true;
    if (_wpSuppressTimer) clearTimeout(_wpSuppressTimer);
    try {
        if (typeof st.currentTime === 'number' && !isNaN(st.currentTime)) {
            mediaEl.currentTime = st.currentTime;
        }
        if (typeof st.playbackRate === 'number') {
            mediaEl.playbackRate = st.playbackRate;
        }
        if (st.paused) {
            mediaEl.pause();
        } else {
            mediaEl.play().catch(e => console.log("Watch Party autoplay awaiting user interaction:", e));
        }
    } catch (e) {}
    _wpSuppressTimer = setTimeout(() => { _wpSuppressEvents = false; }, 350);
}

async function startWatchPartyForNode(node) {
    if (!node || node.type !== 'file') return;
    // A Watch Party broadcasts the filename and streams the bytes to every peer,
    // so a Dead Drop file cannot be shared this way.
    if (isNodeConcealed(node)) {
        showToast('Watch Party is unavailable for Dead Drop files.');
        return;
    }
    watchPartyFileId = node.id;
    currentMediaNodeMeta = { id: node.id, name: node.name, mime: node.mime, size: node.size };

    if (isHost) {
        try {
            const decryptedObj = await getDecryptedFileObj(node);
            revokeActiveMediaModalUrls();
            const url = URL.createObjectURL(decryptedObj);
            mediaModal.classList.remove('hidden');
            mediaTitle.innerText = node.name;
            mediaContainer.innerHTML = '';
            const bufferContainer = document.getElementById('stream-buffer-container');
            if (bufferContainer) bufferContainer.classList.add('hidden');
            if (btnDownloadMedia) {
                btnDownloadMedia.href = url;
                btnDownloadMedia.download = node.name;
                btnDownloadMedia.style.display = 'block';
            }
            const lowerName = (node.name || '').toLowerCase();
            if ((node.mime && node.mime.startsWith('video/')) || /\.(mp4|webm|ogg|mov|mkv)$/i.test(lowerName)) {
                mediaContainer.innerHTML = `<video id="active-stream-media" src="${url}" controls autoplay playsinline style="width:100%; max-height:70vh; display:block; background:#000;"></video>`;
            } else {
                mediaContainer.innerHTML = `<div style="padding: 2rem; text-align: center;"><div style="font-family: var(--font-mono); color: #ff007f; margin-bottom: 1rem;">🍿 P2P WATCH PARTY AUDIO</div><audio id="active-stream-media" src="${url}" controls autoplay style="width:100%;"></audio></div>`;
            }
            const mediaEl = getActiveMediaPlayerElement();
            if (mediaEl) bindWatchPartyMediaEvents(mediaEl);
        } catch (e) {
            cyberAlert("Failed to open media for Watch Party: " + e.message, "WATCH PARTY ERROR", true);
            return;
        }
    } else {
        await startMediaStream(node.id, node.name, node.mime || 'video/mp4', node.size || 0);
    }

    setWatchPartyUIActive(true, 'Broadcasting Watch Party to swarm...');
    const senderName = (typeof getMyAlias === 'function') ? getMyAlias() : (isHost ? 'Host' : guestAlias);
    const mediaEl = getActiveMediaPlayerElement();
    broadcastWatchPartyPacket({
        type: 'WATCH_PARTY_START',
        fileId: node.id,
        fileName: node.name,
        fileMime: node.mime || 'video/mp4',
        fileSize: node.size || 0,
        currentTime: mediaEl ? (mediaEl.currentTime || 0) : 0,
        paused: mediaEl ? mediaEl.paused : false,
        playbackRate: mediaEl ? (mediaEl.playbackRate || 1) : 1,
        starterName: senderName
    });
    showToast(`🍿 Watch Party started for "${node.name}"!`, 'success');
}

function spawnWatchPartyReaction(emoji, senderName) {
    if (!watchPartyReactionsLayer) return;
    const el = document.createElement('div');
    el.className = 'wp-floating-emoji';
    const leftPct = 12 + Math.floor(Math.random() * 76);
    el.style.left = `${leftPct}%`;
    const glyphSpan = document.createElement('span');
    glyphSpan.className = 'wp-emoji-glyph';
    glyphSpan.textContent = String(emoji || '🍿').slice(0, 8);
    const senderSpan = document.createElement('span');
    senderSpan.className = 'wp-emoji-sender';
    senderSpan.textContent = String(senderName || 'Peer').slice(0, 32);
    el.appendChild(glyphSpan);
    el.appendChild(senderSpan);
    watchPartyReactionsLayer.appendChild(el);
    setTimeout(() => {
        if (el.parentNode) el.parentNode.removeChild(el);
    }, 2700);
}

async function handleIncomingWatchPartyMessage(data, conn = null) {
    if (!data) return;
    // A guest may only start/sync a party for a file it is authorized to read.
    // The host must enforce this before decrypting or announcing the filename.
    if (isHost && conn && (data.type === 'WATCH_PARTY_START' || data.type === 'WATCH_PARTY_SYNC')) {
        const targetId = data.fileId || watchPartyFileId;
        const requestedNode = targetId ? vfs.findNode(targetId) : null;
        if (!requestedNode || requestedNode.type !== 'file' || !isNodeAuthorizedForConnection(requestedNode, conn)) {
            if (data.type === 'WATCH_PARTY_START') {
                showToast('Watch Party denied: file is locked or unauthorized.', 'warning');
            }
            return;
        }
    }
    if (data.type === 'WATCH_PARTY_REACT') {
        if (!mediaModal.classList.contains('hidden')) {
            spawnWatchPartyReaction(data.emoji || '🍿', data.sender || 'Peer');
        }
        return;
    }

    if (data.type === 'WATCH_PARTY_START') {
        const starter = data.starterName || 'Peer';
        const fileName = data.fileName || 'Media Stream';
        showToast(`🍿 ${starter} started a Watch Party: "${fileName}"!`, 'info');

        const alreadyWatchingSame = !mediaModal.classList.contains('hidden') && watchPartyFileId === data.fileId;
        if (!alreadyWatchingSame) {
            const join = await cyberConfirm(`🍿 ${starter} invited the swarm to a synchronized Watch Party for "${fileName}". Join theater now?`, 'P2P WATCH PARTY');
            if (!join) return;
        }

        watchPartyFileId = data.fileId;
        pendingWatchPartySync = {
            currentTime: data.currentTime || 0,
            paused: !!data.paused,
            playbackRate: data.playbackRate || 1
        };
        setWatchPartyUIActive(true, `Synced with ${starter}`);

        if (isHost) {
            const node = vfs.findNode(data.fileId);
            if (node && node.type === 'file' && isNodeAuthorizedForConnection(node, conn)) {
                try {
                    const decryptedObj = await getDecryptedFileObj(node);
                    revokeActiveMediaModalUrls();
                    const url = URL.createObjectURL(decryptedObj);
                    currentMediaNodeMeta = { id: node.id, name: node.name, mime: node.mime, size: node.size };
                    mediaModal.classList.remove('hidden');
                    mediaTitle.innerText = node.name;
                    mediaContainer.innerHTML = '';
                    const bufferContainer = document.getElementById('stream-buffer-container');
                    if (bufferContainer) bufferContainer.classList.add('hidden');
                    if (btnDownloadMedia) {
                        btnDownloadMedia.href = url;
                        btnDownloadMedia.download = node.name;
                        btnDownloadMedia.style.display = 'block';
                    }
                    const lowerName = (node.name || '').toLowerCase();
                    if ((node.mime && node.mime.startsWith('video/')) || /\.(mp4|webm|ogg|mov|mkv)$/i.test(lowerName)) {
                        mediaContainer.innerHTML = `<video id="active-stream-media" src="${url}" controls autoplay playsinline style="width:100%; max-height:70vh; display:block; background:#000;"></video>`;
                    } else {
                        mediaContainer.innerHTML = `<div style="padding: 2rem; text-align: center;"><audio id="active-stream-media" src="${url}" controls autoplay style="width:100%;"></audio></div>`;
                    }
                    const mediaEl = getActiveMediaPlayerElement();
                    if (mediaEl) {
                        bindWatchPartyMediaEvents(mediaEl);
                        mediaEl.onloadedmetadata = () => applyPendingWatchPartyState(mediaEl);
                    }
                } catch (e) {
                    showToast('Watch Party could not open media: ' + e.message, 'error');
                }
            }
        } else {
            const wpFallbackNode = typeof findClientNode === 'function' ? findClientNode(clientVFS, data.fileId) : null;
            const resolvedWpSize = (typeof data.fileSize === 'number' && Number.isFinite(data.fileSize) && data.fileSize >= 0)
                ? data.fileSize
                : (wpFallbackNode && typeof wpFallbackNode.size === 'number' ? wpFallbackNode.size : undefined);
            await startMediaStream(
                data.fileId,
                data.fileName || (wpFallbackNode && wpFallbackNode.name) || 'Media Stream',
                data.fileMime || (wpFallbackNode && wpFallbackNode.mime) || 'video/mp4',
                resolvedWpSize
            );
            setWatchPartyUIActive(true, `Synced with ${starter}`);
        }
        return;
    }

    if (data.type === 'WATCH_PARTY_SYNC') {
        if (mediaModal.classList.contains('hidden')) return;
        if (watchPartyFileId && data.fileId && watchPartyFileId !== data.fileId) return;
        watchPartyFileId = data.fileId || watchPartyFileId;
        if (!isWatchPartyActive) setWatchPartyUIActive(true);

        const mediaEl = getActiveMediaPlayerElement();
        if (!mediaEl) {
            pendingWatchPartySync = data;
            return;
        }
        bindWatchPartyMediaEvents(mediaEl);
        _wpSuppressEvents = true;
        if (_wpSuppressTimer) clearTimeout(_wpSuppressTimer);

        try {
            if (typeof data.currentTime === 'number' && Math.abs((mediaEl.currentTime || 0) - data.currentTime) > 0.65) {
                mediaEl.currentTime = data.currentTime;
            }
            if (typeof data.playbackRate === 'number' && mediaEl.playbackRate !== data.playbackRate) {
                mediaEl.playbackRate = data.playbackRate;
            }
            if (data.paused && !mediaEl.paused) {
                mediaEl.pause();
            } else if (!data.paused && mediaEl.paused) {
                mediaEl.play().catch(e => console.log("Watch Party sync play blocked by browser:", e));
            }
        } catch (e) {}

        if (watchPartySyncStatus) {
            watchPartySyncStatus.textContent = `${data.sender || 'Peer'} ${data.action || 'synced'} @ ${formatDurationTime(data.currentTime || 0)}`;
        }
        _wpSuppressTimer = setTimeout(() => { _wpSuppressEvents = false; }, 350);
    }
}

if (ctxWatchParty) {
    ctxWatchParty.addEventListener('click', async () => {
        closeContextMenu();
        if (!contextTargetId) return;
        const node = isHost ? vfs.findNode(contextTargetId) : findClientNode(clientVFS, contextTargetId);
        if (node && node.type === 'file') {
            await startWatchPartyForNode(node);
        }
    });
}

if (btnWatchPartyToggle) {
    btnWatchPartyToggle.addEventListener('click', () => {
        if (isWatchPartyActive) {
            setWatchPartyUIActive(false);
            showToast('Left Watch Party sync mode (playing locally).', 'info');
            return;
        }
        const mediaEl = getActiveMediaPlayerElement();
        if (mediaEl) bindWatchPartyMediaEvents(mediaEl);
        const nodeId = (currentMediaNodeMeta && currentMediaNodeMeta.id) || activePreviewFileId || 'live_media';
        const nodeName = (currentMediaNodeMeta && currentMediaNodeMeta.name) || (mediaTitle ? mediaTitle.innerText : 'Media');
        const nodeMime = (currentMediaNodeMeta && currentMediaNodeMeta.mime) || 'video/mp4';
        const nodeSize = (currentMediaNodeMeta && currentMediaNodeMeta.size) || 0;
        // Never broadcast a filename or stream that belongs to a Dead Drop.
        if (isHost) {
            const wpNode = vfs.findNode(nodeId);
            if (wpNode && isNodeConcealed(wpNode)) {
                showToast('Watch Party is unavailable for Dead Drop files.');
                return;
            }
        }
        watchPartyFileId = nodeId;
        setWatchPartyUIActive(true, 'Synced across swarm');
        const senderName = (typeof getMyAlias === 'function') ? getMyAlias() : (isHost ? 'Host' : guestAlias);
        broadcastWatchPartyPacket({
            type: 'WATCH_PARTY_START',
            fileId: nodeId,
            fileName: nodeName,
            fileMime: nodeMime,
            fileSize: nodeSize,
            currentTime: mediaEl ? (mediaEl.currentTime || 0) : 0,
            paused: mediaEl ? mediaEl.paused : false,
            playbackRate: mediaEl ? (mediaEl.playbackRate || 1) : 1,
            starterName: senderName
        });
        showToast('🍿 Watch Party broadcast sent to all peers!', 'success');
    });
}

if (btnWpResync) {
    btnWpResync.addEventListener('click', () => {
        const mediaEl = getActiveMediaPlayerElement();
        if (!mediaEl || !watchPartyFileId) return;
        const senderName = (typeof getMyAlias === 'function') ? getMyAlias() : (isHost ? 'Host' : guestAlias);
        broadcastWatchPartyPacket({
            type: 'WATCH_PARTY_SYNC',
            fileId: watchPartyFileId,
            action: 'force-synced',
            currentTime: mediaEl.currentTime || 0,
            paused: mediaEl.paused,
            playbackRate: mediaEl.playbackRate || 1,
            sender: senderName
        });
        showToast('⚡ Broadcasted current playback timestamp to all peers!', 'info');
    });
}

document.querySelectorAll('.wp-emoji-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const emoji = btn.getAttribute('data-emoji') || '🍿';
        const senderName = (typeof getMyAlias === 'function') ? getMyAlias() : (isHost ? 'Host' : guestAlias);
        spawnWatchPartyReaction(emoji, senderName);
        broadcastWatchPartyPacket({
            type: 'WATCH_PARTY_REACT',
            emoji,
            sender: senderName
        });
    });
});
