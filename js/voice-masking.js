// =========================================================================
// Local-Cast Module: Comm-Link Voice Calls & Real-Time Voice Masking (js/voice-masking.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// --- COMM-LINK VOICE CALL ENGINE & REAL-TIME VOICE MASKING ---
let voiceAudioContext = null;
let voiceRawStream = null;
let voiceProcessedStream = null;
let voiceSourceNode = null;
let voiceScriptNode = null;
let voiceDestNode = null;
let voiceMonitorGain = null;
let voiceTestAnalyser = null;
let voiceTestAnimFrameId = null;
let isVoiceTestActive = false;
let currentVoiceMask = 'robotic'; // default disguise
let magicPeerInstance = null;
let isCallMuted = false;
let pendingCallTarget = null;

function getVoiceMaskLabel(mode) {
    switch (mode) {
        case 'robotic': return '🤖 Robotic Vocoder';
        case 'deep': return '👹 Deep Brute';
        case 'high': return '⚡ High Cipher';
        case 'shadow': return '👤 Anonymous';
        case 'radio': return '📻 Radio Comm';
        case 'ghost': return '👻 Phantom';
        case 'natural': return '🗣️ Natural (Off)';
        default: return '🎭 Voice Mask';
    }
}

function cleanupVoiceProcessor() {
    if (voiceTestAnimFrameId) {
        cancelAnimationFrame(voiceTestAnimFrameId);
        voiceTestAnimFrameId = null;
    }
    isVoiceTestActive = false;

    const vuMeter = document.getElementById('voice-test-vu-meter');
    if (vuMeter) vuMeter.style.width = '0%';
    const testIcon = document.getElementById('test-voice-icon');
    if (testIcon) testIcon.textContent = '🎧';
    const testText = document.getElementById('test-voice-text');
    if (testText) testText.textContent = 'TEST MASK (LIVE PREVIEW)';
    const testTip = document.getElementById('voice-test-tip');
    if (testTip) testTip.style.display = 'none';
    const testBtn = document.getElementById('btn-test-voice-mask');
    if (testBtn) testBtn.style.background = 'rgba(255, 0, 255, 0.08)';

    if (voiceScriptNode) {
        try {
            voiceScriptNode.onaudioprocess = null;
            voiceScriptNode.disconnect();
        } catch(e) {}
        voiceScriptNode = null;
    }
    if (voiceSourceNode) {
        try { voiceSourceNode.disconnect(); } catch(e) {}
        voiceSourceNode = null;
    }
    if (voiceMonitorGain) {
        try { voiceMonitorGain.disconnect(); } catch(e) {}
        voiceMonitorGain = null;
    }
    if (voiceTestAnalyser) {
        try { voiceTestAnalyser.disconnect(); } catch(e) {}
        voiceTestAnalyser = null;
    }
    if (voiceDestNode) {
        try { voiceDestNode.disconnect(); } catch(e) {}
        voiceDestNode = null;
    }
    if (voiceRawStream) {
        try { voiceRawStream.getTracks().forEach(t => t.stop()); } catch(e) {}
        voiceRawStream = null;
    }
    if (voiceProcessedStream) {
        try { voiceProcessedStream.getTracks().forEach(t => t.stop()); } catch(e) {}
        voiceProcessedStream = null;
    }
    // endCommLink() can run before revokeGuestSessionAccess() stops media, so
    // cleanup must release the local capture too instead of only nulling it.
    if (localMediaStream) {
        try { localMediaStream.getTracks().forEach(t => t.stop()); } catch(e) {}
    }
    localMediaStream = null;

    if (voiceAudioContext) {
        if (voiceAudioContext.state !== 'closed') {
            try { voiceAudioContext.close(); } catch(e) {}
        }
        voiceAudioContext = null;
    }
}

