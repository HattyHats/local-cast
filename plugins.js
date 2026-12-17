// --- PLUGINS: 3D Cyberspace, Swarm Emulation, AirGap Offline ---

// 1. QR room invite (requires the PeerJS signaling broker for the initial handshake)
const btnAirgap = document.getElementById('btn-airgap');
const airgapModal = document.getElementById('airgap-modal');
const btnAirgapClose = document.getElementById('btn-airgap-close');
const btnAirgapGenerate = document.getElementById('btn-airgap-generate');
const btnAirgapScan = document.getElementById('btn-airgap-scan');
const airgapScannerContainer = document.getElementById('airgap-scanner-container');
const airgapQrDisplay = document.getElementById('airgap-qr-display');
let html5QrcodeScanner = null;

if (btnAirgap) {
    btnAirgap.addEventListener('click', () => {
        airgapModal.classList.remove('hidden');
    });

    if (btnAirgapClose) {
        btnAirgapClose.addEventListener('click', () => {
            if (airgapModal) airgapModal.classList.add('hidden');
            if (html5QrcodeScanner) {
                html5QrcodeScanner.clear().catch(() => {});
                html5QrcodeScanner = null;
            }
            if (airgapScannerContainer) {
                airgapScannerContainer.innerHTML = '';
                airgapScannerContainer.style.display = 'none';
            }
            if (airgapQrDisplay) {
                airgapQrDisplay.style.display = 'none';
                airgapQrDisplay.innerHTML = '';
            }
        });
    }

    if (btnAirgapGenerate) {
        btnAirgapGenerate.addEventListener('click', async () => {
            if (html5QrcodeScanner) { html5QrcodeScanner.clear().catch(() => {}); html5QrcodeScanner = null; }
            if (airgapScannerContainer) {
                airgapScannerContainer.innerHTML = '';
                airgapScannerContainer.style.display = 'none';
            }
            if (airgapQrDisplay) {
                airgapQrDisplay.style.display = 'block';
                airgapQrDisplay.innerHTML = '';
            }

            // Use the Host ID or current peer ID
            const myId = (typeof peer !== 'undefined' && peer) ? peer.id : '';
            if (!myId) {
                if (typeof showToast === 'function') showToast('Peer not ready!', 'error');
                return;
            }

            if (typeof QRCode === 'undefined' && window.LocalCastLazyLoader) {
                try {
                    await window.LocalCastLazyLoader.load('qrcode');
                } catch (err) {
                    return;
                }
            }
            if (typeof QRCode === 'undefined') {
                if (typeof showToast === 'function') showToast('QR library failed to load. Check connection and retry.', 'error');
                return;
            }
            const payload = JSON.stringify({ action: 'airgap_connect', peerId: myId });
            new QRCode(airgapQrDisplay, {
                text: payload,
                width: 250,
                height: 250,
                colorDark : "#000000",
                colorLight : "#ffffff",
                correctLevel : QRCode.CorrectLevel.L
            });
        });
    }

    if (btnAirgapScan) {
        btnAirgapScan.addEventListener('click', async () => {
            if (typeof Html5QrcodeScanner === 'undefined' && window.LocalCastLazyLoader) {
                if (typeof showToast === 'function') showToast('Loading QR scanner...');
                try {
                    await window.LocalCastLazyLoader.load('html5qrcode');
                } catch (err) {
                    return;
                }
            }
            if (typeof Html5QrcodeScanner === 'undefined') {
                if (typeof showToast === 'function') showToast('QR scanner library failed to load. Check connection and retry.', 'error');
                return;
            }
            if (airgapQrDisplay) {
                airgapQrDisplay.style.display = 'none';
                airgapQrDisplay.innerHTML = '';
            }
            if (airgapScannerContainer) airgapScannerContainer.style.display = 'block';
            if (!html5QrcodeScanner) {
                html5QrcodeScanner = new Html5QrcodeScanner("airgap-scanner-container", { fps: 10, qrbox: {width: 200, height: 200} }, false);
                html5QrcodeScanner.render((decodedText, decodedResult) => {
                    let targetPeerId = null;
                    try {
                        const data = JSON.parse(decodedText);
                        if (data && typeof data === 'object' && data.action === 'airgap_connect' && typeof data.peerId === 'string' && data.peerId.trim()) {
                            targetPeerId = data.peerId.trim();
                        }
                    } catch (e) {}
                    if (!targetPeerId) {
                        try {
                            const scannedUrl = new URL(decodedText, window.location.origin);
                            targetPeerId = scannedUrl.searchParams.get('room');
                        } catch (urlErr) {}
                    }
                    if (!targetPeerId && typeof decodedText === 'string') {
                        const candidate = decodedText.trim();
                        if (/^[a-zA-Z0-9_-]{3,40}$/.test(candidate)) {
                            targetPeerId = candidate;
                        }
                    }
                    if (targetPeerId) {
                        html5QrcodeScanner.clear().catch(() => {});
                        html5QrcodeScanner = null;
                        airgapModal.classList.add('hidden');
                        if (typeof setupClientPeer !== 'undefined') {
                            window.location.href = window.location.origin + window.location.pathname + '?room=' + encodeURIComponent(targetPeerId);
                        }
                    }
                }, (error) => {});
            }
        });
    }
}

// 2. Swarm Emulation (jsnes)
const emulatorContainer = document.getElementById('emulator-container');
const emulatorCanvas = document.getElementById('emulator-canvas');
const emulatorRomInput = document.getElementById('emulator-rom-input');
let nes, emuInterval, isEmulatorHost = false, isEmulating = false;
let emuKeyListenersAttached = false;
let hostEmuKeyListenersAttached = false;
let emuLocalStream = null;
let activeEmuCalls = [];

function isEmuKeyboardActive() {
    const arcadeModal = document.getElementById('arcade-modal');
    if (!emulatorContainer || emulatorContainer.classList.contains('hidden') || (arcadeModal && arcadeModal.classList.contains('hidden'))) return false;
    const active = document.activeElement;
    const tag = active ? active.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (active && active.isContentEditable)) return false;
    return true;
}

