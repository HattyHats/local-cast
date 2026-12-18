// =========================================================================
// Local-Cast Module: Cyber Jukebox (js/jukebox.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// --- CYBER JUKEBOX ---
const cyberJukebox = document.getElementById('cyber-jukebox');
const jukeboxPlayer = document.getElementById('jukebox-player');
const btnJukePlay = document.getElementById('btn-juke-play');
const btnJukePause = document.getElementById('btn-juke-pause');
const jukeTitle = document.getElementById('juke-title');
const jukeTime = document.getElementById('juke-time');
const btnJukeSync = document.getElementById('btn-juke-sync');
const btnCloseJukebox = document.getElementById('btn-close-jukebox');

let isJukeboxActive = false;
let currentJukeboxFileId = null;

function formatTime(secs) {
    const min = Math.floor(secs / 60);
    const sec = Math.floor(secs % 60).toString().padStart(2, '0');
    return min + ':' + sec;
}

if (jukeboxPlayer) {
    jukeboxPlayer.addEventListener('timeupdate', () => {
        jukeTime.innerText = formatTime(jukeboxPlayer.currentTime) + ' / ' + (isNaN(jukeboxPlayer.duration) ? '0:00' : formatTime(jukeboxPlayer.duration));
    });

    jukeboxPlayer.addEventListener('ended', () => {
        btnJukePlay.classList.remove('hidden');
        btnJukePause.classList.add('hidden');
    });
}

let activeJukeboxObjectUrl = null;
let activeJukeboxDownloader = null;

function stopJukeboxPlayback() {
    if (activeJukeboxDownloader) {
        const fid = activeJukeboxDownloader.fileId;
        try { activeJukeboxDownloader.abort(); } catch (e) {}
        if (activeSwarmDownloads.get(fid) === activeJukeboxDownloader) activeSwarmDownloads.delete(fid);
        activeJukeboxDownloader = null;
    }
    if (cyberJukebox) cyberJukebox.classList.add('hidden');
    if (jukeboxPlayer) {
        try { jukeboxPlayer.pause(); } catch (e) {}
        jukeboxPlayer.removeAttribute('src');
        try { jukeboxPlayer.load(); } catch (e) {}
    }
    if (activeJukeboxObjectUrl) {
        try { URL.revokeObjectURL(activeJukeboxObjectUrl); } catch (e) {}
        activeJukeboxObjectUrl = null;
    }
    isJukeboxActive = false;
    currentJukeboxFileId = null;
}

function loadJukeboxFile(file, objectUrl) {
    if (activeJukeboxObjectUrl && activeJukeboxObjectUrl !== objectUrl) {
        try { URL.revokeObjectURL(activeJukeboxObjectUrl); } catch (e) {}
    }
    activeJukeboxObjectUrl = objectUrl;
    isJukeboxActive = true;
    currentJukeboxFileId = file.id;
    jukeTitle.innerText = file.name;
    jukeboxPlayer.src = objectUrl;
    cyberJukebox.classList.remove('hidden');
}

if (btnJukePlay) {
    btnJukePlay.addEventListener('click', () => {
        jukeboxPlayer.play().catch(e => console.warn("Jukebox play error:", e));
        btnJukePlay.classList.add('hidden');
        btnJukePause.classList.remove('hidden');
        if (isHost) {
            broadcastJukebox('JUKEBOX_PLAY', currentJukeboxFileId, jukeboxPlayer.currentTime);
        }
    });
}

if (btnJukePause) {
    btnJukePause.addEventListener('click', () => {
        jukeboxPlayer.pause();
        btnJukePause.classList.add('hidden');
        btnJukePlay.classList.remove('hidden');
        if (isHost) {
            broadcastJukebox('JUKEBOX_PAUSE', currentJukeboxFileId, jukeboxPlayer.currentTime);
        }
    });
}

if (btnJukeSync) {
    btnJukeSync.addEventListener('click', () => {
        if (isHost) {
            broadcastJukebox('JUKEBOX_SYNC', currentJukeboxFileId, jukeboxPlayer.currentTime);
            printCli('Jukebox sync signal broadcasted.', 'var(--neon-green)');
        } else {
            if (hostConnection && hostConnection.open) {
                hostConnection.send({ type: 'JUKEBOX_REQUEST_SYNC' });
            }
        }
    });
}

if (btnCloseJukebox) {
    btnCloseJukebox.addEventListener('click', () => {
        stopJukeboxPlayback();
    });
}

function broadcastJukebox(type, fileId, time) {
    const node = fileId ? vfs.findNode(fileId) : null;
    if (node && isNodeConcealed(node)) return;
    connections.forEach(c => {
        if (c.open && c.isAuthenticated && (!node || isNodeAuthorizedForConnection(node, c))) {
            safeSend(c, { type: type, fileId: fileId, time: time });
        }
    });
}

function hideContextMenu() {
    contextTargetId = null;
    if (typeof contextMenu !== 'undefined' && contextMenu) {
        closeContextMenu();
    }
}