async function createVoiceProcessedStream(rawStream, initialMask = 'robotic') {
    cleanupVoiceProcessor();
    voiceRawStream = rawStream;
    currentVoiceMask = initialMask || 'robotic';

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
        console.warn("Web Audio API unavailable; transmitting raw audio.");
        localMediaStream = rawStream;
        return rawStream;
    }

    voiceAudioContext = new AudioContextClass();
    if (voiceAudioContext.state === 'suspended') {
        try { await voiceAudioContext.resume(); } catch(e) {}
    }

    voiceSourceNode = voiceAudioContext.createMediaStreamSource(rawStream);
    voiceDestNode = voiceAudioContext.createMediaStreamDestination();

    // Local monitor gain (used during test preview; kept muted during active calls to prevent caller echo)
    voiceMonitorGain = voiceAudioContext.createGain();
    voiceMonitorGain.gain.value = 0.0;
    voiceMonitorGain.connect(voiceAudioContext.destination);

    // Audio analyser for real-time VU meter
    voiceTestAnalyser = voiceAudioContext.createAnalyser();
    voiceTestAnalyser.fftSize = 256;
    voiceSourceNode.connect(voiceTestAnalyser);

    // Granular pitch shifter & DSP circular buffer state
    const BUF_SIZE = 8192;
    const GRAIN_SIZE = 1024;
    const circBuf = new Float32Array(BUF_SIZE);
    let writeIdx = 0;
    let phase0 = 0;
    let phase1 = GRAIN_SIZE / 2;

    // Filters, oscillators & delay line state
    let carrierPhase = 0;
    let tremoloPhase = 0;
    let lpPrev = 0;
    let hpPrevIn = 0;
    let hpPrevOut = 0;
    const delayBuf = new Float32Array(4800);
    let delayIdx = 0;

    // 1024-sample block (~21ms at 48kHz) ensures ultra-low latency for duplex WebRTC voice calls
    voiceScriptNode = voiceAudioContext.createScriptProcessor(1024, 1, 1);
    voiceScriptNode.onaudioprocess = (audioEvent) => {
        const inputData = audioEvent.inputBuffer.getChannelData(0);
        const outputData = audioEvent.outputBuffer.getChannelData(0);

        if (isCallMuted) {
            outputData.fill(0);
            return;
        }

        const sampleRate = voiceAudioContext ? (voiceAudioContext.sampleRate || 48000) : 48000;
        const mode = currentVoiceMask;

        for (let i = 0; i < inputData.length; i++) {
            const inSample = inputData[i];
            circBuf[writeIdx] = inSample;

            let pitchRatio = 1.0;
            if (mode === 'deep') pitchRatio = 0.65;
            else if (mode === 'high') pitchRatio = 1.45;
            else if (mode === 'shadow') pitchRatio = 0.78;
            else if (mode === 'ghost') pitchRatio = 0.82;

            // Hann grain envelope crossfade (w0 + w1 = 1.0 everywhere)
            const w0 = 0.5 * (1 - Math.cos(2 * Math.PI * phase0 / GRAIN_SIZE));
            const w1 = 0.5 * (1 - Math.cos(2 * Math.PI * phase1 / GRAIN_SIZE));

            const delayOffset0 = pitchRatio >= 1.0
                ? (GRAIN_SIZE - phase0) * (pitchRatio - 1.0)
                : phase0 * (1.0 - pitchRatio);
            const delayOffset1 = pitchRatio >= 1.0
                ? (GRAIN_SIZE - phase1) * (pitchRatio - 1.0)
                : phase1 * (1.0 - pitchRatio);
            const readIdx0 = (writeIdx - delayOffset0 + BUF_SIZE * 4) % BUF_SIZE;
            const readIdx1 = (writeIdx - delayOffset1 + BUF_SIZE * 4) % BUF_SIZE;

            const i0 = Math.floor(readIdx0);
            const f0 = readIdx0 - i0;
            const s0 = circBuf[i0] * (1 - f0) + circBuf[(i0 + 1) % BUF_SIZE] * f0;

            const i1 = Math.floor(readIdx1);
            const f1 = readIdx1 - i1;
            const s1 = circBuf[i1] * (1 - f1) + circBuf[(i1 + 1) % BUF_SIZE] * f1;

            const pitched = s0 * w0 + s1 * w1;
            let outSample = inSample;

            if (mode === 'robotic') {
                carrierPhase += 2 * Math.PI * 125 / sampleRate;
                if (carrierPhase > 2 * Math.PI) carrierPhase -= 2 * Math.PI;
                const carrier = Math.sin(carrierPhase);
                const mod = inSample * carrier * 1.5;
                outSample = Math.tanh(mod * 2.0) * 0.85;
            } else if (mode === 'deep') {
                lpPrev = lpPrev + 0.35 * (pitched - lpPrev);
                outSample = Math.tanh(lpPrev * 1.5) * 0.85;
            } else if (mode === 'high') {
                outSample = Math.tanh(pitched * 1.3) * 0.85;
            } else if (mode === 'shadow') {
                tremoloPhase += 2 * Math.PI * 8.5 / sampleRate;
                if (tremoloPhase > 2 * Math.PI) tremoloPhase -= 2 * Math.PI;
                const tremolo = 0.75 + 0.25 * Math.sin(tremoloPhase);
                outSample = Math.tanh(pitched * 2.0) * tremolo * 0.8;
            } else if (mode === 'radio') {
                hpPrevOut = 0.92 * (hpPrevOut + inSample - hpPrevIn);
                hpPrevIn = inSample;
                lpPrev = lpPrev + 0.25 * (hpPrevOut - lpPrev);
                let sat = Math.tanh(lpPrev * 3.0) * 0.8;
                if (Math.abs(sat) > 0.02) sat += ((Math.random() - 0.5) * 0.02);
                outSample = sat;
            } else if (mode === 'ghost') {
                delayBuf[delayIdx] = pitched;
                const readD = (delayIdx - 2400 + delayBuf.length) % delayBuf.length;
                const delayed = delayBuf[readD];
                delayIdx = (delayIdx + 1) % delayBuf.length;
                outSample = Math.tanh((pitched * 0.7 + delayed * 0.45) * 1.2) * 0.85;
            } else { // natural
                outSample = inSample;
            }

            outputData[i] = isNaN(outSample) ? 0 : outSample;

            writeIdx = (writeIdx + 1) % BUF_SIZE;
            phase0 = (phase0 + 1) % GRAIN_SIZE;
            phase1 = (phase1 + 1) % GRAIN_SIZE;
        }
    };

    voiceSourceNode.connect(voiceScriptNode);
    voiceScriptNode.connect(voiceDestNode);
    voiceScriptNode.connect(voiceMonitorGain);

    voiceProcessedStream = voiceDestNode.stream;
    localMediaStream = voiceProcessedStream;
    return voiceProcessedStream;
}