window.stopSwarmEmulator = function() {
    const wasHost = isEmulatorHost;
    isEmulating = false;
    isEmulatorHost = false;
    if (wasHost && typeof connections !== 'undefined' && Array.isArray(connections)) {
        connections.forEach(conn => {
            if (conn && conn.open) {
                try { conn.send({ type: 'EMULATOR_STOPPED' }); } catch (e) {}
            }
        });
    }
    if (emuInterval) {
        cancelAnimationFrame(emuInterval);
        emuInterval = null;
    }
    if (activeEmuCalls.length) {
        activeEmuCalls.forEach(c => { try { c.close(); } catch (e) {} });
        activeEmuCalls = [];
    }
    if (emuLocalStream) {
        emuLocalStream.getTracks().forEach(t => t.stop());
        emuLocalStream = null;
    }
    if (emulatorContainer) emulatorContainer.classList.add('hidden');
    if (emulatorCanvas) emulatorCanvas.style.display = 'block';
    if (emulatorRomInput) emulatorRomInput.value = '';
    const guestVid = document.getElementById('emu-guest-video');
    if (guestVid) {
        if (guestVid.srcObject) {
            guestVid.srcObject.getTracks().forEach(t => t.stop());
            guestVid.srcObject = null;
        }
        guestVid.remove();
    }
};

window.handleEmulatorStream = function(remoteStream) {
    isEmulatorHost = false;
    document.getElementById('arcade-lobby-modal').classList.add('hidden');
    const radarGuestModal = document.getElementById('radar-guest-modal');
    if (radarGuestModal) radarGuestModal.classList.add('hidden');
    document.getElementById('arcade-modal').classList.remove('hidden');
    document.getElementById('arcade-game-title').textContent = 'SWARM EMULATOR (GUEST)';
    const arcadeStatus = document.getElementById('arcade-status');
    if (arcadeStatus) arcadeStatus.textContent = 'PLAYER 2 READY // USE ARROWS + Z/X';
    const btnArcadeReset = document.getElementById('btn-arcade-reset');
    if (btnArcadeReset) btnArcadeReset.classList.add('hidden');
    if(document.getElementById('tic-tac-toe-board')) document.getElementById('tic-tac-toe-board').classList.add('hidden');
    if(document.getElementById('pong-canvas')) document.getElementById('pong-canvas').classList.add('hidden');
    if(document.getElementById('chess-board')) document.getElementById('chess-board').classList.add('hidden');
    
    emulatorContainer.classList.remove('hidden');
    
    let video = document.getElementById('emu-guest-video');
    if (!video) {
        video = document.createElement('video');
        video.id = 'emu-guest-video';
        video.autoplay = true;
        video.muted = true;
        video.playsInline = true;
        video.style.width = '512px';
        video.style.maxWidth = '100%';
        video.style.border = '2px solid #ff00ff';
        emulatorContainer.insertBefore(video, emulatorContainer.firstChild);
        emulatorCanvas.style.display = 'none';
    }
    video.srcObject = remoteStream;
    remoteStream.getTracks().forEach(track => {
        track.addEventListener('ended', () => {
            const currentVid = document.getElementById('emu-guest-video');
            if (!isEmulatorHost && currentVid && currentVid.srcObject === remoteStream) {
                clearGuestEmulatorView();
            }
        });
    });
    video.play().catch(e => console.warn("Emulator video play error:", e));

    // Guest sends inputs to Host
    if (!emuKeyListenersAttached) {
        emuKeyListenersAttached = true;
        document.addEventListener('keydown', (e) => {
            if (isEmulatorHost || !isEmuKeyboardActive()) return;
            const btn = mapKeyToNes(e.key);
            const targetConn = (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) ? hostConnection : (typeof connections !== 'undefined' ? connections[0] : null);
            if (btn !== null && targetConn && targetConn.open) {
                e.preventDefault();
                targetConn.send({ type: 'EMU_INPUT', event: 'down', button: btn });
            }
        });
        document.addEventListener('keyup', (e) => {
            if (isEmulatorHost || !isEmuKeyboardActive()) return;
            const btn = mapKeyToNes(e.key);
            const targetConn = (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) ? hostConnection : (typeof connections !== 'undefined' ? connections[0] : null);
            if (btn !== null && targetConn && targetConn.open) {
                e.preventDefault();
                targetConn.send({ type: 'EMU_INPUT', event: 'up', button: btn });
            }
        });
    }
};

function clearGuestEmulatorView() {
    const guestVid = document.getElementById('emu-guest-video');
    if (guestVid) {
        try {
            if (guestVid.srcObject) guestVid.srcObject.getTracks().forEach(t => t.stop());
            guestVid.pause();
            guestVid.srcObject = null;
        } catch (e) {}
        guestVid.remove();
    }
    if (emulatorContainer) emulatorContainer.classList.add('hidden');
    const arcadeModal = document.getElementById('arcade-modal');
    if (arcadeModal) arcadeModal.classList.add('hidden');
    if (typeof showToast === 'function') showToast('Emulator stream ended.', 'info');
}

window.handlePluginMessage = function(data) {
    if (data.type === 'EMULATOR_STOPPED') {
        if (!isEmulatorHost) clearGuestEmulatorView();
        return;
    }
    if (data.type === 'EMU_INPUT' && isEmulatorHost && nes) {
        if (!Number.isInteger(data.button) || data.button < 0 || data.button > 7) return;
        if (data.event === 'down') {
            nes.buttonDown(2, data.button); // Guest as Player 2
        } else if (data.event === 'up') {
            nes.buttonUp(2, data.button);
        }
    }
};

document.addEventListener('click', (e) => {
    if (e.target.closest('.btn-emulator-game')) {
        const btn = e.target.closest('.btn-emulator-game');
        if (btn.dataset.game === 'emulator') {
            document.getElementById('arcade-lobby-modal').classList.add('hidden');
            const radarGuestModal = document.getElementById('radar-guest-modal');
            if (radarGuestModal) radarGuestModal.classList.add('hidden');
            document.getElementById('arcade-modal').classList.remove('hidden');
            document.getElementById('arcade-game-title').textContent = 'SWARM EMULATOR';
            const arcadeStatus = document.getElementById('arcade-status');
            if (arcadeStatus) arcadeStatus.textContent = isHost ? 'SELECT A .NES ROM TO LAUNCH' : 'WAITING FOR HOST STREAM...';
            const btnArcadeReset = document.getElementById('btn-arcade-reset');
            if (btnArcadeReset) btnArcadeReset.classList.add('hidden');
            if(document.getElementById('tic-tac-toe-board')) document.getElementById('tic-tac-toe-board').classList.add('hidden');
            if(document.getElementById('pong-canvas')) document.getElementById('pong-canvas').classList.add('hidden');
            if(document.getElementById('chess-board')) document.getElementById('chess-board').classList.add('hidden');
            
            emulatorContainer.classList.remove('hidden');
            if (isHost) {
                if (emulatorCanvas) emulatorCanvas.style.display = 'block';
                emulatorRomInput.style.display = 'block';
                isEmulatorHost = true;
                
                if (!document.getElementById('emu-host-resync-btn')) {
                    const btnResync = document.createElement('button');
                    btnResync.id = 'emu-host-resync-btn';
                    btnResync.className = 'custom-btn';
                    btnResync.style.borderColor = '#00ffff';
                    btnResync.style.color = '#00ffff';
                    btnResync.style.marginTop = '10px';
                    btnResync.innerText = 'RE-SYNC LATE GUESTS';
                    btnResync.onclick = broadcastEmulatorStream;
                    emulatorContainer.appendChild(btnResync);
                }
            } else {
                emulatorRomInput.style.display = 'none';
                document.getElementById('arcade-game-title').textContent = 'WAITING FOR HOST TO START GAME';
            }
        }
    }
});

