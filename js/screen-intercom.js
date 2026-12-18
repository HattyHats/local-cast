// =========================================================================
// Local-Cast Module: Screen Sharing & P2P Intercom (js/screen-intercom.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// --- LOW-LATENCY P2P SCREEN SHARING LOGIC ---
const screenshareModal = document.getElementById('screenshare-modal');
const screenshareVideo = document.getElementById('screenshare-video');
const screenshareSharerBadge = document.getElementById('screenshare-sharer-badge');
const btnScreensharePip = document.getElementById('btn-screenshare-pip');
const btnScreenshareFullscreen = document.getElementById('btn-screenshare-fullscreen');
const btnScreenshareStop = document.getElementById('btn-screenshare-stop');
const btnCloseScreenshare = document.getElementById('btn-close-screenshare');

const btnScreenshareHeader = document.getElementById('btn-screenshare-header');
const btnScreenshareHost = document.getElementById('btn-screenshare-host');
const btnScreenshareClient = document.getElementById('btn-screenshare-client');

let localScreenStream = null;
let activeScreenCalls = {};
let isScreenSharing = false;
let currentScreenSharerId = null;

function optimizeScreenShareCall(call) {
    if (!call) return;
    const applyOptimization = async () => {
        try {
            const pc = call.peerConnection;
            if (!pc || typeof pc.getSenders !== 'function') return;
            const senders = pc.getSenders();
            for (const sender of senders) {
                if (sender && sender.track && sender.track.kind === 'video') {
                    const params = sender.getParameters ? sender.getParameters() : null;
                    if (params) {
                        if (!params.encodings || params.encodings.length === 0) {
                            params.encodings = [{}];
                        }
                        params.encodings[0].maxBitrate = 1800000; // 1.8 Mbps cap: prevents multi-peer bandwidth saturation
                        params.encodings[0].maxFramerate = 30;
                        if ('degradationPreference' in params) {
                            params.degradationPreference = 'maintain-resolution';
                        }
                        try {
                            await sender.setParameters(params);
                        } catch(e) {}
                    }
                }
            }
        } catch (e) {
            console.debug("Screen share sender tuning deferred:", e);
        }
    };

    if (call.peerConnection) {
        applyOptimization();
        try {
            call.peerConnection.addEventListener('connectionstatechange', applyOptimization);
        } catch(e) {}
    }
    setTimeout(applyOptimization, 400);
    setTimeout(applyOptimization, 1200);
    setTimeout(applyOptimization, 2500);
}

async function startScreenSharing() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        await cyberAlert("Screen sharing is not supported by your current browser.", "NOT SUPPORTED");
        return;
    }

    try {
        localScreenStream = await navigator.mediaDevices.getDisplayMedia({
            video: {
                cursor: "always",
                width: { max: 1920 },
                height: { max: 1080 },
                frameRate: { ideal: 30, max: 30 }
            },
            audio: true
        });
    } catch (err) {
        if (err.name !== 'NotAllowedError') {
            try {
                localScreenStream = await navigator.mediaDevices.getDisplayMedia({
                    video: {
                        cursor: "always",
                        width: { max: 1920 },
                        height: { max: 1080 },
                        frameRate: { ideal: 30, max: 30 }
                    },
                    audio: false
                });
            } catch (err2) {
                if (err2.name !== 'NotAllowedError') {
                    showToast("Screen share error: " + err2.message, "warning");
                }
                return;
            }
        } else {
            return;
        }
    }

    if (!localScreenStream) return;

    const vTrack = localScreenStream.getVideoTracks()[0];
    if (vTrack && 'contentHint' in vTrack) {
        vTrack.contentHint = 'detail';
    }

    isScreenSharing = true;
    if (vTrack) {
        vTrack.onended = () => stopScreenSharing();
    }

    openScreenShareViewer(localScreenStream, (typeof getMyAlias === 'function' ? getMyAlias() : 'You'), (typeof peer !== 'undefined' && peer) ? peer.id : 'self', true);

    if (typeof isHost !== 'undefined' && isHost) {
        connections.filter(c => c.open && c.isAuthenticated).forEach(c => {
            const call = peer.call(c.peer, localScreenStream, {
                metadata: { type: 'SCREEN_SHARE', sharerName: getMyAlias(), sharerId: peer.id }
            });
            if (call) {
                activeScreenCalls[c.peer] = call;
                optimizeScreenShareCall(call);
            }
            try { c.send({ type: 'SCREEN_SHARE_STARTED', sharerName: getMyAlias(), sharerId: peer.id }); } catch(e) {}
        });
    } else if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) {
        const call = peer.call(hostConnection.peer, localScreenStream, {
            metadata: { type: 'SCREEN_SHARE', sharerName: getMyAlias(), sharerId: peer.id }
        });
        if (call) {
            activeScreenCalls[hostConnection.peer] = call;
            optimizeScreenShareCall(call);
        }
        try { hostConnection.send({ type: 'SCREEN_SHARE_STARTED', sharerName: getMyAlias(), sharerId: peer.id }); } catch(e) {}
    }

    showToast("🖥️ Screen sharing live across swarm!", "success");
}