async function startVoiceTestPreview() {
    if (isVoiceTestActive) return;
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            }
        });
        await createVoiceProcessedStream(stream, currentVoiceMask);
        if (voiceMonitorGain) {
            voiceMonitorGain.gain.value = 1.0;
        }

        const vuMeter = document.getElementById('voice-test-vu-meter');
        const testIcon = document.getElementById('test-voice-icon');
        const testText = document.getElementById('test-voice-text');
        const testTip = document.getElementById('voice-test-tip');
        const testBtn = document.getElementById('btn-test-voice-mask');
        if (testTip) testTip.style.display = 'block';
        if (testIcon) testIcon.textContent = '⏹️';
        if (testText) testText.textContent = 'STOP TEST';
        if (testBtn) testBtn.style.background = 'rgba(255, 0, 255, 0.25)';

        isVoiceTestActive = true;

        if (voiceTestAnalyser) {
            const dataArray = new Uint8Array(voiceTestAnalyser.fftSize);
            const renderMeter = () => {
                if (!isVoiceTestActive || !voiceTestAnalyser) return;
                voiceTestAnalyser.getByteTimeDomainData(dataArray);
                let sum = 0;
                for (let i = 0; i < dataArray.length; i++) {
                    const val = (dataArray[i] - 128) / 128;
                    sum += val * val;
                }
                const rms = Math.sqrt(sum / dataArray.length);
                const pct = Math.min(100, Math.round(rms * 450));
                if (vuMeter) vuMeter.style.width = pct + '%';
                voiceTestAnimFrameId = requestAnimationFrame(renderMeter);
            };
            voiceTestAnimFrameId = requestAnimationFrame(renderMeter);
        }
    } catch(err) {
        console.warn("Could not start voice test preview:", err);
        showToast("Microphone access denied for preview.", "error");
        stopVoiceTestPreview();
    }
}