if (emulatorRomInput) {
    emulatorRomInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        emulatorRomInput.style.display = 'none';
        emulatorRomInput.blur(); // Remove focus so Space/Enter don't trigger it again
        const reader = new FileReader();
        reader.onload = async function(evt) {
            if (typeof jsnes === 'undefined' && window.LocalCastLazyLoader) {
                if (typeof showToast === 'function') showToast('Loading NES emulator engine...');
                try {
                    await window.LocalCastLazyLoader.load('jsnes');
                } catch (err) {
                    emulatorRomInput.style.display = 'block';
                    emulatorRomInput.value = '';
                    return;
                }
            }
            const started = initEmulator(evt.target.result);
            if (!started) {
                emulatorRomInput.style.display = 'block';
                emulatorRomInput.value = '';
                return;
            }
            setTimeout(() => {
                if (isEmulating && isEmulatorHost) broadcastEmulatorStream();
            }, 500); // Give canvas time to draw first frame
        };
        reader.readAsBinaryString(file);
    });
}

function initEmulator(romBinaryData) {
    if (emuInterval) {
        cancelAnimationFrame(emuInterval);
        emuInterval = null;
    }
    const ctx = emulatorCanvas.getContext('2d');
    const imageData = ctx.createImageData(256, 240);
    const buf = new ArrayBuffer(imageData.data.length);
    const buf8 = new Uint8ClampedArray(buf);
    const buf32 = new Uint32Array(buf);
    
    if (typeof jsnes === 'undefined') {
        if (typeof showToast === 'function') showToast('jsnes library not loaded!', 'error');
        return false;
    }

    nes = new jsnes.NES({
        onFrame: function(frameBuffer) {
            for (let i = 0; i < 61440; i++) {
                buf32[i] = 0xFF000000 | frameBuffer[i];
            }
            imageData.data.set(buf8);
            ctx.putImageData(imageData, 0, 0);
        },
        onAudioSample: function(left, right) { }
    });

    try {
        nes.loadROM(romBinaryData);
    } catch (romErr) {
        nes = null;
        isEmulating = false;
        if (typeof showToast === 'function') showToast('Invalid or unsupported .nes ROM file.', 'error');
        return false;
    }
    isEmulating = true;

    let lastTime = 0;
    const fpsInterval = 1000 / 60; // NES strict 60 FPS

    function frameLoop(timestamp) {
        if (!isEmulating || !nes || !emulatorContainer || emulatorContainer.classList.contains('hidden')) {
            emuInterval = null;
            return;
        }
        emuInterval = requestAnimationFrame(frameLoop);

        if (!lastTime) lastTime = timestamp;
        const elapsed = timestamp - lastTime;

        // Only draw a frame if enough time has passed (syncs 60fps on 60hz/120hz/144hz monitors)
        if (elapsed >= fpsInterval - 0.5) {
            // Adjust lastTime to account for slight delays
            lastTime = timestamp - (elapsed % fpsInterval);
            nes.frame();
        }
    }
    emuInterval = requestAnimationFrame(frameLoop);

    // Host listens to its own keys (attach once)
    if (!hostEmuKeyListenersAttached) {
        hostEmuKeyListenersAttached = true;
        document.addEventListener('keydown', (e) => {
            if (!isEmulatorHost || !isEmulating || !nes || !isEmuKeyboardActive()) return;
            const btn = mapKeyToNes(e.key);
            if (btn !== null) {
                e.preventDefault();
                nes.buttonDown(1, btn);
            }
        });
        document.addEventListener('keyup', (e) => {
            if (!isEmulatorHost || !isEmulating || !nes || !isEmuKeyboardActive()) return;
            const btn = mapKeyToNes(e.key);
            if (btn !== null) {
                e.preventDefault();
                nes.buttonUp(1, btn);
            }
        });
    }
    return true;
}
window.startHostEmulator = initEmulator;

function mapKeyToNes(key) {
    if (typeof jsnes === 'undefined' || !jsnes.Controller) return null;
    switch (key.toLowerCase()) {
        case 'arrowup':
        case 'w': return jsnes.Controller.BUTTON_UP;
        case 'arrowdown':
        case 's': return jsnes.Controller.BUTTON_DOWN;
        case 'arrowleft':
        case 'a': return jsnes.Controller.BUTTON_LEFT;
        case 'arrowright':
        case 'd': return jsnes.Controller.BUTTON_RIGHT;
        case 'z': 
        case 'j':
        case ' ': return jsnes.Controller.BUTTON_A;
        case 'x': 
        case 'k':
        case 'control':
        case 'alt': return jsnes.Controller.BUTTON_B;
        case 'enter': return jsnes.Controller.BUTTON_START;
        case 'shift': return jsnes.Controller.BUTTON_SELECT;
        default: return null;
    }
}

function broadcastEmulatorStream() {
    if (!isEmulatorHost || !peer) return;
    if (activeEmuCalls.length) {
        activeEmuCalls.forEach(c => { try { c.close(); } catch (e) {} });
        activeEmuCalls = [];
    }
    if (emuLocalStream) {
        emuLocalStream.getTracks().forEach(t => t.stop());
    }
    emuLocalStream = emulatorCanvas.captureStream(30);
    connections.forEach(conn => {
        if (conn.open && conn.isAuthenticated) {
            const call = peer.call(conn.peer, emuLocalStream, { metadata: { type: 'EMULATOR' } });
            if (call) activeEmuCalls.push(call);
        }
    });
}