function startGuestJukeboxTrack(fileId, seekTime = 0) {
    if (!fileId || isHost) return;
    const node = (typeof findClientNode === 'function') ? findClientNode(clientVFS, fileId) : null;
    if (!node) return;
    if (activeJukeboxDownloader) {
        const oldFid = activeJukeboxDownloader.fileId;
        try { activeJukeboxDownloader.abort(); } catch (e) {}
        if (activeSwarmDownloads.get(oldFid) === activeJukeboxDownloader) activeSwarmDownloads.delete(oldFid);
        activeJukeboxDownloader = null;
    }
    const totalChunks = Math.max(1, Math.ceil((node.size || 0) / CHUNK_SIZE));
    const dl = new SwarmDownloader({
        fileId: node.id,
        fileName: node.name,
        fileMime: node.mime || 'audio/mpeg',
        fileSize: node.size || 0,
        totalChunks,
        isSequential: true,
        onComplete: async (blob) => {
            if (activeSwarmDownloads.get(node.id) === dl) activeSwarmDownloads.delete(node.id);
            if (activeJukeboxDownloader === dl) activeJukeboxDownloader = null;
            if (dl.aborted) return;
            try {
                let finalBlob = blob;
                if (node.isEncrypted) {
                    let pass = null;
                    let cur = node.parent;
                    while (cur) {
                        if (clientUnlockedVaults && typeof clientUnlockedVaults[cur.id] === 'string' && clientUnlockedVaults[cur.id].length > 0) {
                            pass = clientUnlockedVaults[cur.id];
                            break;
                        }
                        cur = cur.parent;
                    }
                    if (!pass) {
                        showToast("Unlock the Vault folder to play encrypted Jukebox audio.", "warning");
                        return;
                    }
                    const buf = await blob.arrayBuffer();
                    const dec = await decryptFile(buf, pass, node.salt, node.iv);
                    finalBlob = new Blob([dec], { type: node.mime || 'audio/mpeg' });
                }
                if (dl.aborted) return;
                clearCachedTransfer(node.id, totalChunks);
                if (hostConnection && hostConnection.open && hasBurnPolicyInLineage(clientVFS, node.id)) {
                    hostConnection.send({ type: 'BURN_CONSUMED', fileId: node.id });
                }
                const url = URL.createObjectURL(finalBlob);
                loadJukeboxFile(node, url);
                if (seekTime > 0) {
                    jukeboxPlayer.currentTime = seekTime;
                }
                jukeboxPlayer.play().catch(e => console.warn("Guest Jukebox autoplay blocked:", e));
                if (btnJukePlay) btnJukePlay.classList.add('hidden');
                if (btnJukePause) btnJukePause.classList.remove('hidden');
            } catch (err) {
                console.warn("Guest Jukebox playback error:", err);
            }
        },
        onError: () => {
            if (activeSwarmDownloads.get(node.id) === dl) activeSwarmDownloads.delete(node.id);
            if (activeJukeboxDownloader === dl) activeJukeboxDownloader = null;
        }
    });
    activeJukeboxDownloader = dl;
    activeSwarmDownloads.set(node.id, dl);
    dl.start();
}

// Right click integration
async function handleJukeboxContext(fileId) {
    const file = isHost ? vfs.findNode(fileId) : (typeof findClientNode === 'function' ? findClientNode(clientVFS, fileId) : null);
    if (!file) {
        await cyberAlert("File not found in Virtual File System.", "FILE ERROR", true);
        return;
    }
    const isAudio = file.name.match(/\.(mp3|wav|ogg|m4a|flac|aac)$/i) || (file.mime && file.mime.startsWith('audio/'));
    if (!isAudio) {
        await cyberAlert("Not a supported audio file. Name: " + file.name + ", Mime: " + file.mime, "AUDIO FORMAT NOTICE");
        return;
    }
    
    // Fetch file blob using getDecryptedFileObj to handle encryption, native handles, or memory blobs
    if (isHost) {
        try {
            const fileBlob = await getDecryptedFileObj(file);
            if (fileBlob) {
                const url = URL.createObjectURL(fileBlob);
                loadJukeboxFile(file, url);
                jukeboxPlayer.play().catch(e => console.warn("Jukebox play error:", e));
                btnJukePlay.classList.add('hidden');
                btnJukePause.classList.remove('hidden');
                broadcastJukebox('JUKEBOX_PLAY', file.id, 0);
            }
        } catch (err) {
            await cyberAlert("Failed to read audio file: " + err, "JUKEBOX ERROR", true);
        }
    } else {
        startGuestJukeboxTrack(file.id, 0);
    }
    
    hideContextMenu();
}

// Add 'Play in Jukebox' to context menu
const contextMenuActions = document.getElementById('context-menu');
if (contextMenuActions) {
    const playBtn = document.createElement('div');
    playBtn.className = 'context-item';
    playBtn.id = 'ctx-juke';
    playBtn.setAttribute('role', 'menuitem');
    playBtn.tabIndex = -1;
    playBtn.innerHTML = '<span style="color:var(--neon-pink);">▶</span> Play in Jukebox';
    contextMenuActions.appendChild(playBtn);
    
    playBtn.addEventListener('click', () => {
        if (contextTargetId) handleJukeboxContext(contextTargetId);
    });
}