function stopVoiceTestPreview() {
    if (!isVoiceTestActive && !voiceAudioContext) return;
    cleanupVoiceProcessor();
}

function openCallSetupModal(targetId, targetAlias = 'Peer', targetColor = 'var(--neon-green)') {
    if (!targetId) {
        showToast("No target peer selected for Comm-Link.");
        return;
    }
    if (targetId === (peer ? peer.id : null)) {
        showToast("Cannot call yourself.");
        return;
    }
    if (currentCall) {
        cyberConfirm("A call is already active. Disconnect and start a new Comm-Link?", "CALL IN PROGRESS").then(drop => {
            if (drop) {
                endCommLink();
                openCallSetupModal(targetId, targetAlias, targetColor);
            }
        });
        return;
    }

    pendingCallTarget = { targetId, targetAlias, targetColor };

    const callSetupTarget = document.getElementById('call-setup-target');
    if (callSetupTarget) {
        callSetupTarget.textContent = 'CALLING: ' + (targetAlias || 'PEER').toUpperCase();
    }

    // Highlight current active voice mask card
    document.querySelectorAll('.voice-mask-card').forEach(card => {
        if (card.getAttribute('data-mode') === currentVoiceMask) {
            card.classList.add('active');
        } else {
            card.classList.remove('active');
        }
    });

    stopVoiceTestPreview();

    const callSetupModal = document.getElementById('call-setup-modal');
    if (callSetupModal) {
        callSetupModal.classList.remove('hidden');
    }
}

function closeCallSetupModal() {
    stopVoiceTestPreview();
    const callSetupModal = document.getElementById('call-setup-modal');
    if (callSetupModal) {
        callSetupModal.classList.add('hidden');
    }
    pendingCallTarget = null;
}

async function confirmCallSetup() {
    if (!pendingCallTarget) return;
    const { targetId, targetAlias, targetColor } = pendingCallTarget;
    closeCallSetupModal();
    await initiateCommLink(targetId, targetAlias, targetColor, currentVoiceMask);
}

function setupCallHandlers(call) {
    if (!call) return;
    if (activeCallBanner) activeCallBanner.classList.remove('hidden');
    
    call.on('stream', (remoteStream) => {
        if (commLinkAudio) {
            commLinkAudio.srcObject = remoteStream;
            commLinkAudio.play().catch(e => {
                console.warn("Autoplay audio blocked, user click will unlock:", e);
                const unlock = () => {
                    if (commLinkAudio) commLinkAudio.play().catch(() => {});
                    window.removeEventListener('click', unlock);
                };
                window.addEventListener('click', unlock);
            });
        }
    });
    
    call.on('close', () => {
        showToast("Comm-Link ended.");
        endCommLink();
    });

    call.on('error', (err) => {
        console.error("Comm-Link call error:", err);
        showToast("Comm-Link disconnected.");
        endCommLink();
    });
}