// 3. 3D Cyberspace
const cyberspaceOverlay = document.getElementById('cyberspace-overlay');
const cyberspaceContainer = document.getElementById('cyberspace-container');
const btnCyberspace = document.getElementById('btn-cyberspace');
const btnExitCyberspace = document.getElementById('btn-exit-cyberspace');
const btnPauseCyberspace = document.getElementById('btn-pause-cyberspace');
const btnRadarCyberspace = document.getElementById('btn-radar-cyberspace');
const btnCyberspaceRadar = document.getElementById('btn-cyberspace-radar');

let scene, camera, renderer, animationId;
let peerMeshes = {};
let hostPlanet = null;
let hostMesh = null;
let raycaster, mouse;
let cyberspaceLabelsContainer = null;
let isCyberspacePaused = false;
let cyberspaceGridHelper = null;
let cyberspaceStarsGeo = null;
let cyberspaceStarsMat = null;

const avatarCanvasCache = {};

function getAvatarTexture(avatarSrc, alias, colorHex, onReady) {
    const cleanAlias = (alias || 'Peer').trim();
    const cleanColor = colorHex || '#00f0ff';
    const cacheKey = (avatarSrc || 'no_src') + '_' + cleanAlias + '_' + cleanColor;
    if (avatarCanvasCache[cacheKey]) {
        onReady(avatarCanvasCache[cacheKey]);
        return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    function renderFallback() {
        ctx.clearRect(0, 0, 512, 512);

        // Circular clip
        ctx.save();
        ctx.beginPath();
        ctx.arc(256, 256, 236, 0, Math.PI * 2);
        ctx.clip();

        // Dark gradient base
        const grad = ctx.createRadialGradient(256, 256, 40, 256, 256, 256);
        grad.addColorStop(0, 'rgba(15, 22, 45, 0.98)');
        grad.addColorStop(1, 'rgba(5, 7, 18, 0.98)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 512);

        // Subtle cyber grid lines behind initial
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.lineWidth = 1.5;
        for (let i = 64; i < 480; i += 56) {
            ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
        }

        // Monogram initial
        const initial = cleanAlias.length > 0 ? cleanAlias.charAt(0).toUpperCase() : '?';
        ctx.font = '900 230px "Courier New", monospace, sans-serif';
        ctx.fillStyle = cleanColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = cleanColor;
        ctx.shadowBlur = 32;
        ctx.fillText(initial, 256, 268);
        ctx.restore();

        // Glowing outer neon border
        ctx.save();
        ctx.beginPath();
        ctx.arc(256, 256, 236, 0, Math.PI * 2);
        ctx.lineWidth = 14;
        ctx.strokeStyle = cleanColor;
        ctx.shadowColor = cleanColor;
        ctx.shadowBlur = 28;
        ctx.stroke();

        // Inner dashed cyber ring
        ctx.beginPath();
        ctx.arc(256, 256, 220, 0, Math.PI * 2);
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.setLineDash([12, 14]);
        ctx.shadowBlur = 0;
        ctx.stroke();
        ctx.restore();

        const texture = new THREE.CanvasTexture(canvas);
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        avatarCanvasCache[cacheKey] = texture;
        onReady(texture);
    }

    if (avatarSrc) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            if (!renderer || !cyberspaceOverlay || cyberspaceOverlay.classList.contains('hidden')) return;
            ctx.clearRect(0, 0, 512, 512);

            // Circular clip for avatar
            ctx.save();
            ctx.beginPath();
            ctx.arc(256, 256, 236, 0, Math.PI * 2);
            ctx.clip();

            // Dark base behind image
            ctx.fillStyle = '#050712';
            ctx.fillRect(0, 0, 512, 512);

            // Cover aspect-ratio scaling for full, crisp logo visibility
            const sw = img.width;
            const sh = img.height;
            const minDim = Math.min(sw, sh);
            const sx = (sw - minDim) / 2;
            const sy = (sh - minDim) / 2;
            ctx.drawImage(img, sx, sy, minDim, minDim, 20, 20, 472, 472);
            ctx.restore();

            // Glowing neon circular ring
            ctx.save();
            ctx.beginPath();
            ctx.arc(256, 256, 236, 0, Math.PI * 2);
            ctx.lineWidth = 14;
            ctx.strokeStyle = cleanColor;
            ctx.shadowColor = cleanColor;
            ctx.shadowBlur = 28;
            ctx.stroke();

            // Inner cyber dashed ring
            ctx.beginPath();
            ctx.arc(256, 256, 220, 0, Math.PI * 2);
            ctx.lineWidth = 4;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
            ctx.setLineDash([12, 14]);
            ctx.shadowBlur = 0;
            ctx.stroke();
            ctx.restore();

            const texture = new THREE.CanvasTexture(canvas);
            texture.generateMipmaps = true;
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            texture.magFilter = THREE.LinearFilter;
            avatarCanvasCache[cacheKey] = texture;
            onReady(texture);
        };
        img.onerror = () => {
            renderFallback();
        };
        img.src = avatarSrc;
    } else {
        renderFallback();
    }
}