function stopScreenSharing() {
    if (localScreenStream) {
        localScreenStream.getTracks().forEach(t => t.stop());
        localScreenStream = null;
    }
    Object.values(activeScreenCalls).forEach(c => {
        try { c.close(); } catch(e) {}
    });
    activeScreenCalls = {};
    isScreenSharing = false;
    closeScreenShareViewer();

    if (typeof isHost !== 'undefined' && isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated) {
                safeSend(c, { type: 'SCREEN_SHARE_STOPPED' });
            }
        });
    } else if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) {
        safeSend(hostConnection, { type: 'SCREEN_SHARE_STOPPED' });
    }

    showToast("Screen sharing stopped.", "info");
}

function openScreenShareViewer(stream, sharerName, sharerId, isSelf = false) {
    if (!screenshareModal || !screenshareVideo) return;
    currentScreenSharerId = sharerId || null;
    screenshareModal.classList.remove('hidden');

    // Force muted & playsinline: Essential for 100% reliable autoplay across browsers
    screenshareVideo.muted = true;
    screenshareVideo.defaultMuted = true;
    screenshareVideo.playsInline = true;
    screenshareVideo.setAttribute('playsinline', '');
    screenshareVideo.setAttribute('webkit-playsinline', '');

    if (screenshareVideo.srcObject !== stream) {
        screenshareVideo.srcObject = stream;
    }

    const playOverlay = document.getElementById('screenshare-play-overlay');

    const tryPlay = () => {
        if (!screenshareVideo) return;
        const p = screenshareVideo.play();
        if (p !== undefined) {
            p.then(() => {
                if (playOverlay) playOverlay.classList.add('hidden');
            }).catch(err => {
                console.warn("Screen share autoplay deferred:", err);
                if (playOverlay) playOverlay.classList.remove('hidden');
            });
        }
    };

    tryPlay();
    screenshareVideo.onloadedmetadata = () => tryPlay();
    screenshareVideo.oncanplay = () => tryPlay();

    if (stream) {
        stream.getTracks().forEach(t => {
            t.enabled = true;
            t.onunmute = () => tryPlay();
        });
        stream.onaddtrack = () => tryPlay();
    }

    if (screenshareSharerBadge) {
        screenshareSharerBadge.textContent = isSelf ? "PRESENTING (YOU)" : `LIVE // ${sharerName}`;
    }
    if (btnScreenshareStop) {
        if (isSelf) btnScreenshareStop.classList.remove('hidden');
        else btnScreenshareStop.classList.add('hidden');
    }
    const audioBtn = document.getElementById('btn-screenshare-audio-toggle');
    if (audioBtn) {
        audioBtn.classList.toggle('hidden', !!isSelf);
        audioBtn.textContent = '🔇 UNMUTE';
        audioBtn.style.color = '';
    }
}

function closeScreenShareViewer(clearSharer = true) {
    if (clearSharer) currentScreenSharerId = null;
    if (screenshareModal) screenshareModal.classList.add('hidden');
    if (screenshareVideo) {
        if (document.pictureInPictureElement === screenshareVideo && document.exitPictureInPicture) {
            document.exitPictureInPicture().catch(() => {});
        }
        screenshareVideo.onloadedmetadata = null;
        screenshareVideo.oncanplay = null;
        if (screenshareVideo.srcObject) {
            try {
                screenshareVideo.srcObject.onaddtrack = null;
                screenshareVideo.srcObject.getTracks().forEach(t => { t.onunmute = null; });
            } catch (e) {}
        }
        screenshareVideo.pause();
        screenshareVideo.srcObject = null;
    }
    const playOverlay = document.getElementById('screenshare-play-overlay');
    if (playOverlay) playOverlay.classList.add('hidden');
}

const btnScreenshareAudioToggle = document.getElementById('btn-screenshare-audio-toggle');
if (btnScreenshareAudioToggle) {
    btnScreenshareAudioToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!screenshareVideo) return;
        screenshareVideo.muted = !screenshareVideo.muted;
        if (screenshareVideo.muted) {
            btnScreenshareAudioToggle.textContent = '🔇 UNMUTE';
            btnScreenshareAudioToggle.style.color = '';
        } else {
            btnScreenshareAudioToggle.textContent = '🔊 AUDIO ON';
            btnScreenshareAudioToggle.style.color = 'var(--neon-green)';
            screenshareVideo.play().catch(() => {});
        }
    });
}

const screenshareVideoWrapper = document.getElementById('screenshare-video-wrapper');
if (screenshareVideoWrapper) {
    screenshareVideoWrapper.addEventListener('click', () => {
        if (screenshareVideo) {
            screenshareVideo.play().then(() => {
                const playOverlay = document.getElementById('screenshare-play-overlay');
                if (playOverlay) playOverlay.classList.add('hidden');
            }).catch(() => {});
        }
    });
}