function stopHostCaptureForLock() {
    // Voice-mask previews can own a raw microphone track and AudioContext even
    // when no call is active. Release those before closing per-guest calls.
    if (typeof cleanupVoiceProcessor === 'function') {
        try { cleanupVoiceProcessor(); } catch(e) {}
    }
    if ((typeof isScreenSharing !== 'undefined' && isScreenSharing) ||
        (typeof localScreenStream !== 'undefined' && localScreenStream)) {
        if (typeof stopScreenSharing === 'function') {
            try { stopScreenSharing(); } catch(e) {}
        }
        // Fallback for a failed stopScreenSharing call: never leave a capture
        // track live behind a locked session.
        if (typeof localScreenStream !== 'undefined' && localScreenStream) {
            try { localScreenStream.getTracks().forEach(t => t.stop()); } catch(e) {}
            localScreenStream = null;
        }
        if (typeof isScreenSharing !== 'undefined') isScreenSharing = false;
    }
    if (typeof localMediaStream !== 'undefined' && localMediaStream) {
        try { localMediaStream.getTracks().forEach(t => t.stop()); } catch(e) {}
        localMediaStream = null;
    }
    if (typeof inIntercom !== 'undefined') inIntercom = false;
    if (typeof btnIntercom !== 'undefined' && btnIntercom) {
        btnIntercom.style.color = '';
        btnIntercom.style.borderColor = '';
    }
    if (typeof localAudioStream !== 'undefined' && localAudioStream) {
        try { localAudioStream.getTracks().forEach(t => t.stop()); } catch(e) {}
        localAudioStream = null;
    }
    if (typeof activeCalls !== 'undefined' && activeCalls) {
        Object.keys(activeCalls).forEach(id => {
            if (typeof cleanupAudio === 'function') { try { cleanupAudio(id); } catch(e) {} }
            else {
                try { activeCalls[id].close(); } catch(e) {}
                delete activeCalls[id];
            }
        });
    }
    if (typeof intercomUsers !== 'undefined' && intercomUsers && typeof intercomUsers.clear === 'function') {
        intercomUsers.clear();
    }
    if (typeof window.stopSwarmEmulator === 'function') {
        try { window.stopSwarmEmulator(); } catch(e) {}
    }
    if (typeof nativeDecryptedCache !== 'undefined' && nativeDecryptedCache) {
        nativeDecryptedCache.clear();
    }
}

function revokeHostMediaForConnection(peerId) {
    if (!peerId) return;
    if (typeof activeScreenCalls !== 'undefined' && activeScreenCalls && activeScreenCalls[peerId]) {
        try { activeScreenCalls[peerId].close(); } catch(e) {}
        delete activeScreenCalls[peerId];
    }
    if (typeof currentCall !== 'undefined' && currentCall && currentCall.peer === peerId) {
        try { currentCall.close(); } catch(e) {}
        currentCall = null;
        try { endCommLink(); } catch(e) {}
    }
    if (typeof intercomUsers !== 'undefined' && intercomUsers) {
        intercomUsers.delete(peerId);
    }
    if (typeof cleanupAudio === 'function') {
        try { cleanupAudio(peerId); } catch(e) {}
    }
    if (typeof currentScreenSharerId !== 'undefined' && currentScreenSharerId === peerId) {
        currentScreenSharerId = null;
        if (typeof closeScreenShareViewer === 'function') { try { closeScreenShareViewer(); } catch(e) {} }
    }
}

function endCommLink() {
    if (currentCall) {
        try { currentCall.close(); } catch(e) {}
        currentCall = null;
    }
    cleanupVoiceProcessor();
    if (commLinkAudio) {
        try {
            commLinkAudio.pause();
            commLinkAudio.srcObject = null;
        } catch(e) {}
    }
    if (activeCallBanner) activeCallBanner.classList.add('hidden');

    isCallMuted = false;
    const callMuteLabel = document.getElementById('call-mute-label');
    const btnCallMute = document.getElementById('btn-call-mute');
    if (callMuteLabel) callMuteLabel.textContent = 'MUTE';
    if (btnCallMute) {
        btnCallMute.style.borderColor = 'rgba(255, 255, 255, 0.25)';
        btnCallMute.style.color = 'var(--text-main)';
    }

    const incomingModal = document.getElementById('incoming-call-modal');
    if (incomingModal) incomingModal.classList.add('hidden');
}