function createPlanetNode(id, alias, colorHex, avatarSrc, isHostPlanet = false) {
    const group = new THREE.Group();
    group.userData = { id, name: alias, color: colorHex };

    const discRadius = isHostPlanet ? 3.8 : 2.6;

    // 1. Central Billboard Avatar Disc (Profile photo / logo)
    // Rendered crisply as a prominent billboard facing the camera directly
    const discGeo = new THREE.CircleGeometry(discRadius, 48);
    const discMat = new THREE.MeshBasicMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: true,
        depthTest: true
    });
    const avatarDisc = new THREE.Mesh(discGeo, discMat);
    avatarDisc.userData = group.userData;
    avatarDisc.renderOrder = 10;
    group.add(avatarDisc);

    // 2. Translucent wireframe atmospheric shell
    // Rendered on BackSide so the digital mesh stays BEHIND and frames the perimeter of the avatar,
    // ensuring ZERO wireframe mesh lines cross or obscure the front of the user's logo/picture.
    const shellRadius = discRadius * 1.32;
    const shellGeo = new THREE.SphereGeometry(shellRadius, 18, 18);
    const shellMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex),
        wireframe: true,
        transparent: true,
        opacity: isHostPlanet ? 0.35 : 0.25,
        side: THREE.BackSide,
        depthWrite: false
    });
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    shellMesh.userData = group.userData;
    shellMesh.renderOrder = 1;
    group.add(shellMesh);

    // 3. Cyber Orbital Halo / Ring (spinning planetary ring framing the node)
    const ringGeo = new THREE.RingGeometry(discRadius * 1.12, discRadius * 1.25, 48);
    const ringMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: isHostPlanet ? 0.6 : 0.45
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI / 2.6;
    ringMesh.userData = group.userData;
    group.add(ringMesh);

    let currentAvatarKey = null;

    function applyTexture(src, name, col) {
        const key = (src || '') + '_' + (name || '') + '_' + (col || '');
        if (key === currentAvatarKey) return;
        currentAvatarKey = key;
        getAvatarTexture(src, name, col, (texture) => {
            discMat.map = texture;
            discMat.needsUpdate = true;
        });
    }

    applyTexture(avatarSrc, alias, colorHex);

    return {
        group,
        shellMesh,
        avatarDisc,
        ringMesh,
        applyTexture,
        getAvatarKey: () => currentAvatarKey,
        dispose: () => {
            discGeo.dispose();
            discMat.dispose();
            shellGeo.dispose();
            shellMat.dispose();
            ringGeo.dispose();
            ringMat.dispose();
        }
    };
}

function getPeerAvatar(id) {
    if (id === 'host') {
        const hostInfo = (typeof window !== 'undefined' && window.hostPeerInfo) || null;
        const raw = (typeof isHost !== 'undefined' && isHost) ? (localStorage.getItem('localcast_avatar') || 'hat-logo.png') : (hostInfo ? hostInfo.avatar : 'hat-logo.png');
        return (typeof sanitizeAvatarUrl === 'function' ? sanitizeAvatarUrl(raw) : raw) || 'hat-logo.png';
    }
    if (typeof activePeers !== 'undefined' && activePeers[id] && activePeers[id].avatar) {
        const raw = activePeers[id].avatar;
        return (typeof sanitizeAvatarUrl === 'function' ? sanitizeAvatarUrl(raw) : raw) || null;
    }
    if (typeof connections !== 'undefined' && Array.isArray(connections)) {
        const conn = connections.find(c => c.peer === id);
        if (conn && conn.profile && conn.profile.avatar) {
            const raw = conn.profile.avatar;
            return (typeof sanitizeAvatarUrl === 'function' ? sanitizeAvatarUrl(raw) : raw) || null;
        }
    }
    return null;
}

async function openCyberspace(fromRadar = false) {
    if (fromRadar) {
        const radarModal = document.getElementById('radar-modal');
        if (radarModal) radarModal.classList.add('hidden');
        const radarGuestModal = document.getElementById('radar-guest-modal');
        if (radarGuestModal) radarGuestModal.classList.add('hidden');
    }
    if (typeof THREE === 'undefined' && window.LocalCastLazyLoader) {
        if (typeof showToast === 'function') showToast('Loading 3D Cyberspace engine...');
        try {
            await window.LocalCastLazyLoader.load('three');
        } catch (err) {
            return;
        }
    }
    if (cyberspaceOverlay) {
        cyberspaceOverlay.classList.remove('hidden');
        initCyberspace();
    }
}

function exitCyberspace(switchToRadar = false) {
    if (cyberspaceOverlay) cyberspaceOverlay.classList.add('hidden');
    if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
    }
    if (hostPlanet) {
        hostPlanet.dispose();
        hostPlanet = null;
    }
    hostMesh = null;
    if (peerMeshes) {
        Object.values(peerMeshes).forEach(p => {
            if (p.node) p.node.dispose();
            if (p.label) p.label.remove();
        });
        peerMeshes = {};
    }
    if (cyberspaceGridHelper) {
        if (cyberspaceGridHelper.geometry) cyberspaceGridHelper.geometry.dispose();
        if (cyberspaceGridHelper.material) {
            if (Array.isArray(cyberspaceGridHelper.material)) cyberspaceGridHelper.material.forEach(m => m.dispose());
            else cyberspaceGridHelper.material.dispose();
        }
        cyberspaceGridHelper = null;
    }
    if (cyberspaceStarsGeo) {
        cyberspaceStarsGeo.dispose();
        cyberspaceStarsGeo = null;
    }
    if (cyberspaceStarsMat) {
        cyberspaceStarsMat.dispose();
        cyberspaceStarsMat = null;
    }
    Object.keys(avatarCanvasCache).forEach(k => {
        if (avatarCanvasCache[k] && typeof avatarCanvasCache[k].dispose === 'function') {
            avatarCanvasCache[k].dispose();
        }
        delete avatarCanvasCache[k];
    });
    if (window.cyberspaceBeams && window.cyberspaceBeams.length) {
        window.cyberspaceBeams.forEach(b => {
            if (b.mesh && b.mesh.geometry) b.mesh.geometry.dispose();
            if (b.mesh && b.mesh.material) b.mesh.material.dispose();
        });
        window.cyberspaceBeams = [];
    }
    if (renderer) {
        renderer.dispose();
        if (cyberspaceContainer) cyberspaceContainer.innerHTML = '';
        renderer = null;
    }
    scene = null;
    camera = null;
    if (cyberspaceLabelsContainer) {
        cyberspaceLabelsContainer.remove();
        cyberspaceLabelsContainer = null;
    }
    isCyberspacePaused = false;
    if (btnPauseCyberspace) {
        btnPauseCyberspace.innerHTML = '<span>PAUSE ORBIT</span>';
        btnPauseCyberspace.style.borderColor = '#00ffff';
        btnPauseCyberspace.style.color = '#00ffff';
    }

    if (switchToRadar) {
        const radarModal = document.getElementById('radar-modal');
        if (radarModal) {
            radarModal.classList.remove('hidden');
            if (typeof drawRadar === 'function') drawRadar();
        }
    }
}

if (btnCyberspace) {
    btnCyberspace.addEventListener('click', () => {
        openCyberspace(false);
    });
}

if (btnRadarCyberspace) {
    btnRadarCyberspace.addEventListener('click', () => {
        openCyberspace(true);
    });
}

if (btnCyberspaceRadar) {
    btnCyberspaceRadar.addEventListener('click', () => {
        exitCyberspace(true);
    });
}