if (btnScreenshareHeader) btnScreenshareHeader.addEventListener('click', () => {
    if (isScreenSharing) openScreenShareViewer(localScreenStream, "You (Presenting)", (peer && peer.id) ? peer.id : 'self', true);
    else startScreenSharing();
});
if (btnScreenshareHost) btnScreenshareHost.addEventListener('click', () => {
    if (isScreenSharing) openScreenShareViewer(localScreenStream, "You (Presenting)", (peer && peer.id) ? peer.id : 'self', true);
    else startScreenSharing();
});
if (btnScreenshareClient) btnScreenshareClient.addEventListener('click', () => {
    if (isScreenSharing) openScreenShareViewer(localScreenStream, "You (Presenting)", (peer && peer.id) ? peer.id : 'self', true);
    else startScreenSharing();
});
if (btnScreenshareStop) btnScreenshareStop.addEventListener('click', stopScreenSharing);
if (btnCloseScreenshare) btnCloseScreenshare.addEventListener('click', () => {
    closeScreenShareViewer(!isHost || isScreenSharing);
});

if (btnScreenshareFullscreen) {
    btnScreenshareFullscreen.addEventListener('click', () => {
        if (!screenshareVideo) return;
        if (screenshareVideo.requestFullscreen) screenshareVideo.requestFullscreen();
        else if (screenshareVideo.webkitRequestFullscreen) screenshareVideo.webkitRequestFullscreen();
    });
}
if (btnScreensharePip) {
    btnScreensharePip.addEventListener('click', async () => {
        if (!screenshareVideo) return;
        try {
            if (document.pictureInPictureElement) await document.exitPictureInPicture();
            else if (screenshareVideo.requestPictureInPicture) await screenshareVideo.requestPictureInPicture();
        } catch(e) {
            console.log("PIP error:", e);
        }
    });
}


// --- INTERCOM LOGIC ---
const btnIntercom = document.getElementById('btn-intercom');
let localAudioStream = null;
let inIntercom = false;
let activeCalls = {};
let intercomUsers = new Set();

function playAudioStream(stream, peerId) {
    let audio = document.getElementById(`audio-${peerId}`);
    if (audio) {
        audio.srcObject = stream;
        audio.play().catch(e => console.log('Intercom audio autoplay prevented:', e));
        return;
    }
    audio = document.createElement('audio');
    audio.srcObject = stream;
    audio.autoplay = true;
    audio.id = `audio-${peerId}`;
    document.body.appendChild(audio);
    audio.play().catch(e => console.log('Intercom audio autoplay prevented:', e));
}

function cleanupAudio(peerId) {
    const audio = document.getElementById(`audio-${peerId}`);
    if (audio) {
        try {
            audio.pause();
            audio.srcObject = null;
        } catch(e) {}
        audio.remove();
    }
    if (activeCalls[peerId]) {
        activeCalls[peerId].close();
        delete activeCalls[peerId];
    }
}

let intercomBusy = false;
if (btnIntercom) {
    btnIntercom.addEventListener('click', async () => {
        if (intercomBusy) return;
        intercomBusy = true;
        try {
            if (!inIntercom) {
                try {
                    localAudioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    inIntercom = true;
                    btnIntercom.style.color = 'var(--neon-green)';
                    btnIntercom.style.borderColor = 'var(--neon-green)';

                    if (isHost) {
                        intercomUsers.add(peer.id);
                        intercomUsers.forEach(id => {
                            if (id !== peer.id && inIntercom) {
                                const call = peer.call(id, localAudioStream, { metadata: { type: 'INTERCOM' } });
                                call.on('stream', (remoteStream) => playAudioStream(remoteStream, id));
                                call.on('close', () => cleanupAudio(id));
                                activeCalls[id] = call;
                            }
                        });
                    } else if (hostConnection && hostConnection.open) {
                        hostConnection.send({ type: 'INTERCOM_JOIN', peerId: peer.id });
                    }
                } catch(e) {
                    await cyberAlert("Microphone access denied or not available.", "AUDIO PERMISSION ERROR", true);
                }
            } else {
                inIntercom = false;
                btnIntercom.style.color = '';
                btnIntercom.style.borderColor = '';
                if (localAudioStream) {
                    localAudioStream.getTracks().forEach(t => t.stop());
                    localAudioStream = null;
                }
                Object.keys(activeCalls).forEach(id => cleanupAudio(id));
                if (isHost) {
                    intercomUsers.delete(peer.id);
                } else if (hostConnection && hostConnection.open) {
                    hostConnection.send({ type: 'INTERCOM_LEAVE', peerId: peer.id });
                }
            }
        } finally {
            intercomBusy = false;
        }
    });
}

const btnInfo = document.getElementById('btn-info');
const infoModal = document.getElementById('info-modal');
const btnCloseInfo = document.getElementById('btn-close-info');

if (btnInfo) {
    btnInfo.addEventListener('click', () => {
        infoModal.classList.remove('hidden');
    });
}
if (btnCloseInfo) {
    btnCloseInfo.addEventListener('click', () => {
        infoModal.classList.add('hidden');
    });
}