async function handleIncomingCall(call) {
    if (typeof isHost !== 'undefined' && isHost) {
        const isAuthPeer = Array.isArray(connections) && connections.some(c => c.peer === call.peer && c.isAuthenticated);
        if (!isAuthPeer) {
            try { call.close(); } catch (e) {}
            return;
        }
    } else {
        const isHostCaller = !!(hostConnection && hostConnection.open && call.peer === hostConnection.peer && isClientAuthenticated);
        const isAuthGuestCaller = isClientAuthenticated && isSwarmPeerAuthorized(call.peer);
        if (!isHostCaller && !isAuthGuestCaller) {
            try { call.close(); } catch (e) {}
            return;
        }
    }

    if (call.metadata && call.metadata.type === 'SCREEN_SHARE') {
        call.answer();
        let streamRelayed = false;

        const attachStream = (remoteStream) => {
            if (!remoteStream) return;
            if (typeof openScreenShareViewer === 'function') {
                openScreenShareViewer(remoteStream, call.metadata.sharerName || 'Peer', call.peer, false);
            }
        };

        if (call.remoteStream) {
            attachStream(call.remoteStream);
        }

        call.on('stream', (remoteStream) => {
            attachStream(remoteStream);
            if (typeof isHost !== 'undefined' && isHost && !streamRelayed) {
                streamRelayed = true;
                connections.filter(c => c.open && c.isAuthenticated && c.peer !== call.peer).forEach(c => {
                    const relayCall = peer.call(c.peer, remoteStream, {
                        metadata: { type: 'SCREEN_SHARE', sharerName: call.metadata.sharerName, sharerId: call.metadata.sharerId }
                    });
                    if (relayCall) {
                        activeScreenCalls[c.peer] = relayCall;
                        if (typeof optimizeScreenShareCall === 'function') optimizeScreenShareCall(relayCall);
                    }
                });
            }
        });
        call.on('close', () => {
            if (typeof closeScreenShareViewer === 'function') closeScreenShareViewer();
            if (typeof isHost !== 'undefined' && isHost && !isScreenSharing && typeof activeScreenCalls !== 'undefined') {
                Object.values(activeScreenCalls).forEach(rc => {
                    try { rc.close(); } catch (e) {}
                });
                activeScreenCalls = {};
                connections.forEach(c => {
                    if (c.open && c.isAuthenticated && c.peer !== call.peer) {
                        safeSend(c, { type: 'SCREEN_SHARE_STOPPED' });
                    }
                });
            }
            showToast("Screen stream ended by presenter.", "info");
        });
        call.on('error', (err) => {
            console.warn("Screen share call error:", err);
        });
        return;
    }

    if (call.metadata && call.metadata.type === 'EMULATOR') {
        call.answer();
        call.on('stream', (remoteStream) => {
            if (window.handleEmulatorStream) {
                window.handleEmulatorStream(remoteStream);
            }
        });
        return;
    }

    if (inIntercom && call.metadata && call.metadata.type === 'INTERCOM') {
        if (localAudioStream) {
            call.answer(localAudioStream);
            call.on('stream', (remoteStream) => playAudioStream(remoteStream, call.peer));
            call.on('close', () => cleanupAudio(call.peer));
            activeCalls[call.peer] = call;
        } else {
            try { call.close(); } catch(e) {}
        }
        return;
    }

    const callerName = (call.metadata && call.metadata.callerName) ||
                       (activePeers[call.peer] && activePeers[call.peer].alias) ||
                       (isHost ? 'Guest' : 'Host');

    playCyberChime(580, 'sine', 0.25);
    setTimeout(() => playCyberChime(720, 'sine', 0.3), 300);

    const incomingModal = document.getElementById('incoming-call-modal');
    const callerInfo = document.getElementById('incoming-caller-info');
    const voiceSelect = document.getElementById('incoming-voice-mask-select');
    const btnAccept = document.getElementById('btn-accept-incoming-call');
    const btnDecline = document.getElementById('btn-decline-incoming-call');

    let userDecision = null;
    if (incomingModal && callerInfo && btnAccept && btnDecline) {
        callerInfo.textContent = `Encrypted Comm-Link from "${callerName}"`;
        if (voiceSelect) voiceSelect.value = currentVoiceMask || 'robotic';
        incomingModal.classList.remove('hidden');

        userDecision = await new Promise((resolve) => {
            const onAccept = () => {
                cleanup();
                const chosenMask = voiceSelect ? voiceSelect.value : currentVoiceMask;
                resolve({ accepted: true, mask: chosenMask });
            };
            const onDecline = () => {
                cleanup();
                resolve({ accepted: false });
            };
            const onClose = () => {
                cleanup();
                resolve({ accepted: false, remoteCancelled: true });
            };

            function cleanup() {
                btnAccept.removeEventListener('click', onAccept);
                btnDecline.removeEventListener('click', onDecline);
                call.off('close', onClose);
                incomingModal.classList.add('hidden');
            }

            btnAccept.addEventListener('click', onAccept);
            btnDecline.addEventListener('click', onDecline);
            call.on('close', onClose);
        });
    } else {
        const accept = await cyberConfirm(
            `Incoming encrypted voice Comm-Link from "${callerName}". Would you like to connect?`,
            `INCOMING COMM-LINK: ${callerName}`
        );
        userDecision = { accepted: accept, mask: currentVoiceMask };
    }

    if (!userDecision || !userDecision.accepted) {
        try { call.close(); } catch(e) {}
        if (userDecision && userDecision.remoteCancelled) {
            showToast(`Comm-Link from ${callerName} cancelled by caller.`);
        } else {
            showToast(`Comm-Link from ${callerName} declined.`);
        }
        return;
    }

    currentVoiceMask = userDecision.mask || currentVoiceMask || 'robotic';

    if (currentCall && currentCall !== call) {
        try { currentCall.close(); } catch (e) {}
        currentCall = null;
    }

    let rawStream = null;
    try {
        rawStream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            }
        });
    } catch(err) {
        console.warn("Receiver microphone unavailable, connecting in Listen-Only mode:", err);
        showToast("Connected in Listen-Only mode (Microphone unavailable).");
    }

    try {
        if (rawStream) {
            const processedStream = await createVoiceProcessedStream(rawStream, currentVoiceMask);
            call.answer(processedStream);
        } else {
            call.answer();
        }
        currentCall = call;
        openWhisper(call.peer, callerName, 'var(--neon-green)');
        setupCallHandlers(call);

        const callLiveVoiceSelect = document.getElementById('call-live-voice-select');
        if (callLiveVoiceSelect) {
            callLiveVoiceSelect.value = currentVoiceMask;
        }
        isCallMuted = false;
        const callMuteLabel = document.getElementById('call-mute-label');
        if (callMuteLabel) callMuteLabel.textContent = 'MUTE';

        showToast(`Comm-Link established with ${callerName}! Mask: ${getVoiceMaskLabel(currentVoiceMask)}`);
    } catch(e) {
        console.error("Failed to answer call:", e);
        try { call.close(); } catch(err) {}
        showToast("Comm-Link connection failed.");
        endCommLink();
    }
}