if (btnExitCyberspace) {
    btnExitCyberspace.addEventListener('click', () => {
        exitCyberspace(false);
    });
}

if (btnPauseCyberspace) {
    btnPauseCyberspace.addEventListener('click', () => {
        isCyberspacePaused = !isCyberspacePaused;
        btnPauseCyberspace.innerHTML = isCyberspacePaused ? '<span>RESUME ORBIT</span>' : '<span>PAUSE ORBIT</span>';
        btnPauseCyberspace.style.borderColor = isCyberspacePaused ? '#fcee0a' : '#00ffff';
        btnPauseCyberspace.style.color = isCyberspacePaused ? '#fcee0a' : '#00ffff';
    });
}

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && cyberspaceOverlay && !cyberspaceOverlay.classList.contains('hidden')) {
        exitCyberspace(false);
    }
});

function initCyberspace() {
    if (typeof THREE === 'undefined') {
        if (typeof showToast === 'function') showToast('THREE.js not loaded!', 'error');
        return;
    }

    if (animationId || renderer) {
        exitCyberspace(false);
    }
    if (cyberspaceOverlay) cyberspaceOverlay.classList.remove('hidden');

    cyberspaceContainer.innerHTML = '';
    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x000000, 0.002);

    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.z = 40;
    camera.position.y = 15;

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25)); // Cap resolution to save GPU
    renderer.setSize(window.innerWidth, window.innerHeight);
    cyberspaceContainer.appendChild(renderer.domElement);

    // Labels container
    cyberspaceLabelsContainer = document.createElement('div');
    cyberspaceLabelsContainer.style.position = 'absolute';
    cyberspaceLabelsContainer.style.top = '0';
    cyberspaceLabelsContainer.style.left = '0';
    cyberspaceLabelsContainer.style.pointerEvents = 'none';
    cyberspaceOverlay.appendChild(cyberspaceLabelsContainer);

    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();

    cyberspaceGridHelper = new THREE.GridHelper(100, 50, 0xff00ff, 0x00ffff);
    scene.add(cyberspaceGridHelper);

    // Host Celestial Body (Prime Station)
    const hostInfo = (typeof window !== 'undefined' && window.hostPeerInfo) || null;
    const hAlias = (typeof isHost !== 'undefined' && isHost) ? "root // HOST" : (hostInfo ? hostInfo.alias : "HOST");
    const hColor = (typeof isHost !== 'undefined' && isHost) ? "#39ff14" : (hostInfo ? hostInfo.color : "#39ff14");
    const hAvatar = getPeerAvatar('host');

    hostPlanet = createPlanetNode('host', hAlias, hColor, hAvatar, true);
    hostMesh = hostPlanet.group;
    hostMesh.position.set(0, 5, 0);
    scene.add(hostMesh);

    // Particle Stars
    cyberspaceStarsGeo = new THREE.BufferGeometry();
    const starsCount = 500;
    const posArray = new Float32Array(starsCount * 3);
    for (let i = 0; i < starsCount * 3; i++) {
        posArray[i] = (Math.random() - 0.5) * 200;
    }
    cyberspaceStarsGeo.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    cyberspaceStarsMat = new THREE.PointsMaterial({ size: 0.2, color: 0xff00ff });
    const starsMesh = new THREE.Points(cyberspaceStarsGeo, cyberspaceStarsMat);
    scene.add(starsMesh);

    window.cyberspaceBeams = [];
    window.triggerCyberspaceBeam = function(fromId, toId, color = '#00f0ff') {
        if (typeof scene === 'undefined' || !scene || !hostMesh || cyberspaceOverlay.classList.contains('hidden') || isCyberspacePaused) return;
        
        // Throttle beams to prevent memory leaks / extreme lag during torrents
        if (window.cyberspaceBeams.length > 50) return; 

        const hostPeerId = (typeof isHost !== 'undefined' && isHost && typeof peer !== 'undefined' && peer)
            ? peer.id
            : ((typeof hostConnection !== 'undefined' && hostConnection) ? hostConnection.peer : null);

        const normFrom = (fromId === 'host' || (hostPeerId && fromId === hostPeerId)) ? 'host' : fromId;
        const normTo = (toId === 'host' || (hostPeerId && toId === hostPeerId)) ? 'host' : toId;

        let fromMesh = null, toMesh = null;
        if (normFrom === 'host') fromMesh = hostMesh;
        else if (peerMeshes[normFrom]) fromMesh = peerMeshes[normFrom].mesh;
        else fromMesh = hostMesh;

        if (normTo === 'host') toMesh = hostMesh;
        else if (peerMeshes[normTo]) toMesh = peerMeshes[normTo].mesh;
        else toMesh = hostMesh;

        if (!fromMesh || !toMesh || fromMesh === toMesh) return;

        const p1 = fromMesh.position;
        const p2 = toMesh.position;

        const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color) });
        // Create an elongated diamond/laser shape
        const geo = new THREE.CylinderGeometry(0, 0.4, 2, 4);
        geo.rotateX(Math.PI / 2); // Point along Z axis
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.copy(p1);
        mesh.lookAt(p2);
        
        scene.add(mesh);
        window.cyberspaceBeams.push({
            mesh: mesh,
            sourceObj: fromMesh,
            targetObj: toMesh,
            start: p1.clone(),
            end: p2.clone(),
            progress: 0,
            speed: 0.03 + (Math.random() * 0.02)
        });
    };

    let angle = 0;
    peerMeshes = {};

    function getGuestAlias(id) {
        if (typeof activePeers !== 'undefined' && activePeers[id]) return activePeers[id].alias;
        return id.substring(0, 6);
    }
    function getGuestColor(id) {
        if (typeof activePeers !== 'undefined' && activePeers[id]) return activePeers[id].color;
        return '#00ffff';
    }

    function handleCyberspaceNodeClick(nodeId, nodeAlias, nodeColor) {
        const myId = (typeof peer !== 'undefined' && peer) ? peer.id : null;
        if (nodeId === 'host') {
            if (typeof isHost !== 'undefined' && isHost) {
                if (typeof showToast === 'function') showToast("System Root: Host Prime Station (YOU)", "info");
            } else if (typeof openRadarGuestModal === 'function') {
                const hInfo = (typeof window !== 'undefined' && window.hostPeerInfo) || null;
                const hPeerId = (typeof hostConnection !== 'undefined' && hostConnection) ? hostConnection.peer : 'host';
                const pAvatar = getPeerAvatar('host');
                openRadarGuestModal(hPeerId, hInfo ? hInfo.alias : (nodeAlias || 'HOST'), hInfo ? hInfo.color : (nodeColor || '#39ff14'), pAvatar);
            }
        } else if (myId && nodeId === myId) {
            if (typeof showToast === 'function') showToast(`Local Node: ${nodeAlias || 'YOU'}`, "info");
        } else if (typeof openRadarGuestModal === 'function') {
            const pAvatar = getPeerAvatar(nodeId);
            openRadarGuestModal(nodeId, nodeAlias, nodeColor, pAvatar);
        }
    }

    // Interactivity: Click to open Radar Guest Menu
    renderer.domElement.addEventListener('click', (e) => {
        const rect = renderer.domElement.getBoundingClientRect();
        mouse.x = ((e.clientX - rect.left) / (rect.width || window.innerWidth)) * 2 - 1;
        mouse.y = -((e.clientY - rect.top) / (rect.height || window.innerHeight)) * 2 + 1;
        raycaster.setFromCamera(mouse, camera);
        
        const interactables = [];
        if (hostPlanet) {
            interactables.push(hostPlanet.shellMesh, hostPlanet.avatarDisc);
            if (hostPlanet.ringMesh) interactables.push(hostPlanet.ringMesh);
        }
        Object.values(peerMeshes).forEach(p => {
            if (p.node) {
                interactables.push(p.node.shellMesh, p.node.avatarDisc);
                if (p.node.ringMesh) interactables.push(p.node.ringMesh);
            }
        });

        const intersects = raycaster.intersectObjects(interactables);
        
        if (intersects.length > 0) {
            const hitObj = intersects[0].object;
            const data = hitObj.userData || (hitObj.parent && hitObj.parent.userData);
            if (data && data.id) {
                handleCyberspaceNodeClick(data.id, data.name || data.alias, data.color);
            }
        }
    });

    function animate() {
        animationId = requestAnimationFrame(animate);
        
        if (!isCyberspacePaused) {
            angle += 0.003;
            starsMesh.rotation.y += 0.0005;
        }

        camera.position.x = 50 * Math.cos(angle);
        camera.position.z = 50 * Math.sin(angle);
        camera.lookAt(0, 5, 0);

        // Animate Host Planet
        if (hostPlanet) {
            if (!isCyberspacePaused) {
                hostPlanet.shellMesh.rotation.y += 0.008;
                hostPlanet.shellMesh.rotation.x += 0.004;
                if (hostPlanet.ringMesh) hostPlanet.ringMesh.rotation.z += 0.01;
            }
            hostPlanet.avatarDisc.quaternion.copy(camera.quaternion);
            updateLabel(hostMesh, hAlias, hColor);
        }

        // Resolve current peers
        let peerList = [];
        if (typeof isHost !== 'undefined' && isHost) {
            if (typeof connections !== 'undefined' && Array.isArray(connections)) {
                peerList = connections.filter(c => c.open && c.isAuthenticated).map(c => ({
                    id: c.peer,
                    alias: (c.profile && c.profile.name) || (activePeers[c.peer] && activePeers[c.peer].alias) || ('Guest ' + c.peer.substring(0, 5)),
                    color: (c.profile && c.profile.color) || (activePeers[c.peer] && activePeers[c.peer].color) || '#00ffff',
                    avatar: (c.profile && c.profile.avatar) || (activePeers[c.peer] && activePeers[c.peer].avatar) || null
                }));
            }
        } else {
            const myId = (typeof peer !== 'undefined' && peer) ? peer.id : null;
            peerList = Object.values(activePeers || {}).filter(p => p.id !== myId).map(p => ({
                id: p.id,
                alias: p.alias || ('Peer ' + p.id.substring(0, 5)),
                color: p.color || '#00ffff',
                avatar: p.avatar || null
            }));
            if (myId && !peerList.some(p => p.id === myId)) {
                peerList.unshift({
                    id: myId,
                    alias: (typeof guestAlias !== 'undefined' && guestAlias) ? (guestAlias + ' (YOU)') : 'YOU',
                    color: (typeof guestColor !== 'undefined' && guestColor) ? guestColor : '#00f0ff',
                    avatar: (typeof guestAvatar !== 'undefined' && guestAvatar) ? guestAvatar : (localStorage.getItem('localcast_avatar') || null)
                });
            }
        }

        // Clean up disconnected peers
        const currentPeerIds = peerList.map(p => p.id);
        Object.keys(peerMeshes).forEach(peerId => {
            if (!currentPeerIds.includes(peerId)) {
                scene.remove(peerMeshes[peerId].mesh);
                if (peerMeshes[peerId].node) peerMeshes[peerId].node.dispose();
                if (peerMeshes[peerId].label) peerMeshes[peerId].label.remove();
                delete peerMeshes[peerId];
            }
        });

        // Update and animate each peer planet
        peerList.forEach((peerData, index) => {
            const peerId = peerData.id;
            const alias = peerData.alias;
            const safeColor = (typeof sanitizeCssColor === 'function') ? sanitizeCssColor(peerData.color) : (peerData.color || '#00ffff');
            const rawAvatar = peerData.avatar || getPeerAvatar(peerId);
            const avatarSrc = (typeof sanitizeAvatarUrl === 'function') ? sanitizeAvatarUrl(rawAvatar) : rawAvatar;

            if (!peerMeshes[peerId]) {
                const pNode = createPlanetNode(peerId, alias, safeColor, avatarSrc, false);
                scene.add(pNode.group);

                const label = document.createElement('div');
                label.style.position = 'absolute';
                label.style.color = safeColor;
                label.style.fontFamily = 'monospace';
                label.style.fontSize = '12px';
                label.style.fontWeight = 'bold';
                label.style.letterSpacing = '1px';
                label.style.textShadow = '0 0 8px ' + safeColor;
                label.style.background = 'rgba(5, 8, 20, 0.75)';
                label.style.padding = '3px 8px';
                label.style.border = '1px solid ' + safeColor;
                label.style.borderRadius = '4px';
                label.style.backdropFilter = 'blur(4px)';
                label.style.cursor = 'pointer';
                label.style.pointerEvents = 'auto';
                label.style.display = 'flex';
                label.style.alignItems = 'center';
                label.style.gap = '5px';
                const safeAlias = (typeof escapeHtml === 'function') ? escapeHtml(alias) : String(alias).replace(/</g, '&lt;').replace(/>/g, '&gt;');
                label.innerHTML = `<span style="width:6px; height:6px; border-radius:50%; background:${safeColor}; box-shadow:0 0 6px ${safeColor};"></span><span>${safeAlias}</span>`;
                
                label.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const curEntry = peerMeshes[peerId];
                    handleCyberspaceNodeClick(peerId, curEntry ? curEntry.alias : alias, curEntry ? curEntry.color : safeColor);
                });

                cyberspaceLabelsContainer.appendChild(label);

                peerMeshes[peerId] = {
                    mesh: pNode.group,
                    node: pNode,
                    label: label,
                    color: safeColor,
                    alias: alias,
                    avatar: avatarSrc
                };
            }

            const p = peerMeshes[peerId];
            
            // Check if profile details changed
            if (p.alias !== alias || p.color !== safeColor || p.avatar !== avatarSrc) {
                p.node.applyTexture(avatarSrc, alias, safeColor);
                p.node.shellMesh.material.color.set(safeColor);
                if (p.node.ringMesh) p.node.ringMesh.material.color.set(safeColor);
                p.color = safeColor;
                p.alias = alias;
                p.avatar = avatarSrc;
                const safeAlias = (typeof escapeHtml === 'function') ? escapeHtml(alias) : String(alias).replace(/</g, '&lt;').replace(/>/g, '&gt;');
                p.label.style.color = safeColor;
                p.label.style.borderColor = safeColor;
                p.label.style.textShadow = '0 0 8px ' + safeColor;
                p.label.innerHTML = `<span style="width:6px; height:6px; border-radius:50%; background:${safeColor}; box-shadow:0 0 6px ${safeColor};"></span><span>${safeAlias}</span>`;
            }

            // Orbital movement
            const gAngle = angle * 2 + (index * (Math.PI * 2 / Math.max(1, peerList.length)));
            p.mesh.position.set(22 * Math.cos(gAngle), 5 + Math.sin(gAngle * 3) * 3, 22 * Math.sin(gAngle));

            if (!isCyberspacePaused) {
                p.node.shellMesh.rotation.y += 0.012;
                p.node.shellMesh.rotation.x += 0.006;
                if (p.node.ringMesh) p.node.ringMesh.rotation.z += 0.015;
            }

            // Billboard avatar disc to face camera perfectly
            p.node.avatarDisc.quaternion.copy(camera.quaternion);

            updateLabel(p.mesh, alias, safeColor, p.label);
        });

        if (window.cyberspaceBeams) {
            for (let i = window.cyberspaceBeams.length - 1; i >= 0; i--) {
                const b = window.cyberspaceBeams[i];
                if (!isCyberspacePaused) b.progress += b.speed;
                if (b.progress >= 1) {
                    scene.remove(b.mesh);
                    if (b.mesh.geometry) b.mesh.geometry.dispose();
                    if (b.mesh.material) b.mesh.material.dispose();
                    window.cyberspaceBeams.splice(i, 1);
                } else {
                    const startPos = (b.sourceObj && b.sourceObj.parent) ? b.sourceObj.position : b.start;
                    const endPos = (b.targetObj && b.targetObj.parent) ? b.targetObj.position : b.end;
                    b.mesh.position.lerpVectors(startPos, endPos, b.progress);
                    b.mesh.lookAt(endPos);
                }
            }
        }

        renderer.render(scene, camera);
    }
    
    function updateLabel(mesh, text, color, existingLabel) {
        let label = existingLabel;
        if (!label) {
            if (!mesh.userData.labelEl) {
                const safeColor = (typeof sanitizeCssColor === 'function') ? sanitizeCssColor(color) : (color || '#00ffff');
                const safeText = (typeof escapeHtml === 'function') ? escapeHtml(text) : String(text).replace(/</g, '&lt;').replace(/>/g, '&gt;');
                mesh.userData.labelEl = document.createElement('div');
                mesh.userData.labelEl.style.position = 'absolute';
                mesh.userData.labelEl.style.color = safeColor;
                mesh.userData.labelEl.style.fontFamily = 'monospace';
                mesh.userData.labelEl.style.fontSize = '12px';
                mesh.userData.labelEl.style.fontWeight = 'bold';
                mesh.userData.labelEl.style.letterSpacing = '1px';
                mesh.userData.labelEl.style.textShadow = '0 0 8px ' + safeColor;
                mesh.userData.labelEl.style.background = 'rgba(5, 8, 20, 0.75)';
                mesh.userData.labelEl.style.padding = '3px 8px';
                mesh.userData.labelEl.style.border = '1px solid ' + safeColor;
                mesh.userData.labelEl.style.borderRadius = '4px';
                mesh.userData.labelEl.style.backdropFilter = 'blur(4px)';
                mesh.userData.labelEl.style.cursor = 'pointer';
                mesh.userData.labelEl.style.pointerEvents = 'auto';
                mesh.userData.labelEl.style.display = 'flex';
                mesh.userData.labelEl.style.alignItems = 'center';
                mesh.userData.labelEl.style.gap = '5px';
                mesh.userData.labelEl.innerHTML = `<span style="width:6px; height:6px; border-radius:50%; background:${safeColor}; box-shadow:0 0 6px ${safeColor};"></span><span>${safeText}</span>`;
                mesh.userData.labelEl.addEventListener('click', (e) => {
                    e.stopPropagation();
                    handleCyberspaceNodeClick(mesh.userData.id || 'host', text, safeColor);
                });
                cyberspaceLabelsContainer.appendChild(mesh.userData.labelEl);
            }
            label = mesh.userData.labelEl;
        }
        
        const vector = new THREE.Vector3();
        vector.setFromMatrixPosition(mesh.matrixWorld);
        vector.project(camera);
        
        if (vector.z > 1) { // Behind camera
            label.style.display = 'none';
            return;
        }
        label.style.display = 'flex';
        
        const rect = renderer && renderer.domElement ? renderer.domElement.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
        const x = (vector.x * 0.5 + 0.5) * (rect.width || window.innerWidth);
        const y = (vector.y * -0.5 + 0.5) * (rect.height || window.innerHeight);
        label.style.transform = `translate(-50%, -100%) translate(${x}px, ${y - 42}px)`;
    }

    animate();
}

window.addEventListener('resize', () => {
    if (camera && renderer && !cyberspaceOverlay.classList.contains('hidden')) {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    }
});