async function initiateCommLink(targetId, targetAlias = 'Peer', targetColor = 'var(--neon-green)', voiceMask = currentVoiceMask) {
    if (!targetId) {
        showToast("No target peer selected for Comm-Link.");
        return;
    }
    if (targetId === (peer ? peer.id : null)) {
        showToast("Cannot call yourself.");
        return;
    }

    if (currentCall) {
        const dropCurrent = await cyberConfirm("A call is already active. Disconnect and start a new Comm-Link?", "CALL IN PROGRESS");
        if (!dropCurrent) return;
        endCommLink();
    }

    currentVoiceMask = voiceMask || currentVoiceMask || 'robotic';

    let rawStream = null;
    try {
        rawStream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            }
        });
    } catch(e) {
        console.error("Microphone access denied:", e);
        await cyberAlert("Microphone access is required to transmit your voice. Please enable microphone permissions in your browser.", "COMM-LINK ACCESS DENIED", true);
        return;
    }

    openWhisper(targetId, targetAlias, targetColor);
    showToast(`Calling ${targetAlias} with ${getVoiceMaskLabel(currentVoiceMask)}...`);

    try {
        const processedStream = await createVoiceProcessedStream(rawStream, currentVoiceMask);
        currentCall = peer.call(targetId, processedStream, {
            metadata: {
                type: 'comm_link',
                callerId: peer.id,
                callerName: getMyAlias()
            }
        });
        setupCallHandlers(currentCall);

        const callLiveVoiceSelect = document.getElementById('call-live-voice-select');
        if (callLiveVoiceSelect) {
            callLiveVoiceSelect.value = currentVoiceMask;
        }
        isCallMuted = false;
        const callMuteLabel = document.getElementById('call-mute-label');
        if (callMuteLabel) callMuteLabel.textContent = 'MUTE';
    } catch(e) {
        console.error("peer.call failed:", e);
        await cyberAlert("Failed to establish P2P call: " + e.message, "COMM-LINK ERROR", true);
        endCommLink();
    }
}

// Android/Chromium Share Target files stay queued until the host's local file
// library has saved them. Stable row IDs make a retry after a reload harmless.
async function importPendingShareFiles() {
    const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('LocalCastShareDB', 1);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains('shares')) req.result.createObjectStore('shares');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    try {
        const transactBatches = (transform, migrateLegacy = false) => new Promise((resolve, reject) => {
            const tx = db.transaction('shares', 'readwrite');
            const store = tx.objectStore('shares');
            let result = [];
            const get = store.get('pending_batches');
            get.onsuccess = () => {
                const batches = Array.isArray(get.result) ? get.result : [];
                if (!migrateLegacy) {
                    result = transform(batches);
                    store.put(result, 'pending_batches');
                    return;
                }
                const legacy = store.get('pending_files');
                legacy.onsuccess = () => {
                    if (Array.isArray(legacy.result) && legacy.result.length) {
                        batches.push({ id: crypto.randomUUID(), files: legacy.result });
                        store.delete('pending_files');
                        store.put(batches, 'pending_batches');
                    }
                    result = batches;
                };
            };
            tx.oncomplete = () => resolve(result);
            tx.onabort = () => reject(tx.error);
            tx.onerror = () => reject(tx.error);
        });
        const batches = await transactBatches(null, true);
        if (!batches.length || !isHost) return;
        const added = [];
        for (const batch of batches) {
            for (const [index, file] of (batch.files || []).entries()) {
                if (!file || typeof file.arrayBuffer !== 'function') continue;
                const id = 'share_' + batch.id + '_' + index;
                if (vfs.findNode(id)) continue;
                let thumbnail = null, sha256 = null;
                try { thumbnail = await generateThumbnail(file); } catch (e) {}
                try { sha256 = await computeSha256Hex(file); } catch (e) {}
                added.push(vfs.addNode(vfs.root, {
                    id, name: file.name || 'shared_file', type: 'file',
                    size: file.size || 0, mime: file.type || 'application/octet-stream',
                    fileObj: file, thumbnail, sha256, createdAt: Date.now()
                }));
            }
        }
        if (added.length && !await saveVFSToDB(true)) {
            const addedIds = new Set(added.map(node => node.id));
            vfs.root.children = vfs.root.children.filter(node => !addedIds.has(node.id));
            renderHostExplorer();
            showToast('Could not save shared files. They are still queued; free some storage and reopen Local-Cast.', 'warning');
            return;
        }
        const finished = new Set(batches.map(batch => batch.id));
        await transactBatches(current => current.filter(batch => !finished.has(batch.id)));
        renderHostExplorer();
        broadcastTree();
        if (added.length) showToast(`Imported ${added.length} shared file(s)!`, 'success');
    } finally {
        db.close();
    }
}
