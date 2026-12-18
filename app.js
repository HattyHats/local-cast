// --- DOM Elements & Global State ---
let contextTargetId = null;

// --- SECURITY & SANITIZATION UTILITIES ---
function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sanitizeCssColor(color) {
    if (typeof color !== 'string') return 'var(--neon-blue)';
    const trimmed = color.trim();
    if (/^#([0-9a-fA-F]{3,8})$/.test(trimmed) || 
        /^rgba?\([0-9,.\s%]+\)$/.test(trimmed) || 
        /^hsla?\([0-9,.\s%]+\)$/.test(trimmed) || 
        /^var\(--[a-zA-Z0-9_-]+\)$/.test(trimmed) ||
        /^[a-zA-Z]{3,20}$/.test(trimmed)) {
        return trimmed;
    }
    return 'var(--neon-blue)';
}

function sanitizeThumbnailUrl(thumb) {
    if (typeof thumb !== 'string') return null;
    const trimmed = thumb.trim();
    // Only accept a complete base64 image payload. Prefix checks alone let a
    // crafted string close the attribute/background-image context and inject
    // markup when a remote peer supplies a thumbnail.
    const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
    if (!match || match[2].length > 4 * 1024 * 1024) return null;
    return `data:image/${match[1]};base64,${match[2]}`;
}

function sanitizeAvatarUrl(avatar) {
    if (typeof avatar !== 'string') return null;
    const trimmed = avatar.trim();
    if (trimmed.length > 2 * 1024 * 1024) return null;
    if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return trimmed;
    // The built-in emoji avatars are URL-encoded SVG data URIs. Disallow unencoded
    // CSS delimiters (parentheses, commas, quotes) so url(...) injection is impossible.
    if (/^data:image\/svg\+xml;utf8,[A-Za-z0-9%._~!$&=:@/?+-]+$/.test(trimmed)) return trimmed;
    // Allow only bundled same-origin avatar assets, never arbitrary remote URLs.
    if (/^(\.\/)?(hat-logo\.png|icon-\d+\.png|apple-touch-icon\.png)$/.test(trimmed)) return trimmed;
    return null;
}

function sanitizeWhiteboardImageUrl(imgUrl) {
    if (typeof imgUrl !== 'string') return null;
    const trimmed = imgUrl.trim();
    if (trimmed.length > 8 * 1024 * 1024) return null;
    const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/.exec(trimmed);
    if (!match) return null;
    return `data:image/${match[1] === 'jpg' ? 'jpeg' : match[1]};base64,${match[2].replace(/\s+/g, '')}`;
}

function sanitizePadFile(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = typeof raw.id === 'string' ? raw.id : '';
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return null;
    return {
        id,
        name: sanitizeFilename(typeof raw.name === 'string' ? raw.name : 'notes.txt'),
        content: typeof raw.content === 'string' ? raw.content : '',
        rev: Number(raw.rev) || 0
    };
}

function sanitizeFilename(name) {
    if (typeof name !== 'string') return 'file';
    let clean = name.replace(/[\/\\]/g, '_').replace(/[\x00-\x1F\x7F<>:"|?*]/g, '').trim();
    if (clean === '.' || clean === '..' || clean === '') clean = 'file_' + Date.now();
    return clean.substring(0, 255);
}

function safeSend(conn, payload) {
    if (!conn || !conn.open) return false;
    try {
        conn.send(payload);
        return true;
    } catch(err) {
        console.warn("safeSend warning (connection lost or closing):", err);
        return false;
    }
}

// --- CYBER DIALOG SYSTEM (Non-blocking replacements for alert, confirm, prompt) ---
const cyberDialogModal = document.getElementById('cyber-dialog-modal');
const cyberDialogTitle = document.getElementById('cyber-dialog-title');
const cyberDialogMessage = document.getElementById('cyber-dialog-message');
const cyberDialogInputContainer = document.getElementById('cyber-dialog-input-container');
const cyberDialogInput = document.getElementById('cyber-dialog-input');
const btnCyberConfirm = document.getElementById('btn-cyber-confirm');
const btnCyberCancel = document.getElementById('btn-cyber-cancel');
const cyberDialogIcon = document.getElementById('cyber-dialog-icon');

let sharedChimeAudioCtx = null;
function getSharedChimeAudioCtx() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedChimeAudioCtx || sharedChimeAudioCtx.state === 'closed') {
        sharedChimeAudioCtx = new AudioCtx();
    }
    if (sharedChimeAudioCtx.state === 'suspended') {
        sharedChimeAudioCtx.resume().catch(() => {});
    }
    return sharedChimeAudioCtx;
}

function playCyberChime(freq = 880, type = 'sine', duration = 0.25) {
    try {
        if (localStorage.getItem('localcast_sound_muted') === 'true') return;
        const audioCtx = getSharedChimeAudioCtx();
        if (!audioCtx) return;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.5, audioCtx.currentTime + duration);
        gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.onended = () => {
            try { osc.disconnect(); gain.disconnect(); } catch (e) {}
        };
        osc.start();
        osc.stop(audioCtx.currentTime + duration);
    } catch (e) {}
}

let cyberDialogChain = Promise.resolve();

function enqueueCyberDialog(executor) {
    const next = cyberDialogChain.then(() => new Promise(executor));
    cyberDialogChain = next.catch(() => {});
    return next;
}

function cyberAlert(message, title = 'SECURITY NOTICE', isDanger = false) {
    return enqueueCyberDialog((resolve) => {
        if (!cyberDialogModal) {
            showToast(message);
            return resolve();
        }
        cyberDialogTitle.textContent = title;
        cyberDialogMessage.textContent = message;
        if (cyberDialogInputContainer) cyberDialogInputContainer.classList.add('hidden');
        if (btnCyberCancel) btnCyberCancel.classList.add('hidden');
        if (btnCyberConfirm) {
            btnCyberConfirm.textContent = 'ACKNOWLEDGE';
            if (isDanger) {
                btnCyberConfirm.style.borderColor = 'var(--neon-red)';
                btnCyberConfirm.style.color = 'var(--neon-red)';
            } else {
                btnCyberConfirm.style.borderColor = 'var(--neon-blue)';
                btnCyberConfirm.style.color = 'var(--neon-blue)';
            }
        }
        if (cyberDialogIcon) {
            if (isDanger) cyberDialogIcon.classList.add('danger');
            else cyberDialogIcon.classList.remove('danger');
        }
        cyberDialogModal.classList.remove('hidden');
        playCyberChime(440, 'triangle', 0.2);

        const onConfirm = () => {
            if (btnCyberConfirm) btnCyberConfirm.removeEventListener('click', onConfirm);
            window.removeEventListener('keydown', onKey);
            cyberDialogModal.classList.add('hidden');
            setTimeout(resolve, 80);
        };
        const onKey = (e) => {
            // Enter belongs to the focused button. Handling it here would also
            // catch the key event that opened the dialog and auto-acknowledge it.
            if (e.key === 'Escape') {
                e.preventDefault();
                onConfirm();
            }
        };
        window.addEventListener('keydown', onKey);
        if (btnCyberConfirm) btnCyberConfirm.addEventListener('click', onConfirm, { once: true });
        else setTimeout(onConfirm, 80);
    });
}

function cyberConfirm(message, title = 'SECURITY CONFIRMATION', isDanger = false) {
    return enqueueCyberDialog((resolve) => {
        if (!cyberDialogModal) {
            return resolve(window.confirm(message));
        }
        cyberDialogTitle.textContent = title;
        cyberDialogMessage.textContent = message;
        if (cyberDialogInputContainer) cyberDialogInputContainer.classList.add('hidden');
        if (btnCyberCancel) {
            btnCyberCancel.classList.remove('hidden');
            btnCyberCancel.textContent = 'CANCEL';
        }
        if (btnCyberConfirm) {
            btnCyberConfirm.textContent = 'PROCEED';
            if (isDanger) {
                btnCyberConfirm.style.borderColor = 'var(--neon-red)';
                btnCyberConfirm.style.color = 'var(--neon-red)';
            } else {
                btnCyberConfirm.style.borderColor = 'var(--neon-blue)';
                btnCyberConfirm.style.color = 'var(--neon-blue)';
            }
        }
        if (cyberDialogIcon) {
            if (isDanger) cyberDialogIcon.classList.add('danger');
            else cyberDialogIcon.classList.remove('danger');
        }
        cyberDialogModal.classList.remove('hidden');
        playCyberChime(520, 'sine', 0.15);

        const cleanup = (result) => {
            if (btnCyberConfirm) btnCyberConfirm.removeEventListener('click', onConfirm);
            if (btnCyberCancel) btnCyberCancel.removeEventListener('click', onCancel);
            window.removeEventListener('keydown', onKey);
            cyberDialogModal.classList.add('hidden');
            setTimeout(() => resolve(result), 80);
        };
        const onConfirm = () => cleanup(true);
        const onCancel = () => cleanup(false);
        const onKey = (e) => {
            // Enter is intentionally left to the focused button. If the same Enter
            // that opened this dialog reached this handler, it would confirm before
            // the Cancel default could run.
            if (e.key === 'Escape') { e.preventDefault(); cleanup(false); }
        };

        window.addEventListener('keydown', onKey);
        if (btnCyberConfirm) btnCyberConfirm.addEventListener('click', onConfirm);
        if (btnCyberCancel) btnCyberCancel.addEventListener('click', onCancel);
    });
}

function cyberPrompt(message, defaultValue = '', title = 'INPUT REQUIRED') {
    return enqueueCyberDialog((resolve) => {
        if (!cyberDialogModal) {
            return resolve(window.prompt(message, defaultValue));
        }
        cyberDialogTitle.textContent = title;
        cyberDialogMessage.textContent = message;
        if (cyberDialogInputContainer) cyberDialogInputContainer.classList.remove('hidden');
        if (cyberDialogInput) cyberDialogInput.value = defaultValue;
        if (btnCyberCancel) {
            btnCyberCancel.classList.remove('hidden');
            btnCyberCancel.textContent = 'CANCEL';
        }
        if (btnCyberConfirm) {
            btnCyberConfirm.textContent = 'SUBMIT';
            btnCyberConfirm.style.borderColor = 'var(--neon-blue)';
            btnCyberConfirm.style.color = 'var(--neon-blue)';
        }
        if (cyberDialogIcon) cyberDialogIcon.classList.remove('danger');
        cyberDialogModal.classList.remove('hidden');
        if (cyberDialogInput) {
            cyberDialogInput.value = defaultValue;
            setTimeout(() => cyberDialogInput.focus(), 50);
        }
        playCyberChime(600, 'sine', 0.15);

        let closed = false;
        const cleanup = (val) => {
            if (closed) return;
            closed = true;
            if (btnCyberConfirm) btnCyberConfirm.removeEventListener('click', onConfirm);
            if (btnCyberCancel) btnCyberCancel.removeEventListener('click', onCancel);
            if (cyberDialogInput) {
                cyberDialogInput.removeEventListener('keydown', onKey);
                cyberDialogInput.value = ''; // never leave a typed secret in the DOM
            }
            window.removeEventListener('keydown', onWindowKey);
            cyberDialogModal.classList.add('hidden');
            setTimeout(() => resolve(val), 80);
        };
        const onConfirm = () => cleanup(cyberDialogInput ? cyberDialogInput.value : '');
        const onCancel = () => cleanup(null);
        const onKey = (e) => {
            if (e.key === 'Enter') cleanup(cyberDialogInput ? cyberDialogInput.value : '');
            if (e.key === 'Escape') cleanup(null);
        };
        const onWindowKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); cleanup(null); }
        };

        if (btnCyberConfirm) btnCyberConfirm.addEventListener('click', onConfirm);
        if (btnCyberCancel) btnCyberCancel.addEventListener('click', onCancel);
        if (cyberDialogInput) cyberDialogInput.addEventListener('keydown', onKey);
        window.addEventListener('keydown', onWindowKey);
    });
}

// v14 DOM Elements
const btnChatToggle = document.getElementById('btn-chat-toggle');
const chatSidebar = document.getElementById('chat-sidebar');
const btnCloseChat = document.getElementById('btn-close-chat');
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const btnSendChat = document.getElementById('btn-send-chat');

const editorModal = document.getElementById('editor-modal');
const editorFilename = document.getElementById('editor-filename');
const editorTextarea = document.getElementById('editor-textarea');
let currentEditorFileId = null;
const btnSaveNote = document.getElementById('btn-save-note');
const btnCloseEditor = document.getElementById('btn-close-editor');


const contextMenu = document.getElementById('context-menu');
const ctxRename = document.getElementById('ctx-rename');
const ctxDelete = document.getElementById('ctx-delete');
const ctxLock = document.getElementById('ctx-lock');
const ctxOpen = document.getElementById('ctx-open');
const ctxDownload = document.getElementById('ctx-download');
const ctxMagicLink = document.getElementById('ctx-magic-link');
const folderPasswordModal = document.getElementById('folder-password-modal');
const folderPasswordInput = document.getElementById('folder-password-input');
const btnSubmitFolderPassword = document.getElementById('btn-submit-folder-password');
const btnCancelFolderPassword = document.getElementById('btn-cancel-folder-password');
const folderPasswordError = document.getElementById('folder-password-error');
let activeAuthFolderId = null;
let autoEnterFolderId = null;
const chatBadge = document.getElementById('chat-badge');
const toastContainer = document.getElementById('toast-container');

let lastToastMsg = '';
let lastToastTime = 0;

function showToast(message) {
    if (!toastContainer || !message) return;
    const now = Date.now();
    if (message === lastToastMsg && (now - lastToastTime) < 2000) {
        return; // Suppress duplicate toast message within 2 seconds
    }
    lastToastMsg = message;
    lastToastTime = now;

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    toastContainer.appendChild(toast);
    
    // Play a subtle ding sound
    playCyberChime(880, 'sine', 0.15);
    
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(20px)';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function notifyFileAdded(filename, targetNode = null) {
    showToast(`New file: ${filename}`);
    // Never announce a file that lives inside a Dead Drop to the room by name.
    if (isNodeConcealed(targetNode)) return;
    if (isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated) safeSend(c, { type: 'FILE_ADDED_TOAST', filename });
        });
    }
}

const bootSequence = document.getElementById('boot-sequence');
const appWrapper = document.getElementById('app-wrapper');

try {
    if (typeof localforage !== 'undefined') {
        localforage.config({ name: "LocalCast" });
    }
} catch (e) {
    console.warn("LocalForage config failed:", e);
}
const CHUNK_SIZE = 60 * 1024; // 60 KB optimized for maximum WebRTC DataChannel packet throughput
const incomingTransfers = {};

const hostView = document.getElementById('host-view');
const clientView = document.getElementById('client-view');
const guestView = document.getElementById('guest-view');

const statusIndicator = document.getElementById('status-indicator');
const statusDot = statusIndicator ? statusIndicator.querySelector('.status-dot') : null;
const statusText = statusIndicator ? statusIndicator.querySelector('.status-text') : null;

const btnLock = document.getElementById('btn-lock');
const iconUnlocked = document.querySelector('.icon-unlocked');
const iconLocked = document.querySelector('.icon-locked');
const passwordModal = document.getElementById('password-modal');
const clientPasswordInput = document.getElementById('client-password');
const btnSubmitPassword = document.getElementById('btn-submit-password');
const passwordError = document.getElementById('password-error');

const previewModal = document.getElementById('preview-modal');

const btnStreamDirect = document.getElementById('btn-stream-direct');

const btnRadar = document.getElementById('btn-radar');
const radarModal = document.getElementById('radar-modal');
const btnCloseRadar = document.getElementById('btn-close-radar');
const radarCanvas = document.getElementById('radar-canvas');

const whisperModal = document.getElementById('whisper-modal');
const btnCloseWhisper = document.getElementById('btn-close-whisper');
const whisperMessages = document.getElementById('whisper-messages');
const whisperInput = document.getElementById('whisper-input');
const whisperForm = document.getElementById('whisper-form');

let radarBlips = [];
// Host-view-only toggle for Dead Drop folders. Guests never see or receive hidden
// nodes: getTree() and isNodeAuthorizedForConnection() ignore this flag entirely.
let hostRevealDeadDrops = false;
let activePeers = {};
let whisperTarget = null;

const btnStartCall = document.getElementById('btn-start-call');
const btnEndCall = document.getElementById('btn-end-call');
const activeCallBanner = document.getElementById('active-call-banner');
const commLinkAudio = document.getElementById('comm-link-audio');
let currentCall = null;
let localMediaStream = null;

const mediaModal = document.getElementById('media-modal');
const btnCloseMedia = document.getElementById('btn-close-media');
const mediaTitle = document.getElementById('media-title');
const mediaContainer = document.getElementById('media-container');
const btnDownloadMedia = document.getElementById('btn-download-media');

const btnClosePreview = document.getElementById('btn-close-preview');
const previewFilename = document.getElementById('preview-filename');
const previewMeta = document.getElementById('preview-meta');
const btnRequestFile = document.getElementById('btn-request-file');
const btnDownloadDirect = document.getElementById('btn-download-direct');
let activePreviewFileId = null;

// Host Action Elements
const shareModal = document.getElementById('share-modal');
const btnShareServer = document.getElementById('btn-share-server');
const btnCloseShare = document.getElementById('btn-close-share');
const btnDoneShare = document.getElementById('btn-done-share');
const btnNewFolder = document.getElementById('btn-new-folder');
const createFolderModal = document.getElementById('create-folder-modal');
const btnCloseCreateFolder = document.getElementById('btn-close-create-folder');
const btnConfirmCreateFolder = document.getElementById('btn-confirm-create-folder');
const createFolderNameInput = document.getElementById('create-folder-name');
const createFolderVaultSettings = document.getElementById('create-vault-settings');
const createFolderNuclearSettings = document.getElementById('create-nuclear-settings');
const createFolderVaultPassInput = document.getElementById('create-folder-vault-pass');
const createFolderNuclearVotesInput = document.getElementById('create-folder-nuclear-votes');
const createFolderNuclearPinInput = document.getElementById('create-folder-nuclear-pin');

const vaultPasswordModal = document.getElementById('vault-password-modal');
const btnCloseVaultModal = document.getElementById('btn-close-vault-modal');
const btnConfirmVaultPassword = document.getElementById('btn-confirm-vault-password');
const vaultPasswordInput = document.getElementById('vault-password-input');
const btnVaultBiometric = document.getElementById('btn-vault-biometric');
const vaultBiometricLabel = document.getElementById('vault-biometric-label');

let unlockedVaults = {}; // mapping: folderId -> password
let nuclearUnlocked = new Set(); // folderIds unlocked by a nuclear quorum (host session)
let activeNuclearVotes = {}; // mapping: folderId -> Set of peerIds
let nuclearVoteTimers = {}; // mapping: folderId_peerId -> timeoutId

// --- BIOMETRIC / WEBAUTHN UNLOCK & FOLDER SECURITY LOGIC ---
const vaultPasswordModalTitle = document.getElementById('vault-password-modal-title');
const btnFolderBiometric = document.getElementById('btn-folder-biometric');
const folderBiometricLabel = document.getElementById('folder-biometric-label');
const btnCloseFolderPasswordTop = document.getElementById('btn-close-folder-password-top');

const setFolderPasswordModal = document.getElementById('set-folder-password-modal');
const setFolderPasswordTitle = document.getElementById('set-folder-password-title');
const setFolderPasswordDesc = document.getElementById('set-folder-password-desc');
const setFolderPasswordInput = document.getElementById('set-folder-password-input');
const btnConfirmSetFolderPassword = document.getElementById('btn-confirm-set-folder-password');
const btnSetFolderBiometric = document.getElementById('btn-set-folder-biometric');
const setFolderBiometricLabel = document.getElementById('set-folder-biometric-label');
const setFolderRemoveContainer = document.getElementById('set-folder-remove-container');
const btnRemoveFolderPassword = document.getElementById('btn-remove-folder-password');
const btnCloseSetFolderPassword = document.getElementById('btn-close-set-folder-password');
let targetLockFolderNode = null;

function isWebAuthnSupported() {
    return !!(window.isSecureContext && window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
}

function updateVaultBiometricUI(isSetupMode = false) {
    if (!btnVaultBiometric || !vaultBiometricLabel) return;
    btnVaultBiometric.style.display = 'flex';
    const hasEnrollment = !!localStorage.getItem('localcast_vault_biometric');
    if (!isWebAuthnSupported()) {
        vaultBiometricLabel.textContent = "TOUCH ID / FACE ID (SECURE CONTEXT ONLY)";
        btnVaultBiometric.style.borderColor = "var(--border-color)";
        btnVaultBiometric.style.color = "var(--text-muted)";
    } else if (hasEnrollment) {
        vaultBiometricLabel.textContent = isSetupMode ? "USE SAVED BIOMETRICS" : "TOUCH ID / FACE ID UNLOCK";
        btnVaultBiometric.style.borderColor = "var(--neon-green)";
        btnVaultBiometric.style.color = "var(--neon-green)";
    } else {
        vaultBiometricLabel.textContent = "LINK TOUCH ID / FACE ID";
        btnVaultBiometric.style.borderColor = "var(--neon-blue)";
        btnVaultBiometric.style.color = "var(--neon-blue)";
    }
}

function updateFolderBiometricUI() {
    if (!btnFolderBiometric || !folderBiometricLabel) return;
    btnFolderBiometric.style.display = 'flex';
    const hasEnrollment = !!localStorage.getItem('localcast_vault_biometric');
    if (!isWebAuthnSupported()) {
        folderBiometricLabel.textContent = "TOUCH ID / FACE ID (SECURE CONTEXT ONLY)";
        btnFolderBiometric.style.borderColor = "var(--border-color)";
        btnFolderBiometric.style.color = "var(--text-muted)";
    } else if (hasEnrollment) {
        folderBiometricLabel.textContent = "TOUCH ID / FACE ID UNLOCK";
        btnFolderBiometric.style.borderColor = "var(--neon-green)";
        btnFolderBiometric.style.color = "var(--neon-green)";
    } else {
        folderBiometricLabel.textContent = "LINK TOUCH ID / FACE ID";
        btnFolderBiometric.style.borderColor = "var(--neon-blue)";
        btnFolderBiometric.style.color = "var(--neon-blue)";
    }
}

function updateSetFolderBiometricUI() {
    if (!btnSetFolderBiometric || !setFolderBiometricLabel) return;
    btnSetFolderBiometric.style.display = 'flex';
    const hasEnrollment = !!localStorage.getItem('localcast_vault_biometric');
    if (!isWebAuthnSupported()) {
        setFolderBiometricLabel.textContent = "TOUCH ID / FACE ID (SECURE CONTEXT ONLY)";
        btnSetFolderBiometric.style.borderColor = "var(--border-color)";
        btnSetFolderBiometric.style.color = "var(--text-muted)";
    } else if (hasEnrollment) {
        setFolderBiometricLabel.textContent = "USE SAVED BIOMETRICS";
        btnSetFolderBiometric.style.borderColor = "var(--neon-green)";
        btnSetFolderBiometric.style.color = "var(--neon-green)";
    } else {
        setFolderBiometricLabel.textContent = "LINK TOUCH ID / FACE ID";
        btnSetFolderBiometric.style.borderColor = "var(--neon-blue)";
        btnSetFolderBiometric.style.color = "var(--neon-blue)";
    }
}

async function enrollVaultBiometric(password) {
    if (!isWebAuthnSupported()) {
        await cyberAlert("Biometric registration (Touch ID / Face ID) requires accessing LocalCast via localhost or HTTPS. In plain HTTP, browsers restrict biometric APIs.", "SECURITY REQUIREMENT");
        return false;
    }
    try {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const userId = crypto.getRandomValues(new Uint8Array(16));
        const credential = await navigator.credentials.create({
            publicKey: {
                challenge,
                rp: { name: "LocalCast Mesh Security", id: window.location.hostname || "localhost" },
                user: { id: userId, name: "localcast_user", displayName: "LocalCast Master" },
                pubKeyCredParams: [{ alg: -7, type: "public-key" }, { alg: -257, type: "public-key" }],
                authenticatorSelection: {
                    authenticatorAttachment: "platform",
                    userVerification: "preferred"
                },
                timeout: 60000
            }
        });
        if (credential) {
            const enc = new TextEncoder();
            const salt = crypto.getRandomValues(new Uint8Array(16));
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const rawKey = await crypto.subtle.digest('SHA-256', enc.encode(credential.id));
            const cryptoKey = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
            const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, enc.encode(password));
            
            const record = {
                credId: credential.id,
                rawId: credential.rawId ? Array.from(new Uint8Array(credential.rawId)) : null,
                iv: Array.from(iv),
                salt: Array.from(salt),
                cipher: Array.from(new Uint8Array(encrypted))
            };
            localStorage.setItem('localcast_vault_biometric', JSON.stringify(record));
            updateVaultBiometricUI();
            updateFolderBiometricUI();
            updateSetFolderBiometricUI();
            return true;
        }
    } catch(err) {
        console.warn("Biometric enrollment error:", err);
    }
    return false;
}

async function authenticateVaultBiometric() {
    if (!isWebAuthnSupported()) {
        await cyberAlert("Biometric unlock requires accessing LocalCast securely via localhost or HTTPS.", "SECURITY REQUIREMENT");
        return null;
    }
    const raw = localStorage.getItem('localcast_vault_biometric');
    if (!raw) return null;
    let record;
    try {
        record = JSON.parse(raw);
    } catch(e) {
        return null;
    }
    try {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const publicKeyOpts = {
            challenge,
            userVerification: "preferred",
            timeout: 60000
        };
        if (Array.isArray(record.rawId) && record.rawId.length > 0) {
            publicKeyOpts.allowCredentials = [{
                type: 'public-key',
                id: new Uint8Array(record.rawId),
                transports: ['internal', 'hybrid']
            }];
        }
        const assertion = await navigator.credentials.get({
            publicKey: publicKeyOpts
        });
        if (assertion) {
            const enc = new TextEncoder();
            const rawKey = await crypto.subtle.digest('SHA-256', enc.encode(record.credId));
            const cryptoKey = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
            const decrypted = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: new Uint8Array(record.iv) },
                cryptoKey,
                new Uint8Array(record.cipher)
            );
            return new TextDecoder().decode(decrypted);
        }
    } catch(err) {
        console.warn("Biometric authentication error:", err);
        showToast("Biometric verification cancelled or not recognized.", "warning");
    }
    return null;
}

if (btnVaultBiometric) {
    btnVaultBiometric.addEventListener('click', async () => {
        if (!isWebAuthnSupported()) {
            await cyberAlert("Biometric authentication (Touch ID / Face ID) is supported when LocalCast is accessed via localhost or HTTPS. On plain HTTP over LAN, please enter the password directly.", "BIOMETRIC NOT AVAILABLE ON HTTP");
            return;
        }
        const hasEnrollment = !!localStorage.getItem('localcast_vault_biometric');
        if (hasEnrollment) {
            showToast("Verifying Touch ID / Face ID...", "info");
            const pass = await authenticateVaultBiometric();
            if (pass) {
                vaultPasswordInput.value = pass;
                btnConfirmVaultPassword.click();
                showToast("🔓 Vault unlocked via Biometrics!", "success");
            }
        } else {
            const pass = vaultPasswordInput.value.trim();
            if (!pass) {
                await cyberAlert("Enter your vault password once in the field above, then tap this button to link Touch ID / Face ID for 1-tap unlocking in the future!", "BIOMETRIC ENROLLMENT");
                return;
            }
            showToast("Linking Touch ID / Face ID...", "info");
            const ok = await enrollVaultBiometric(pass);
            if (ok) {
                showToast("🔐 Touch ID / Face ID linked! Unlocking vault...", "success");
                btnConfirmVaultPassword.click();
            } else {
                showToast("Biometric enrollment cancelled.", "warning");
            }
        }
    });
}

if (btnFolderBiometric) {
    btnFolderBiometric.addEventListener('click', async () => {
        if (!isWebAuthnSupported()) {
            await cyberAlert("Biometric authentication requires localhost or HTTPS. On plain HTTP over LAN, please enter the folder password directly.", "BIOMETRIC NOT AVAILABLE ON HTTP");
            return;
        }
        const hasEnrollment = !!localStorage.getItem('localcast_vault_biometric');
        if (hasEnrollment) {
            showToast("Verifying Touch ID / Face ID...", "info");
            const pass = await authenticateVaultBiometric();
            if (pass) {
                folderPasswordInput.value = pass;
                btnSubmitFolderPassword.click();
                showToast("🔓 Folder unlocked via Biometrics!", "success");
            }
        } else {
            const pass = folderPasswordInput.value.trim();
            if (!pass) {
                await cyberAlert("Enter the folder password once in the field above, then tap this button to link Touch ID / Face ID for 1-tap unlocking in the future!", "BIOMETRIC ENROLLMENT");
                return;
            }
            showToast("Linking Touch ID / Face ID...", "info");
            const ok = await enrollVaultBiometric(pass);
            if (ok) {
                showToast("🔐 Touch ID / Face ID linked! Unlocking folder...", "success");
                btnSubmitFolderPassword.click();
            } else {
                showToast("Biometric enrollment cancelled.", "warning");
            }
        }
    });
}

if (btnCloseFolderPasswordTop) {
    btnCloseFolderPasswordTop.addEventListener('click', () => {
        if (folderPasswordModal) folderPasswordModal.classList.add('hidden');
    });
}

if (btnSetFolderBiometric) {
    btnSetFolderBiometric.addEventListener('click', async () => {
        if (!isWebAuthnSupported()) {
            await cyberAlert("Biometric authentication requires localhost or HTTPS. On plain HTTP over LAN, please type the password directly.", "BIOMETRIC NOT AVAILABLE ON HTTP");
            return;
        }
        const hasEnrollment = !!localStorage.getItem('localcast_vault_biometric');
        if (hasEnrollment) {
            showToast("Verifying Touch ID / Face ID...", "info");
            const pass = await authenticateVaultBiometric();
            if (pass) {
                setFolderPasswordInput.value = pass;
                showToast("🔑 Password filled from Biometrics!", "success");
            }
        } else {
            const pass = setFolderPasswordInput.value.trim();
            if (!pass) {
                await cyberAlert("Enter a password for this folder in the field above, then tap this button to link Touch ID / Face ID!", "BIOMETRIC ENROLLMENT");
                return;
            }
            showToast("Linking Touch ID / Face ID...", "info");
            const ok = await enrollVaultBiometric(pass);
            if (ok) {
                showToast("🔐 Touch ID / Face ID linked for folder protection!", "success");
            } else {
                showToast("Biometric enrollment cancelled.", "warning");
            }
        }
    });
}

async function rekeyVaultChildren(folderNode, oldPass, newPass) {
    if (!folderNode || !Array.isArray(folderNode.children)) return;
    for (const child of folderNode.children) {
        if (child.type === 'file' && child.fileObj && !child.isNative) {
            try {
                let plainBuf;
                if (child.isEncrypted && oldPass && child.salt && child.iv) {
                    const encBuf = await child.fileObj.arrayBuffer();
                    plainBuf = await decryptFile(encBuf, oldPass, child.salt, child.iv);
                } else if (!child.isEncrypted) {
                    plainBuf = await child.fileObj.arrayBuffer();
                }
                if (plainBuf) {
                    if (newPass) {
                        const encData = await encryptFile(plainBuf, newPass);
                        child.fileObj = new Blob([encData.encrypted], { type: 'application/octet-stream' });
                        child.size = child.fileObj.size;
                        child.isEncrypted = true;
                        child.salt = encData.salt;
                        child.iv = encData.iv;
                        child.sha256 = null;
                    } else {
                        child.fileObj = new Blob([plainBuf], { type: child.mime || 'application/octet-stream' });
                        child.size = child.fileObj.size;
                        child.isEncrypted = false;
                        delete child.salt;
                        delete child.iv;
                        child.sha256 = null;
                    }
                    if (typeof purgeSwarmCacheForFileIds === 'function') {
                        purgeSwarmCacheForFileIds([child.id]);
                    }
                }
            } catch (e) {
                console.warn("Vault file rekey warning:", child.name, e);
            }
        } else if (child.type === 'folder' && !child.isVault) {
            await rekeyVaultChildren(child, oldPass, newPass);
        }
    }
}

if (btnConfirmSetFolderPassword) {
    btnConfirmSetFolderPassword.addEventListener('click', async () => {
        if (!targetLockFolderNode) return;
        const pass = setFolderPasswordInput.value.trim();
        if (!pass && !targetLockFolderNode.password) {
            cyberAlert("Please enter a password to lock this folder.", "PASSWORD REQUIRED", true);
            return;
        }
        if (pass) {
            const oldPass = unlockedVaults[targetLockFolderNode.id] || targetLockFolderNode.password;
            if (targetLockFolderNode.isVault && oldPass && oldPass !== pass) {
                await rekeyVaultChildren(targetLockFolderNode, oldPass, pass);
            }
            targetLockFolderNode.password = pass;
            targetLockFolderNode.isLocked = true;
            unlockedVaults[targetLockFolderNode.id] = pass;
            connections.forEach(c => {
                if (c.unlockedFolders) c.unlockedFolders.delete(targetLockFolderNode.id);
            });
            showToast(`🔒 Folder "${targetLockFolderNode.name}" locked with password`, "success");
        }
        if (setFolderPasswordModal) setFolderPasswordModal.classList.add('hidden');
        saveVFSToDB();
        renderHostExplorer();
        broadcastTree();
    });
}

if (btnRemoveFolderPassword) {
    btnRemoveFolderPassword.addEventListener('click', async () => {
        if (!targetLockFolderNode) return;
        if (await cyberConfirm(`Remove password protection from "${targetLockFolderNode.name}"?`, "UNLOCK FOLDER")) {
            const oldPass = unlockedVaults[targetLockFolderNode.id] || targetLockFolderNode.password;
            if (targetLockFolderNode.isVault && oldPass) {
                await rekeyVaultChildren(targetLockFolderNode, oldPass, null);
                targetLockFolderNode.isVault = false;
            }
            delete targetLockFolderNode.password;
            delete targetLockFolderNode.isNuclear;
            delete targetLockFolderNode.nuclearVotesRequired;
            targetLockFolderNode.isLocked = false;
            delete unlockedVaults[targetLockFolderNode.id];
            if (typeof resetNuclearVaultState === 'function') resetNuclearVaultState(targetLockFolderNode.id);
            connections.forEach(c => {
                if (c.unlockedFolders) c.unlockedFolders.delete(targetLockFolderNode.id);
                if (c.open && c.isAuthenticated) safeSend(c, { type: 'NUCLEAR_VAULT_RESET', folderId: targetLockFolderNode.id });
            });
            if (setFolderPasswordModal) setFolderPasswordModal.classList.add('hidden');
            showToast("Folder password removed", "info");
            saveVFSToDB();
            renderHostExplorer();
            broadcastTree();
        }
    });
}

if (btnCloseSetFolderPassword) {
    btnCloseSetFolderPassword.addEventListener('click', () => {
        if (setFolderPasswordModal) setFolderPasswordModal.classList.add('hidden');
    });
}

if (vaultPasswordModal) {
    const obs = new MutationObserver(() => {
        if (!vaultPasswordModal.classList.contains('hidden')) {
            updateVaultBiometricUI();
        }
    });
    obs.observe(vaultPasswordModal, { attributes: true, attributeFilter: ['class'] });
}

if (folderPasswordModal) {
    const fObs = new MutationObserver(() => {
        if (!folderPasswordModal.classList.contains('hidden')) {
            updateFolderBiometricUI();
        }
    });
    fObs.observe(folderPasswordModal, { attributes: true, attributeFilter: ['class'] });
}
// Crypto Engine
function toUint8ByteArray(val) {
    if (val instanceof Uint8Array) return val;
    if (val instanceof ArrayBuffer) return new Uint8Array(val);
    if (ArrayBuffer.isView(val)) return new Uint8Array(val.buffer, val.byteOffset, val.byteLength);
    if (Array.isArray(val)) return new Uint8Array(val);
    if (val && typeof val === 'object') return new Uint8Array(Object.values(val));
    return new Uint8Array(0);
}

async function deriveKey(password, salt) {
    const enc = new TextEncoder();
    const saltBytes = toUint8ByteArray(salt);
    const keyMaterial = await crypto.subtle.importKey(
        'raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveKey']
    );
    return await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
        keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
    );
}

async function encryptFile(buffer, password, customSalt = null, customIv = null) {
    const salt = customSalt ? toUint8ByteArray(customSalt) : crypto.getRandomValues(new Uint8Array(16));
    const iv = customIv ? toUint8ByteArray(customIv) : crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt);
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buffer);
    return { encrypted: new Uint8Array(encrypted), salt, iv };
}

async function decryptFile(encryptedBuffer, password, salt, iv) {
    const saltBytes = toUint8ByteArray(salt);
    const ivBytes = toUint8ByteArray(iv);
    const key = await deriveKey(password, saltBytes);
    try {
        const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, key, encryptedBuffer);
        return new Uint8Array(decrypted);
    } catch (e) {
        throw new Error('Incorrect Password or Corrupted File');
    }
}

async function getDecryptedFileObj(child) {
    if (child.isNative && child.type === 'file') {
        if (!nativeVaultPassword) throw new Error("Native Vault is locked");
        const file = await child.nativeHandle.getFile();
        const buffer = await file.arrayBuffer();
        const decryptedBuffer = await decryptNativeFile(buffer, nativeVaultPassword);
        return new Blob([decryptedBuffer], { type: child.mime });
    }
    if (!child.isEncrypted) return child.fileObj;
    let current = child.parent;
    let password = null;
    let vaultId = null;
    while (current && current.id !== 'root') {
        if (current.isVault) {
            vaultId = current.id;
            password = unlockedVaults[current.id] || current.password;
            break;
        }
        current = current.parent;
    }
    if (!password) {
        await cyberAlert("Cannot decrypt file: Vault is locked!", "VAULT LOCKED", true);
        throw new Error("Vault is locked");
    }
    const buffer = await child.fileObj.arrayBuffer();
    try {
        const decryptedBuffer = await decryptFile(buffer, password, child.salt, child.iv);
        return new Blob([decryptedBuffer], { type: child.mime });
    } catch (err) {
        if (vaultId) delete unlockedVaults[vaultId];
        throw err;
    }
}


const btnUploadFiles = document.getElementById('btn-upload-files');
const btnUploadFolder = document.getElementById('btn-upload-folder');
const btnMountNative = document.getElementById('btn-mount-native');
const btnDownloadAllHost = document.getElementById('btn-download-all-host');

// Native Vault Modals
const hostApprovalModal = document.getElementById('host-approval-modal');
const hostOtpDisplayModal = document.getElementById('host-otp-display-modal');
const guestOtpEntryModal = document.getElementById('guest-otp-entry-modal');
const btnApproveVault = document.getElementById('btn-approve-vault');
const btnDenyVault = document.getElementById('btn-deny-vault');
const btnCloseOtpDisplay = document.getElementById('btn-close-otp-display');
const btnCloseGuestOtp = document.getElementById('btn-close-guest-otp');
const btnSubmitGuestOtp = document.getElementById('btn-submit-guest-otp');
const requestingGuestName = document.getElementById('requesting-guest-name');
const otpGuestName = document.getElementById('otp-guest-name');
const hostOtpCode = document.getElementById('host-otp-code');
const guestOtpInput = document.getElementById('guest-otp-input');

const btnBurn = document.getElementById('btn-burn');
const burnOverlay = document.getElementById('burn-overlay');
const burnCountdown = document.getElementById('burn-countdown');

const btnDownloadAllClient = document.getElementById('btn-download-all-client');

// --- TRANSFER DASHBOARD & DRAG/DROP ---
const dragOverlay = document.getElementById('drag-overlay');
const transferDashboard = document.getElementById('transfer-dashboard');
const transferList = document.getElementById('transfer-list');
const btnMinimizeTransfers = document.getElementById('btn-minimize-transfers');

let dragCounter = 0;
function hasFilesTransfer(e) {
    return !!(e && e.dataTransfer && e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files'));
}
document.addEventListener('dragenter', (e) => {
    if (!hasFilesTransfer(e)) return;
    e.preventDefault();
    dragCounter++;
    if (dragOverlay) {
        dragOverlay.classList.remove('hidden');
    }
});
document.addEventListener('dragleave', (e) => {
    if (!hasFilesTransfer(e)) return;
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0 && dragOverlay) {
        dragCounter = 0;
        dragOverlay.classList.add('hidden');
    }
});
document.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) {
        e.dataTransfer.dropEffect = hasFilesTransfer(e) ? 'copy' : 'move';
    }
});
document.addEventListener('drop', (e) => {
    dragCounter = 0;
    if (dragOverlay) {
        dragOverlay.classList.add('hidden');
    }
    // File processing is handled by the global body drop listener to support folders
});
window.addEventListener('dragend', () => {
    dragCounter = 0;
    if (dragOverlay) {
        dragOverlay.classList.add('hidden');
    }
});

if (btnMinimizeTransfers) {
    btnMinimizeTransfers.addEventListener('click', () => {
        if (transferList.style.display === 'none') {
            transferList.style.display = 'flex';
        } else {
            transferList.style.display = 'none';
        }
    });
}

const activeTransfers = {};
function cancelTransfer(id) {
    const t = activeTransfers[id];
    if (t) t.cancelRequested = true;
    if (t && t.directSender && t.directSender.open) {
        safeSend(t.directSender, { type: 'DIRECT_SEND_CANCELED', id });
    }
    if (typeof activeSwarmDownloads !== 'undefined' && activeSwarmDownloads && activeSwarmDownloads.has(id)) {
        const dl = activeSwarmDownloads.get(id);
        try { dl.abort({ userCanceled: true, clearCache: true }); } catch (e) {}
        activeSwarmDownloads.delete(id);
    }
    if (typeof incomingTransfers !== 'undefined' && incomingTransfers[id]) {
        const inc = incomingTransfers[id];
        if (typeof clearCachedTransfer === 'function') {
            clearCachedTransfer(id, inc.total || 0);
        }
        delete incomingTransfers[id];
    }
    if (window.LocalCastTransfers) {
        window.LocalCastTransfers.updateTransferState(id, 'canceled', 'Stopped by user');
        if (t) {
            window.LocalCastTransfers.recordTransferHistory({
                id,
                name: t.name || 'file',
                size: t.totalSize || 0,
                direction: t.type || 'download',
                state: 'canceled',
                reason: 'Canceled by user'
            });
        }
    }
    if (t) {
        setTimeout(() => {
            if (t.el && t.el.parentNode) t.el.parentNode.removeChild(t.el);
            if (activeTransfers[id] === t) delete activeTransfers[id];
            if (Object.keys(activeTransfers).length === 0 && transferDashboard) {
                transferDashboard.classList.add('hidden');
            }
            if (window.LocalCastTransfers) window.LocalCastTransfers.updateHeroActiveTransfers();
        }, 2500);
    }
}

function receiveDirectCancel(conn, id) {
    const incoming = incomingTransfers[id];
    if (!incoming || incoming.connection !== conn || incoming.finalizing) return;
    cancelTransfer(id);
    if (!isHost && activePreviewFileId === id) {
        document.getElementById('preview-loader-container')?.classList.add('hidden');
        btnRequestFile?.classList.remove('hidden');
    }
}

function createTransferItem(id, name, type, extra = {}) { // type: 'upload' or 'download'
    if (transferDashboard) {
        transferDashboard.classList.remove('hidden');
    }
    // Remove any existing transfer card for the same ID before creating a fresh one
    if (activeTransfers[id] && activeTransfers[id].el && activeTransfers[id].el.parentNode) {
        activeTransfers[id].el.parentNode.removeChild(activeTransfers[id].el);
    }
    const el = document.createElement('div');
    const isSwarm = extra.isSwarm || (typeof swarmConnections !== 'undefined' && swarmConnections.length > 0) || type === 'download';
    el.className = 'transfer-item ' + type + (isSwarm ? ' swarm' : '');
    const initialState = extra.initialState || (type === 'upload' ? 'sending' : 'connecting');
    el.dataset.transferId = String(id);
    el.dataset.state = initialState;

    const safeId = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
    const safeName = escapeHtml(name);
    const totalChunks = extra.totalChunks || 24;
    const numCells = Math.min(32, Math.max(12, totalChunks));
    let matrixCellsHtml = '';
    if (isSwarm) {
        for (let i = 0; i < numCells; i++) {
            matrixCellsHtml += `<div class="swarm-chunk-cell" id="cell-${safeId}-${i}"></div>`;
        }
    }

    el.innerHTML = `
        <div class="transfer-header">
            <div class="transfer-title-group">
                <span class="transfer-filename" title="${safeName}">${safeName}</span>
                ${isSwarm ? `
                <span class="swarm-badge" id="swarm-badge-${safeId}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>
                    <span>SWARM</span>
                </span>` : ''}
            </div>
            <div class="transfer-header-right">
                <span class="transfer-speed" id="speed-${safeId}">0.00 MB/s</span>
                <button type="button" class="tx-cancel-btn" id="cancel-${safeId}" title="Cancel transfer" aria-label="Cancel transfer">✕</button>
            </div>
        </div>
        <div class="transfer-stage-row">
            <span class="tx-state-badge" id="state-${safeId}">Connecting</span>
            <div class="tx-stepper" id="stepper-${safeId}" aria-label="Transfer progress stages">
                <span class="tx-step active">Connect</span>
                <span class="tx-step-sep">→</span>
                <span class="tx-step">Transfer</span>
                <span class="tx-step-sep">→</span>
                <span class="tx-step">Verify</span>
                <span class="tx-step-sep">→</span>
                <span class="tx-step">Complete</span>
            </div>
        </div>
        <div class="transfer-progress-bg">
            <div class="transfer-progress-fill" id="prog-${safeId}"></div>
        </div>
        <canvas class="transfer-speed-graph" id="graph-${safeId}" width="290" height="24" aria-hidden="true"></canvas>
        ${isSwarm ? `
        <div class="swarm-matrix-track" id="matrix-${safeId}" title="Swarm Chunk Bitfield Matrix">
            ${matrixCellsHtml}
        </div>
        <div class="swarm-telemetry-row">
            <span class="swarm-stat-sources" id="sources-${safeId}">
                ⚡ ${typeof swarmConnections !== 'undefined' && swarmConnections.length > 0 ? (swarmConnections.length + 1) + ' Sources (Host + ' + swarmConnections.length + ' Peers)' : 'Initial Seeder (Host)'}
            </span>
            <span class="swarm-stat-eta" id="eta-${safeId}">Calculating ETA...</span>
        </div>` : ''}
        <div class="tx-action-row">
            <button type="button" class="tx-action-btn tx-retry-btn hidden" id="retry-pass-${safeId}">🔑 Retry Password</button>
            <button type="button" class="tx-action-btn tx-save-btn hidden" id="save-file-${safeId}">💾 Save File</button>
        </div>
    `;
    if (transferList) {
        transferList.prepend(el); // newest on top
    }
    const cancelBtn = el.querySelector('#cancel-' + safeId);
    if (cancelBtn) {
        cancelBtn.addEventListener('click', () => cancelTransfer(id));
    }
    activeTransfers[id] = {
        el,
        id,
        name,
        type,
        state: initialState,
        bytes: 0,
        lastBytes: 0,
        lastTime: Date.now(),
        speedSamples: [0],
        speedEl: el.querySelector('#speed-' + safeId),
        progEl: el.querySelector('#prog-' + safeId),
        graphEl: el.querySelector('#graph-' + safeId),
        stateBadgeEl: el.querySelector('#state-' + safeId),
        stepperEl: el.querySelector('#stepper-' + safeId),
        retryBtn: el.querySelector('#retry-pass-' + safeId),
        saveBtn: el.querySelector('#save-file-' + safeId),
        cancelBtn,
        sourcesEl: el.querySelector('#sources-' + safeId),
        etaEl: el.querySelector('#eta-' + safeId),
        matrixTrack: el.querySelector('#matrix-' + safeId),
        totalChunks: totalChunks,
        numCells: numCells,
        totalSize: (typeof extra.totalSize === 'number' && extra.totalSize >= 0) ? extra.totalSize : 0
    };
    if (window.LocalCastTransfers) {
        window.LocalCastTransfers.updateTransferState(id, initialState);
    }
}
function updateInlineFileProgress(id, percent, text = null) {
    const track = document.getElementById(`item-prog-track-${id}`);
    const fill = document.getElementById(`item-prog-fill-${id}`);
    const label = document.getElementById(`item-prog-text-${id}`);
    if (track && fill) {
        track.classList.remove('hidden');
        fill.style.width = Math.min(100, Math.max(0, percent)) + '%';
        if (label) {
            label.classList.remove('hidden');
            label.textContent = text !== null ? text : `${Math.floor(percent)}%`;
        }
    }
}

function completeInlineFileProgress(id) {
    const track = document.getElementById(`item-prog-track-${id}`);
    const fill = document.getElementById(`item-prog-fill-${id}`);
    const label = document.getElementById(`item-prog-text-${id}`);
    if (track && fill) {
        fill.style.width = '100%';
        fill.style.background = 'var(--neon-green)';
        if (label) {
            label.textContent = '✓ 100%';
            label.style.color = 'var(--neon-green)';
        }
        setTimeout(() => {
            if (track) track.classList.add('hidden');
            if (label) label.classList.add('hidden');
        }, 2500);
    }
}

function failInlineFileProgress(id, reason = 'INTERRUPTED') {
    const track = document.getElementById(`item-prog-track-${id}`);
    const fill = document.getElementById(`item-prog-fill-${id}`);
    const label = document.getElementById(`item-prog-text-${id}`);
    if (track && fill) {
        fill.style.width = '100%';
        fill.style.background = 'var(--neon-red)';
        if (label) {
            label.textContent = reason;
            label.style.color = 'var(--neon-red)';
        }
    }
}

function updateTransferProgress(id, newBytesSent, totalSize, chunkIndex = null) {
    const t = activeTransfers[id];
    if (!t) return;
    t.bytes += Math.max(0, Number(newBytesSent) || 0);
    t.totalSize = Math.max(0, Number(totalSize) || 0);
    if (t.state === 'connecting') {
        if (window.LocalCastTransfers) {
            window.LocalCastTransfers.updateTransferState(id, t.type === 'upload' ? 'sending' : 'receiving');
        }
    }

    const now = Date.now();
    const dt = now - t.lastTime;
    if (dt >= 350) {
        const dBytes = Math.max(0, t.bytes - t.lastBytes);
        const speedBps = dBytes / (dt / 1000);
        const speedMBps = speedBps / (1024 * 1024);
        if (t.speedEl) {
            t.speedEl.textContent = speedMBps >= 0.01 ? (speedMBps.toFixed(2) + ' MB/s') : ((speedBps / 1024).toFixed(1) + ' KB/s');
        }
        t.speedSamples.push(speedMBps);
        if (t.speedSamples.length > 36) t.speedSamples.shift();
        if (t.graphEl && window.LocalCastTransfers) {
            window.LocalCastTransfers.drawSpeedSparkline(t.graphEl, t.speedSamples, '#00D9FF');
        }

        if (t.etaEl && speedBps > 0 && t.totalSize > 0) {
            const remainingBytes = Math.max(0, t.totalSize - t.bytes);
            const etaSec = Math.ceil(remainingBytes / speedBps);
            t.etaEl.textContent = etaSec > 60 ? `ETA: ${Math.floor(etaSec / 60)}m ${etaSec % 60}s` : `ETA: ${etaSec}s`;
        }

        if (t.sourcesEl && typeof swarmConnections !== 'undefined') {
            const activeCount = swarmConnections.filter(c => c && c.open).length;
            t.sourcesEl.textContent = activeCount > 0
                ? `⚡ ${activeCount + 1} Sources (Host + ${activeCount} Peers)`
                : `⚡ 1 Source (Host)`;
        }

        t.lastBytes = t.bytes;
        t.lastTime = now;
    }
    const percent = t.totalSize === 0 ? 100 : Math.min(100, (t.bytes / t.totalSize) * 100);
    if (t.progEl) t.progEl.style.width = percent + '%';
    updateInlineFileProgress(id, percent);
    scheduleGuidedTransferProgress();

    // Illuminate chunk in visual bitfield matrix
    if (t.matrixTrack && chunkIndex !== null && t.totalChunks) {
        const cellIdx = Math.min(t.numCells - 1, Math.floor((chunkIndex / Math.max(1, t.totalChunks)) * t.numCells));
        const safeId = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
        const cell = t.matrixTrack.querySelector(`#cell-${safeId}-${cellIdx}`);
        if (cell) {
            cell.classList.remove('inflight');
            cell.classList.add('completed');
        }
    }
}
function finishTransfer(id, meta = {}) {
    completeInlineFileProgress(id);
    const t = activeTransfers[id];
    if (t) {
        if (window.LocalCastTransfers) {
            window.LocalCastTransfers.updateTransferState(id, 'complete', meta.verified ? 'SHA-256 verified' : '');
            if (!meta.skipHistory && !String(id).startsWith('local_')) {
                window.LocalCastTransfers.recordTransferHistory({
                    id,
                    name: t.name || 'file',
                    size: meta.size ?? t.totalSize ?? t.bytes,
                    direction: t.type || 'download',
                    state: 'complete',
                    verified: !!meta.verified,
                    sha256: meta.sha256 || null,
                    encrypted: !!meta.encrypted
                });
            }
        }
        if (t.progEl) t.progEl.style.width = '100%';
        if (t.speedEl) {
            t.speedEl.textContent = meta.verified ? '✓ VERIFIED' : 'DONE';
            t.speedEl.style.color = 'var(--lc-success, #35E69B)';
        }
        if (t.etaEl) t.etaEl.textContent = meta.verified ? 'Integrity verified' : 'Complete';
        setTimeout(() => {
            if (t.el && t.el.parentNode) t.el.parentNode.removeChild(t.el);
            if (activeTransfers[id] === t) delete activeTransfers[id];
            if (Object.keys(activeTransfers).length === 0 && transferDashboard) {
                transferDashboard.classList.add('hidden');
            }
            if (window.LocalCastTransfers) window.LocalCastTransfers.updateHeroActiveTransfers();
        }, 3500);
    }
}
function failTransfer(id, reason = 'FAILED') {
    failInlineFileProgress(id, reason);
    const t = activeTransfers[id];
    if (t) {
        if (window.LocalCastTransfers) {
            window.LocalCastTransfers.updateTransferState(id, 'failed', reason);
            if (!String(id).startsWith('local_')) {
                window.LocalCastTransfers.recordTransferHistory({
                    id,
                    name: t.name || 'file',
                    size: t.totalSize || t.bytes || 0,
                    direction: t.type || 'download',
                    state: 'failed',
                    reason
                });
            }
        }
        if (t.progEl) {
            t.progEl.style.width = '100%';
            t.progEl.style.background = 'var(--lc-error, #FF6178)';
        }
        if (t.speedEl) {
            t.speedEl.textContent = reason;
            t.speedEl.style.color = 'var(--lc-error, #FF6178)';
        }
        setTimeout(() => {
            if (t.el && t.el.parentNode) t.el.parentNode.removeChild(t.el);
            if (activeTransfers[id] === t) delete activeTransfers[id];
            if (Object.keys(activeTransfers).length === 0 && transferDashboard) {
                transferDashboard.classList.add('hidden');
            }
            if (window.LocalCastTransfers) window.LocalCastTransfers.updateHeroActiveTransfers();
        }, 4500);
    }
}

const fileInput = document.getElementById('file-input');
const folderInput = document.getElementById('folder-input');

const qrcodeEl = document.getElementById('qrcode');
const qrPlaceholder = document.querySelector('.qr-placeholder');
const joinInfo = document.getElementById('join-info');
const joinUrl = document.getElementById('join-url');

const clientDownloading = document.getElementById('client-downloading');
const downloadFilename = document.getElementById('download-filename');

// Guest Permissions logic will be connection-specific
const btnUploadFilesClient = document.getElementById('btn-upload-files-client');
const btnUploadFolderClient = document.getElementById('btn-upload-folder-client');
const clientFileInput = document.getElementById('client-file-input');
const clientFolderInput = document.getElementById('client-folder-input');

// Modify triggerBurnSequence to be more aggressive

let burnTimerInterval = null;
let isBurnSequenceActive = false;
let isServerBurned = false;

function playBurnAlarm() {
    try {
        if (localStorage.getItem('localcast_sound_muted') === 'true') return;
        const audioCtx = getSharedChimeAudioCtx();
        if (!audioCtx) return;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(440, audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(110, audioCtx.currentTime + 0.6);
        gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.6);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.onended = () => {
            try { osc.disconnect(); gain.disconnect(); } catch (e) {}
        };
        osc.start();
        osc.stop(audioCtx.currentTime + 0.6);
    } catch (e) {}
}

function renderBurnedScreen(purgeResult = null) {
    const blocked = (purgeResult && Array.isArray(purgeResult.blockedDbs)) ? purgeResult.blockedDbs : [];
    const errors = (purgeResult && Array.isArray(purgeResult.errorDbs)) ? purgeResult.errorDbs : [];
    const incomplete = [...new Set(purgeResult?.storageFailures || [])];
    if (!purgeResult?.localStorageCleared) incomplete.push('local storage');
    if (!purgeResult?.sessionStorageCleared) incomplete.push('session storage');
    const hasBlocked = !!(blocked.length || errors.length || incomplete.length);
    const dataStatusLabel = hasBlocked ? 'PARTIAL (STORAGE LOCKED)' : 'PURGED';
    const warningHtml = hasBlocked
        ? `<div id="burn-storage-warning" role="alert" style="margin: 1rem 0; padding: 0.85rem 1rem; border-radius: 8px; background: rgba(255, 180, 84, 0.14); border: 1px solid #FFB454; color: #FFD9A0; font-family: var(--font-mono); font-size: 0.8rem; text-align: left; line-height: 1.45;">
                <strong>⚠ STORAGE DELETION BLOCKED:</strong> Could not delete ${escapeHtml(blocked.concat(errors.map(e => e.name), incomplete).join(', '))}. Storage may be blocked or in use. Close all other Local-Cast tabs and clear site data manually to complete the wipe.
           </div>`
        : '';

    const existing = document.getElementById('burned-screen-wrapper');
    if (existing) {
        const warnSlot = document.getElementById('burned-warning-slot');
        const dataStat = document.getElementById('burned-data-stat');
        if (warnSlot) warnSlot.innerHTML = warningHtml;
        if (dataStat) dataStat.textContent = dataStatusLabel;
        return;
    }

    document.body.style.overflow = 'hidden';
    document.body.innerHTML = `
    <div id="burned-screen-wrapper" class="burned-screen-wrapper">
        <div class="burned-screen-scanlines"></div>
        <div style="position: relative; z-index: 2; max-width: 620px; display: flex; flex-direction: column; align-items: center;">
            <div class="burned-icon-container">
                <svg viewBox="0 0 24 24" fill="none" stroke="#ff0055" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 46px; height: 46px; filter: drop-shadow(0 0 8px #ff0055);">
                    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 3z"></path>
                </svg>
            </div>
            <div class="burned-badge">
                ⚠️ EMERGENCY BURN SEQUENCE EXECUTED
            </div>
            <h1 class="burned-title">
                SERVER BURNED
            </h1>
            <p class="burned-desc">
                The host ended this session. Check the data status below. Copies already downloaded to a device remain on that device.
            </p>
            <div id="burned-warning-slot">${warningHtml}</div>
            <div class="burned-stats-bar">
                <div>STATUS: <span style="color: #ff0055; font-weight: bold;">DESTROYED</span></div>
                <div>•</div>
                <div>DATA: <span id="burned-data-stat" style="color: ${hasBlocked ? '#FFB454' : '#ff0055'}; font-weight: bold;">${dataStatusLabel}</span></div>
                <div>•</div>
                <div>CHANNELS: <span style="color: #ff0055; font-weight: bold;">CLOSED</span></div>
            </div>
            <button id="btn-burned-reload" class="burned-action-btn" onclick="window.location.href = window.location.origin + window.location.pathname;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="width: 18px; height: 18px;">
                    <polyline points="23 4 23 10 17 10"></polyline>
                    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
                </svg>
                ENTER NEW SESSION
            </button>
        </div>
    </div>`;
}

function startBurnCountdown(seconds) {
    seconds = Math.max(0, Number(seconds) || 0);
    if (burnTimerInterval) clearInterval(burnTimerInterval);
    isBurnSequenceActive = true;
    if (burnOverlay) burnOverlay.style.display = 'flex';
    
    let left = seconds;
    if (burnCountdown) burnCountdown.innerText = left.toFixed(2);
    
    const start = Date.now();
    const target = start + (seconds * 1000);
    
    burnTimerInterval = setInterval(async () => {
        const now = Date.now();
        let remaining = (target - now) / 1000;
        if (remaining <= 0) {
            remaining = 0;
            clearInterval(burnTimerInterval);
            burnTimerInterval = null;
            if (burnOverlay) burnOverlay.style.display = 'none';
            if (isHost && Array.isArray(connections)) {
                connections.forEach(c => {
                    try { c.send({ type: 'SERVER_BURNED' }); } catch (e) {}
                });
                if (typeof swarmConnections !== 'undefined' && Array.isArray(swarmConnections)) {
                    swarmConnections.forEach(sc => {
                        try { sc.send({ type: 'SERVER_BURNED' }); } catch (e) {}
                    });
                }
                await new Promise(r => setTimeout(r, 250));
            }
            triggerBurnSequence();
        }
        if (burnCountdown) burnCountdown.innerText = remaining.toFixed(2);
    }, 10);
}

async function triggerBurnSequence() {
    isServerBurned = true;
    isBurnSequenceActive = false;
    if (burnTimerInterval) {
        clearInterval(burnTimerInterval);
        burnTimerInterval = null;
    }
    if (burnOverlay) burnOverlay.style.display = 'none';

    playBurnAlarm();

    try {
        if (typeof window.stopSwarmEmulator === 'function') window.stopSwarmEmulator();
        if (typeof window.exitCyberspace === 'function') window.exitCyberspace(false);
        if (typeof stopHostCaptureForLock === 'function') stopHostCaptureForLock();
        if (typeof closeGuestSessionModalsForLock === 'function') closeGuestSessionModalsForLock();
        if (typeof endCommLink === 'function') endCommLink();
        if (typeof cleanupVoiceProcessor === 'function') cleanupVoiceProcessor();
        if (typeof localMediaStream !== 'undefined' && localMediaStream) {
            localMediaStream.getTracks().forEach(t => t.stop());
            localMediaStream = null;
        }
        if (window.localMediaStream) {
            window.localMediaStream.getTracks().forEach(t => t.stop());
            window.localMediaStream = null;
        }
        if (window.commLinkStream) {
            window.commLinkStream.getTracks().forEach(t => t.stop());
            window.commLinkStream = null;
        }
        const commAudio = document.getElementById('comm-link-audio');
        if (commAudio) { commAudio.pause(); commAudio.srcObject = null; }
    } catch (e) {}

    try {
        if (typeof saveVFSTimer !== 'undefined' && saveVFSTimer) {
            clearTimeout(saveVFSTimer);
            saveVFSTimer = null;
            saveVFSPendingResolvers.splice(0).forEach(resolve => resolve(false));
        }
        if (typeof broadcastTreeTimer !== 'undefined' && broadcastTreeTimer) {
            clearTimeout(broadcastTreeTimer);
            broadcastTreeTimer = null;
        }
        if (typeof metaCacheSaveTimer !== 'undefined' && metaCacheSaveTimer) {
            clearTimeout(metaCacheSaveTimer);
            metaCacheSaveTimer = null;
        }
        if (typeof activeTransferMetaCache !== 'undefined' && activeTransferMetaCache) activeTransferMetaCache.clear();
        if (typeof nativeDecryptedCache !== 'undefined' && nativeDecryptedCache) nativeDecryptedCache.clear();
        vfs = new VirtualFileSystem();
        if (typeof unlockedVaults !== 'undefined') unlockedVaults = {};
        if (typeof clientUnlockedVaults !== 'undefined') clientUnlockedVaults = {};
        if (typeof nuclearUnlocked !== 'undefined' && nuclearUnlocked) nuclearUnlocked.clear();
        if (typeof clientNuclearUnlocked !== 'undefined' && clientNuclearUnlocked) clientNuclearUnlocked.clear();
        if (typeof activeNuclearVotes !== 'undefined') activeNuclearVotes = {};
        if (typeof hostPassword !== 'undefined') hostPassword = null;
        if (typeof nativeVaultPassword !== 'undefined') nativeVaultPassword = null;
        if (typeof nativeVaultHandle !== 'undefined') nativeVaultHandle = null;
        if (typeof nativeVaultOTP !== 'undefined') nativeVaultOTP = null;
        if (typeof guestNativePermissions !== 'undefined') guestNativePermissions = {};
        if (typeof activePeers !== 'undefined') activePeers = {};
        if (typeof incomingTransfers !== 'undefined') Object.keys(incomingTransfers).forEach(k => delete incomingTransfers[k]);
        if (typeof activeSwarmDownloads !== 'undefined' && activeSwarmDownloads) {
            activeSwarmDownloads.forEach(dl => { try { dl.abort(); } catch (err) {} });
            activeSwarmDownloads.clear();
        }
        if (typeof seededSwarmFiles !== 'undefined' && seededSwarmFiles) seededSwarmFiles.clear();
        if (typeof swarmBitfields !== 'undefined' && swarmBitfields) swarmBitfields.clear();
        if (typeof localFileBitfields !== 'undefined' && localFileBitfields) localFileBitfields.clear();
        if (typeof roomActivityEntries !== 'undefined') roomActivityEntries.length = 0;
    } catch (e) {}

    try {
        if (Array.isArray(connections)) {
            connections.forEach(conn => { try { conn.close(); } catch(err) {} });
            connections = [];
        }
        if (typeof hostConnection !== 'undefined' && hostConnection) {
            try { hostConnection.close(); } catch(err) {}
            hostConnection = null;
        }
        if (typeof swarmConnections !== 'undefined' && Array.isArray(swarmConnections)) {
            swarmConnections.forEach(c => { try { c.close(); } catch(err) {} });
            swarmConnections = [];
        }
        if (typeof peer !== 'undefined' && peer) {
            try { peer.destroy(); } catch(err) {}
        }
    } catch (e) {}

    // Emergency burn must also drop every derived AES key and the ECDH
    // private material; closing sockets alone does not wipe page memory.
    try {
        if (typeof peerEcdhSharedKeys !== 'undefined' && peerEcdhSharedKeys) peerEcdhSharedKeys.clear();
        if (typeof peerEcdhPublicKeys !== 'undefined' && peerEcdhPublicKeys) peerEcdhPublicKeys.clear();
        if (typeof e2eeCapablePeers !== 'undefined') e2eeCapablePeers.clear();
        if (typeof ecdhKeyWaiters !== 'undefined' && ecdhKeyWaiters) ecdhKeyWaiters.clear();
        if (typeof myEcdhKeyPair !== 'undefined') myEcdhKeyPair = null;
        if (typeof myEcdhPublicKeyRaw !== 'undefined') myEcdhPublicKeyRaw = null;
        if (typeof ecdhInitPromise !== 'undefined') ecdhInitPromise = null;
        refreshE2eeBadge();
    } catch (e) {}

    let purgeResult = null;
    try {
        if (window.LocalCastStorage && typeof window.LocalCastStorage.purgeAllLocalStorageAndDatabases === 'function') {
            purgeResult = await window.LocalCastStorage.purgeAllLocalStorageAndDatabases();
        } else {
            if (typeof sessionStorage !== 'undefined') sessionStorage.clear();
            if (typeof localStorage !== 'undefined') localStorage.clear();
            if (typeof localforage !== 'undefined') await localforage.clear();
        }
    } catch (e) {
        console.warn('Burn storage purge warning:', e);
    }

    renderBurnedScreen(purgeResult);
}


// --- VIRTUAL FILE SYSTEM ---
let saveVFSTimer = null;
let saveVFSPendingResolvers = [];

async function flushVFSSaves() {
    // Only settle callers included in this snapshot. Edits made while the
    // write is pending belong to the next transaction.
    const pending = saveVFSPendingResolvers.splice(0);
    const saved = await doSaveVFSToDB();
    pending.forEach(resolve => resolve(saved));
    return saved;
}

async function doSaveVFSToDB() {
    if (!isHost || isServerBurned) return false;
    function stripParents(node) {
        return {
            id: node.id,
            name: node.name,
            type: node.type,
            size: node.size,
            mime: node.mime,
            thumbnail: node.thumbnail,
            createdAt: node.createdAt || 0,
            fileObj: node.fileObj,
            isLocked: node.isLocked,
            password: node.password,
            isVault: node.isVault,
            isNuclear: node.isNuclear,
            nuclearVotesRequired: node.nuclearVotesRequired,
            isEncrypted: node.isEncrypted,
            salt: node.salt,
            iv: node.iv,
            sha256: node.sha256 || null,
            isBurn: !!(node.isBurn || node.burnMaxDownloads || node.burnExpiresAt),
            burnMaxDownloads: node.burnMaxDownloads || null,
            burnDownloadsCount: node.burnDownloadsCount || 0,
            burnExpiresAt: node.burnExpiresAt || null,
            isHidden: node.isHidden,
            isHoneyPot: node.isHoneyPot,
            baitPassword: node.baitPassword || null,
            children: node.children ? node.children.filter(c => !c.isNative).map(stripParents) : []
        };
    }
    try {
        await localforage.setItem("vfs_root", stripParents(vfs.root));
        return true;
    } catch(e) {
        console.warn("doSaveVFSToDB error:", e);
        showToast("Changes could not be saved. Keep this tab open and check browser storage.");
        return false;
    }
}

async function saveVFSToDB(immediate = false) {
    if (!isHost || isServerBurned) return false;
    if (immediate) {
        if (saveVFSTimer) { clearTimeout(saveVFSTimer); saveVFSTimer = null; }
        return flushVFSSaves();
    }
    return new Promise(resolve => {
        saveVFSPendingResolvers.push(resolve);
        if (saveVFSTimer) clearTimeout(saveVFSTimer);
        saveVFSTimer = setTimeout(async () => {
            saveVFSTimer = null;
            await flushVFSSaves();
        }, 250);
    });
}


// --- NATIVE VAULT ENGINE ---
let nativeVaultHandle = null;
let nativeVaultPassword = null;
let nativeVaultOTP = null; // Generated for guest
let guestNativePermissions = {}; // e.g. { 'peerId': 'read' | 'write' }
const nativeDecryptedCache = new Map(); // Bounded TTL cache for Host Native Vault chunk streaming
const MAX_NATIVE_DECRYPT_CACHE_ITEMS = 3;
const MAX_NATIVE_DECRYPT_CACHE_BYTES = 50 * 1024 * 1024;
const NATIVE_DECRYPT_CACHE_TTL_MS = 60000;

async function getCachedNativeDecryptedBlob(node) {
    if (!node || !node.isNative || node.type !== 'file') return null;
    const now = Date.now();
    // Prune expired entries first
    for (const [k, entry] of nativeDecryptedCache.entries()) {
        if (now - entry.ts > NATIVE_DECRYPT_CACHE_TTL_MS) {
            nativeDecryptedCache.delete(k);
        }
    }
    const existing = nativeDecryptedCache.get(node.id);
    if (existing && existing.blob && (now - existing.ts <= NATIVE_DECRYPT_CACHE_TTL_MS)) {
        // Refresh LRU order and timestamp
        nativeDecryptedCache.delete(node.id);
        existing.ts = now;
        nativeDecryptedCache.set(node.id, existing);
        return existing.blob;
    }
    const blob = await getDecryptedFileObj(node);
    if (blob && blob.size <= MAX_NATIVE_DECRYPT_CACHE_BYTES) {
        while (nativeDecryptedCache.size >= MAX_NATIVE_DECRYPT_CACHE_ITEMS) {
            const oldestKey = nativeDecryptedCache.keys().next().value;
            nativeDecryptedCache.delete(oldestKey);
        }
        nativeDecryptedCache.set(node.id, { blob, ts: now });
    }
    return blob;
}

async function encryptNativeFile(buffer, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt);
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buffer);
    const finalBuffer = new Uint8Array(16 + 12 + encrypted.byteLength);
    finalBuffer.set(salt, 0);
    finalBuffer.set(iv, 16);
    finalBuffer.set(new Uint8Array(encrypted), 28);
    return finalBuffer;
}

async function decryptNativeFile(finalBuffer, password) {
    if (finalBuffer.byteLength < 28) throw new Error('Invalid Native Vault file format');
    const salt = finalBuffer.slice(0, 16);
    const iv = finalBuffer.slice(16, 28);
    const encrypted = finalBuffer.slice(28);
    const key = await deriveKey(password, salt);
    return await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, encrypted);
}

// Recursively builds the VFS tree from a native directory handle
async function scanNativeVault(handle, parentNode) {
    for await (const entry of handle.values()) {
        if (entry.kind === 'file') {
            if (entry.name.endsWith('.loc')) {
                const originalName = entry.name.replace(/\.loc$/, '');
                const fileHandle = entry;
                const file = await fileHandle.getFile();
                parentNode.children.push({
                    id: 'native_' + Math.random().toString(36).substr(2, 9),
                    name: originalName,
                    type: 'file',
                    size: Math.max(0, file.size - 44), 
                    mime: 'application/octet-stream', 
                    isNative: true,
                    nativeHandle: fileHandle,
                    parent: parentNode,
                    createdAt: Number(file.lastModified) || Date.now()
                });
            }
        } else if (entry.kind === 'directory') {
            const dirNode = {
                id: 'native_dir_' + Math.random().toString(36).substr(2, 9),
                name: entry.name,
                type: 'folder',
                isNative: true,
                nativeHandle: entry,
                children: [],
                parent: parentNode,
                createdAt: Date.now()
            };
            parentNode.children.push(dirNode);
            await scanNativeVault(entry, dirNode);
        }
    }
}

function vfsNodeWithin(node, ancestor) {
    let cur = node;
    while (cur) {
        if (cur === ancestor) return true;
        cur = cur.parent;
    }
    return false;
}

// Build the tree before touching current state. A failed scan must leave the
// previous vault, password and guest authorizations intact.
async function buildNativeVaultRoot(handle) {
    const nativeRoot = {
        id: 'native_root',
        name: 'NATIVE VAULT',
        type: 'folder',
        isNative: true,
        isNativeRoot: true,
        nativeHandle: handle,
        children: [],
        parent: vfs.root
    };
    await scanNativeVault(handle, nativeRoot);
    return nativeRoot;
}

// Commit a fully scanned Native Vault. The fixed native_root id is shared by
// every mount, so all old per-connection unlocks must be deleted. Otherwise a
// guest approved for the old folder would inherit access to the new one.
function commitNativeVaultRoot(nativeRoot, handle, password) {
    const oldRoots = vfs.root.children.filter(c => c.isNativeRoot);
    if (oldRoots.some(root => vfsNodeWithin(vfs.currentDir, root))) {
        vfs.currentDir = vfs.root;
        if (typeof selectedNodes !== 'undefined' && selectedNodes && typeof selectedNodes.clear === 'function') {
            selectedNodes.clear();
        }
    }

    vfs.root.children = vfs.root.children.filter(c => !c.isNativeRoot);
    vfs.root.children.push(nativeRoot);
    nativeVaultHandle = handle;
    nativeVaultPassword = password;
    nativeVaultOTP = null;
    guestNativePermissions = {};
    nativeDecryptedCache.clear();

    if (typeof connections !== 'undefined' && Array.isArray(connections)) {
        connections.forEach(conn => {
            if (conn.unlockedFolders) {
                if (typeof conn.unlockedFolders.delete === 'function') conn.unlockedFolders.delete('native_root');
                else delete conn.unlockedFolders['native_root'];
            }
            conn.nativeOtpAttempts = 0;
        });
    }
}

if (btnMountNative) {
    btnMountNative.addEventListener('click', async () => {
        try {
            if (!window.showDirectoryPicker) {
                await cyberAlert("Native Vault is not supported in this browser. Please use Chrome, Edge, or Brave.", "BROWSER COMPATIBILITY");
                return;
            }
            const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
            
            // Ask for password
            if (vaultPasswordModal) vaultPasswordModal.classList.remove('hidden');
            const vaultDescEl = document.getElementById('vault-password-desc');
            if (vaultDescEl) vaultDescEl.textContent = "Create a strong password to encrypt this Native Vault folder.";
            if (vaultPasswordInput) vaultPasswordInput.value = '';
            let isMounting = false;
            
            const handleVaultSubmit = async () => {
                const pass = vaultPasswordInput ? vaultPasswordInput.value : '';
                if (!pass || isMounting) return;
                isMounting = true;
                try {
                    const nativeRoot = await buildNativeVaultRoot(handle);
                    commitNativeVaultRoot(nativeRoot, handle, pass);
                    renderHostExplorer();
                    broadcastTree();
                    if (vaultPasswordModal) vaultPasswordModal.classList.add('hidden');
                    btnConfirmVaultPassword.removeEventListener('click', handleVaultSubmit);
                    btnCloseVaultModal.removeEventListener('click', handleVaultClose);
                    
                    // Save handle for next load
                    try {
                        if (typeof localforage !== 'undefined') {
                            await localforage.setItem('native_vault_handle', handle);
                        }
                    } catch(e) { console.warn('Could not save native handle', e); }
                } catch (err) {
                    console.error('Mount Native Vault failed:', err);
                    if (typeof showToast === 'function') showToast('Could not read the selected folder. The previous Native Vault was kept.', 'error');
                } finally {
                    isMounting = false;
                }
            };
            
            const handleVaultClose = () => {
                if (vaultPasswordModal) vaultPasswordModal.classList.add('hidden');
                btnConfirmVaultPassword.removeEventListener('click', handleVaultSubmit);
                btnCloseVaultModal.removeEventListener('click', handleVaultClose);
            };
            
            btnConfirmVaultPassword.addEventListener('click', handleVaultSubmit);
            btnCloseVaultModal.addEventListener('click', handleVaultClose);
            
        } catch (err) {
            console.error('Mount Native Vault aborted:', err);
        }
    });
}
// --- END NATIVE VAULT ENGINE ---


if (btnCloseOtpDisplay) {
    btnCloseOtpDisplay.addEventListener('click', () => {
        hostOtpDisplayModal.classList.add('hidden');
    });
}
class VirtualFileSystem {
    constructor() {
        this.root = { id: 'root', name: 'Home', type: 'folder', children: [], parent: null };
        this.currentDir = this.root;
    }
    
    
    addNode(parent, node) {
        if (!node.id) node.id = (node.type === 'folder' ? 'folder_' : 'file_') + Math.random().toString(36).substr(2, 9);
        if (!node.createdAt) node.createdAt = Date.now();
        node.parent = parent;
        parent.children.push(node);
        return node;
    }

    addFolder(name, isVault = false, salt = null) {
        const id = 'folder_' + Math.random().toString(36).substr(2, 9);
        const folder = { id, name, type: 'folder', children: [], parent: this.currentDir, createdAt: Date.now() };
        if (isVault) {
            folder.isVault = true;
            folder.isLocked = true;
            folder.salt = salt;
        }
        this.currentDir.children.push(folder);
        return folder;
    }
    
    getTree(unlockedSet = new Set()) {
        function clone(node) {
            // Dead Drops never leave the host: this tree is what gets broadcast to
            // guests, so concealed nodes are excluded regardless of the host's toggle.
            if (isNodeConcealed(node)) return null;
            const isUnlocked = !!(unlockedSet && unlockedSet.has(node.id));
            const isSecured = !!(node.password || node.isLocked || node.isVault || node.isNuclear || node.isNativeRoot);
            const n = { 
                id: node.id, type: node.type, name: node.name, size: node.size, mime: node.mime, thumbnail: node.thumbnail, createdAt: node.createdAt || 0,
                isLocked: !!(node.password || node.isLocked || node.isNativeRoot) && !isUnlocked,
                isSecured: isSecured,
                isVault: !!node.isVault,
                isNuclear: !!node.isNuclear,
                isNative: !!node.isNative,
                isNativeRoot: !!node.isNativeRoot,
                isUnlocked: isUnlocked,
                hasPassword: !!node.password,
                isEncrypted: !!(node.isEncrypted && !node.isNative),
                salt: node.salt,
                iv: node.iv,
                sha256: node.sha256 || null,
                isBurn: !!(node.isBurn || node.burnMaxDownloads || node.burnExpiresAt),
                burnMaxDownloads: node.burnMaxDownloads || null,
                burnDownloadsCount: node.burnDownloadsCount || 0,
                burnExpiresAt: node.burnExpiresAt || null,
                nuclearVotesRequired: node.nuclearVotesRequired,
                nuclearCurrentVotes: (typeof activeNuclearVotes !== 'undefined' && activeNuclearVotes[node.id]) ? activeNuclearVotes[node.id].size : 0
            };
            if (node.children) {
                if (isSecured && !isUnlocked) {
                    n.children = []; // Hide contents
                } else {
                    n.children = node.children.map(clone).filter(x => x !== null);
                }
            }
            return n;
        }
        return clone(this.root);
    }
    
    findNode(id, dir = this.root) {
        if (dir.id === id) return dir;
        for (let child of dir.children) {
            if (child.id === id) return child;
            if (child.type === 'folder') {
                const found = this.findNode(id, child);
                if (found) return found;
            }
        }
        return null;
    }
}

let vfs = new VirtualFileSystem();
let clientVFS = null; // Client's copy of the tree
let clientCurrentDir = null;
let clientUnlockedVaults = {}; // track guest vault passwords
let clientNuclearUnlocked = new Set(); // folderIds unlocked by a nuclear quorum (guest session)
let myPermissions = { upload: false, chat: true, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false, nativeVaultWrite: false };

// The single owner of the Dead Drop rule: a node is concealed if it is a Dead
// Drop or lives inside one. Host view state never influences this.
function isNodeConcealed(node) {
    let cur = node;
    while (cur) {
        if (cur.isHidden) return true;
        cur = cur.parent;
    }
    return false;
}

function isNativeVaultTarget(node) {
    let cur = node;
    while (cur) {
        if (cur.isNative || cur.isNativeRoot) return true;
        cur = cur.parent;
    }
    return false;
}

function isNodeAuthorizedForConnection(node, conn) {
    if (!node) return false;
    if (isHost && !conn) return true; // Host local access
    if (!conn || !conn.isAuthenticated) return false;
    // Dead Drops stay invisible to connected peers, always.
    if (isNodeConcealed(node)) return false;
    
    // Walk up the parent hierarchy
    let current = node;
    while (current && current.id !== 'root') {
        if (current.password || current.isLocked || current.isVault || current.isNuclear) {
            if (!conn.unlockedFolders || !conn.unlockedFolders.has(current.id)) {
                return false;
            }
        }
        if (current.isNativeRoot) {
            if (!conn.unlockedFolders || !conn.unlockedFolders.has(current.id)) {
                return false;
            }
        }
        current = current.parent;
    }
    return true;
}

// State
let isHost = true;
let isClientAuthenticated = false;
let peer = null;
let connections = [];
let swarmConnections = [];
let hostConnection = null;
let hostPassword = null;

// Subsystems State: E2EE, Resumable Cache, Swarm & Streaming
let myEcdhKeyPair = null;
const peerEcdhSharedKeys = new Map(); // peerId -> CryptoKey (AES-GCM-256)
const peerEcdhPublicKeys = new Map(); // peerId -> Uint8Array (raw P-256 public key)
const e2eeCapablePeers = new Set(); // sent ECDH_KEY_EXCHANGE, even before derivation finishes
const activeSwarmDownloads = new Map(); // fileId -> SwarmDownloader
const swarmBitfields = new Map(); // `${peerId}:${fileId}` -> Set<number>
const localFileBitfields = new Map(); // fileId -> Set<number>
let activeMediaStreamDownloader = null;

function generatePeerId(prefix = 'lc_') {
    try {
        const bytes = new Uint8Array(10);
        crypto.getRandomValues(bytes);
        return prefix + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    } catch(e) {
        return prefix + Math.random().toString(36).substring(2, 12) + Date.now().toString(36);
    }
}

let setupHostPeer = () => {};
let setupClientPeer = () => {};

let lastHostQrUrl = null;
async function renderHostQR(url, attempts = 0) {
    if (!qrcodeEl) return;
    lastHostQrUrl = url;
    if (typeof QRCode === 'undefined' && window.LocalCastLazyLoader) {
        try {
            await window.LocalCastLazyLoader.load('qrcode', { silent: true });
        } catch (err) {
            if (qrPlaceholder) {
                qrPlaceholder.classList.remove('hidden');
                qrPlaceholder.innerHTML = '<span>QR UNAVAILABLE OFFLINE — USE LINK BELOW</span>';
            }
            return;
        }
    }
    if (typeof QRCode !== 'undefined') {
        try {
            if (url !== lastHostQrUrl) return;
            qrcodeEl.innerHTML = '';
            new QRCode(qrcodeEl, {
                text: url,
                width: 144,
                height: 144,
                colorDark: "#000000",
                colorLight: "#ffffff",
                correctLevel: QRCode.CorrectLevel.L
            });
            if (qrPlaceholder) qrPlaceholder.classList.add('hidden');
        } catch (err) {
            console.error("QR Render Error:", err);
        }
    } else if (attempts < 10) {
        setTimeout(() => { if (url === lastHostQrUrl) renderHostQR(url, attempts + 1); }, 250);
    }
}

function getPeerConfig() {
    if (window.LocalCastNetwork && typeof window.LocalCastNetwork.buildPeerConfig === 'function') {
        return window.LocalCastNetwork.buildPeerConfig();
    }
    return {
        debug: 1,
        host: '0.peerjs.com',
        port: 443,
        path: '/',
        secure: true,
        config: {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' },
                { urls: 'stun:stun2.l.google.com:19302' },
                { urls: 'stun:stun3.l.google.com:19302' },
                { urls: 'stun:stun4.l.google.com:19302' }
            ]
        }
    };
}

function sanitizeVanitySlug(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
}

function extractRoomParam(input) {
    if (!input || typeof input !== 'string') return '';
    const trimmed = input.trim();
    if (!trimmed) return '';
    try {
        if (trimmed.includes('room=')) {
            const urlObj = trimmed.startsWith('http') ? new URL(trimmed) : new URL('https://local-cast.org/' + trimmed.replace(/^\/+/, ''));
            const r = urlObj.searchParams.get('room');
            if (r) return r.trim();
        }
    } catch (e) {}
    return trimmed;
}

function normalizeRoomPeerId(raw) {
    const val = extractRoomParam(raw);
    if (!val) return null;
    if (/^(host_|guest_|magic_)/i.test(val)) {
        const clean = val.replace(/[^a-zA-Z0-9_-]/g, '');
        return clean.length >= 6 ? clean : null;
    }
    if (/^lc_room_/i.test(val)) {
        const slug = sanitizeVanitySlug(val.slice(8)).toLowerCase();
        return slug.length >= 3 ? `lc_room_${slug}` : null;
    }
    const slug = sanitizeVanitySlug(val).toLowerCase();
    return slug.length >= 3 ? `lc_room_${slug}` : null;
}

function formatRoomDisplayCode(peerId) {
    if (!peerId) return '...';
    if (peerId.toLowerCase().startsWith('lc_room_')) {
        return peerId.slice(8).toUpperCase();
    }
    return peerId;
}

function getHostShareUrl(peerId) {
    if (!peerId) return '';
    let param = peerId;
    if (peerId.toLowerCase().startsWith('lc_room_')) {
        const display = formatRoomDisplayCode(peerId);
        // Preserve lc_room_ prefix if the slug itself begins with a reserved peer prefix
        param = /^(host_|guest_|magic_)/i.test(display) ? peerId : display;
    }
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(param)}`;
}

async function copyHostShareUrl(btn) {
    let url = (peer && peer.id) ? getHostShareUrl(peer.id) : '';
    if (!url && joinUrl && /^https?:\/\//.test(joinUrl.value.trim())) {
        url = joinUrl.value.trim();
    }
    if (!url) {
        showToast('Room is still connecting — try Copy again in a moment.', 'warning');
        return;
    }
    try {
        await navigator.clipboard.writeText(url);
    } catch (e) {
        const temp = document.createElement('textarea');
        temp.value = url;
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        const focused = document.activeElement;
        temp.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch (copyErr) {}
        temp.remove();
        if (focused) focused.focus();
        if (!copied) {
            showToast('Could not copy automatically. Select and copy the invite link manually.', 'warning');
            if (joinUrl && !shareModal.classList.contains('hidden')) {
                joinUrl.focus();
                joinUrl.select();
            }
            return;
        }
    }
    if (btn) {
        btn.classList.add('copied');
        const copyText = btn.querySelector('.copy-text');
        if (copyText) copyText.textContent = 'COPIED!';
        setTimeout(() => {
            btn.classList.remove('copied');
            if (copyText) copyText.textContent = 'COPY';
        }, 2000);
    }
    showToast('Connection URL copied to clipboard!');
}

let customVanitySlug = (() => {
    try { return sanitizeVanitySlug(localStorage.getItem('localcast_vanity_slug') || ''); } catch (e) { return ''; }
})();

const urlParams = new URLSearchParams(window.location.search);
const rawRoomParam = urlParams.get('room');
const roomCode = normalizeRoomPeerId(rawRoomParam);
const magicPeerId = urlParams.get('peer');
const magicFileId = urlParams.get('file');
const explicitGuestView = urlParams.get('view') === 'guest';

if (roomCode || rawRoomParam || (magicPeerId && magicFileId) || explicitGuestView) {
    isHost = false;
}
document.body.classList.toggle('host-mode', isHost);

const roomActivityEntries = [];
function logRoomActivity(message, tone = 'info') {
    try {
        const now = new Date();
        const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
        const safeTone = /^(info|success|warning|danger)$/.test(tone) ? tone : 'info';
        roomActivityEntries.unshift({ time: timeStr, message: String(message), tone: safeTone });
        if (roomActivityEntries.length > 40) roomActivityEntries.length = 40;

        const feedEl = document.getElementById('session-activity-feed');
        const countEl = document.getElementById('telemetry-activity-count');
        if (countEl) countEl.textContent = String(roomActivityEntries.length);
        if (feedEl) {
            feedEl.innerHTML = roomActivityEntries.map(item =>
                `<div class="activity-entry activity-${item.tone}"><span class="activity-time">${escapeHtml(item.time)}</span><span>${escapeHtml(item.message)}</span></div>`
            ).join('');
        }
    } catch (e) {}
}

function isPdfFile(name, mime) {
    const lower = (name || '').toLowerCase();
    return (mime && mime.toLowerCase() === 'application/pdf') || lower.endsWith('.pdf');
}

function revokeActiveMediaModalUrls() {
    if (typeof mediaContainer !== 'undefined' && mediaContainer) {
        const prevEl = mediaContainer.querySelector('video, audio, img, iframe');
        if (prevEl && prevEl.src && prevEl.src.startsWith('blob:')) {
            try { URL.revokeObjectURL(prevEl.src); } catch (e) {}
        }
    }
    if (typeof btnDownloadMedia !== 'undefined' && btnDownloadMedia && btnDownloadMedia.href && btnDownloadMedia.href.startsWith('blob:')) {
        try { URL.revokeObjectURL(btnDownloadMedia.href); } catch (e) {}
        btnDownloadMedia.removeAttribute('href');
    }
}

async function createSafePdfBlobUrl(blob) {
    if (!blob || typeof blob.slice !== 'function') return null;
    try {
        const headBuf = await blob.slice(0, 5).arrayBuffer();
        const bytes = new Uint8Array(headBuf);
        if (bytes.length < 5 || bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46 || bytes[4] !== 0x2D) {
            return null;
        }
    } catch (e) {
        return null;
    }
    const safeBlob = new Blob([blob], { type: 'application/pdf' });
    return URL.createObjectURL(safeBlob);
}

function openPdfInMediaModal(url, name) {
    if (!mediaModal || !mediaContainer) return;
    revokeActiveMediaModalUrls();
    if (typeof currentMediaNodeMeta !== 'undefined') currentMediaNodeMeta = null;
    if (typeof setWatchPartyUIActive === 'function') setWatchPartyUIActive(false);
    if (btnWatchPartyToggle) btnWatchPartyToggle.classList.add('hidden');
    const bufferContainer = document.getElementById('stream-buffer-container');
    if (bufferContainer) bufferContainer.classList.add('hidden');
    mediaModal.classList.remove('hidden');
    if (mediaTitle) mediaTitle.innerText = `📄 ${name}`;
    mediaContainer.innerHTML = `<iframe src="${url}#view=FitH" title="${escapeHtml(name)}" style="width:100%; height:72vh; border:none; display:block; background:#141822;"></iframe>`;
    if (btnDownloadMedia) {
        btnDownloadMedia.href = url;
        btnDownloadMedia.download = name;
        btnDownloadMedia.style.display = 'block';
        btnDownloadMedia.textContent = 'DOWNLOAD PDF';
    }
}

// syncActiveViewAds is managed by js/ads.js (fallback kept only if module absent)
if (typeof window.syncActiveViewAds !== 'function') {
    window.syncActiveViewAds = function() {};
}

function focusGuestJoinInput() {
    const form = document.getElementById('guest-join-form');
    const input = document.getElementById('guest-room-input');
    if (!form || !input) return;
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input.focus({ preventScroll: true });
}

function showGuestView() {
    if (!guestView) return;
    document.body.classList.add('guest-disconnected');
    guestView.classList.remove('hidden');
    if (hostView) hostView.classList.add('hidden');
    if (clientView) clientView.classList.add('hidden');
    const input = document.getElementById('guest-room-input');
    if (input) {
        input.value = roomCode
            ? formatRoomDisplayCode(roomCode)
            : (rawRoomParam ? extractRoomParam(rawRoomParam) : '');
    }
    const guestStateText = document.getElementById('guest-state-text');
    if (guestStateText && statusText) guestStateText.textContent = statusText.textContent;
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}

function showClientView() {
    if (!guestView) return;
    document.body.classList.remove('guest-disconnected');
    guestView.classList.add('hidden');
    if (hostView) hostView.classList.add('hidden');
    if (clientView) clientView.classList.remove('hidden');
    renderGuidedGuestFiles();
    syncActiveViewAds();
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}

function initApp() {
    try {
        if (magicPeerId && magicFileId) {
            initMagicPeer(magicPeerId, magicFileId);
        } else if (isHost) {
            hostView.classList.remove('hidden');
            syncActiveViewAds();
            initHost().catch(err => {
                console.error("Host init error:", err);
                setupHostPeer();
            });
        } else {
            showGuestView();
            if (roomCode) {
                initClient().catch(err => {
                    console.error("Client init error:", err);
                    setupClientPeer();
                });
            } else {
                updateStatus('NOT CONNECTED', 'offline');
            }
        }
        setTimeout(syncActiveViewAds, 800);
        setTimeout(syncActiveViewAds, 2200);
    } catch(err) {
        console.error("initApp fatal error:", err);
        try {
            if (isHost) setupHostPeer(); else setupClientPeer();
        } catch(e) {}
    }
}

function closeMagicLinkModal() {
    const modal = document.getElementById('magic-link-modal');
    if (modal) modal.classList.add('hidden');
    if (magicPeerInstance) {
        try { magicPeerInstance.destroy(); } catch (e) {}
        magicPeerInstance = null;
    }
}

async function initMagicPeer(targetPeerId, targetFileId) {
    const magicModal = document.getElementById('magic-link-modal');
    if (!magicModal) return;
    if (magicPeerInstance) {
        try { magicPeerInstance.destroy(); } catch (e) {}
        magicPeerInstance = null;
    }
    magicModal.classList.remove('hidden');
    const magicStatus = document.getElementById('magic-status');
    const magicProgressBar = document.getElementById('magic-progress-fill');
    const magicProgressText = document.getElementById('magic-progress-text');
    const magicFilename = document.getElementById('magic-filename');
    const magicCloseBtn = document.getElementById('btn-close-magic');
    if (magicCloseBtn) magicCloseBtn.onclick = closeMagicLinkModal;
    
    magicPeerInstance = new Peer(generatePeerId('magic_'), getPeerConfig());
    const magicPeer = magicPeerInstance;
    magicPeer.on("error", err => {
        console.error("PeerJS Magic Error:", err);
        if (magicStatus) {
            magicStatus.textContent = err && err.type === 'peer-unavailable'
                ? 'Host is offline or the link expired. Close this and request a new link.'
                : 'Connection failed. Close this and request a new link.';
            magicStatus.style.color = 'var(--neon-red)';
        }
    });
    magicPeer.on('open', (id) => {
                    magicStatus.textContent = 'Connecting to Host...';
        const conn = magicPeer.connect(targetPeerId, { reliable: true });
        conn.on('error', err => {
            console.error('Magic-link connection error:', err);
            if (magicStatus) {
                magicStatus.textContent = 'Host is offline or the link expired. Close this and request a new link.';
                magicStatus.style.color = 'var(--neon-red)';
            }
        });
        
        conn.on('open', () => {
            magicStatus.textContent = 'Requesting File...';
            sendEcdhHandshake(conn);
            conn.send({ type: 'REQUEST_MAGIC_FILE', fileId: targetFileId });
        });
        
        let fileTransfer = null;
        
        conn.on('data', async (data) => {
            if (data.type === 'ECDH_KEY_EXCHANGE') {
                e2eeCapablePeers.add(conn.peer);
                handlePeerEcdhKey(conn.peer, data.publicKey).then(async key => {
                    if (!key) return;
                    if (!conn._ecdhSent) {
                        conn._ecdhSent = true;
                        sendEcdhHandshake(conn);
                    }
                    try {
                        const fp = await computePeerSafetyFingerprint(conn.peer);
                        const el = document.getElementById('magic-safety-fingerprint');
                        if (fp && el) el.textContent = `Safety fingerprint: ${fp.emojiString}  ${fp.hexString}`;
                    } catch(e) {}
                });
                return;
            }
            if (data.type === 'CLIENT_UPLOAD_CHUNK' && !data.e2ee && data.chunk && peerRequiresE2EE(conn.peer)) {
                console.warn('Rejected plaintext magic-link chunk from ECDH peer');
                return;
            }
            if (data.type === 'CLIENT_UPLOAD_CHUNK' && data.e2ee && data.chunk) {
                try {
                    data.chunk = await decryptE2EEWhenReady(conn.peer, { iv: data.iv, data: data.chunk });
                } catch (e) {
                    console.warn('E2EE magic-link decrypt failed:', e);
                    magicStatus.textContent = 'Decryption Failed!';
                    magicStatus.style.color = 'var(--neon-red)';
                    return;
                }
            }
            if (data.type === 'MAGIC_FILE_ERROR') {
                magicStatus.textContent = 'Error: ' + data.message;
                magicStatus.style.color = 'var(--neon-red)';
            } else if (data.type === 'AUTH_REQUIRED') {
                magicStatus.textContent = 'Host session locked. Enter the password to continue.';
                magicStatus.style.color = 'var(--neon-yellow)';
                const hostPass = await cyberPrompt('This host locked the session. Enter the host password:', '', 'HOST SESSION LOCKED');
                if (hostPass !== null && hostPass !== '') {
                    conn.send({ type: 'AUTH_ATTEMPT', password: hostPass });
                    magicStatus.textContent = 'Checking host password...';
                } else {
                    magicStatus.textContent = 'Closed without authenticating.';
                    magicStatus.style.color = 'var(--neon-red)';
                }
            } else if (data.type === 'AUTH_SUCCESS') {
                magicStatus.textContent = 'Authenticated. Requesting file...';
                magicStatus.style.color = 'var(--neon-blue)';
                conn.send({ type: 'REQUEST_MAGIC_FILE', fileId: targetFileId });
            } else if (data.type === 'AUTH_FAIL') {
                magicStatus.textContent = 'Host password is incorrect. Close this link and request a new one.';
                magicStatus.style.color = 'var(--neon-red)';
            } else if (data.type === 'CLIENT_UPLOAD_CHUNK_START') {
                if (peerRequiresE2EE(conn.peer) && data.e2ee !== true) {
                    magicStatus.textContent = 'Decryption Failed!';
                    magicStatus.style.color = 'var(--neon-red)';
                    return;
                }
                magicStatus.textContent = 'Receiving Data...';
                magicFilename.textContent = data.name;
                fileTransfer = {
                    chunks: new Array(data.totalChunks),
                    receivedSet: new Set(),
                    received: 0,
                    total: data.totalChunks,
                    size: (typeof data.size === 'number' && data.size >= 0) ? data.size : null,
                    expectedSha256: data.sha256 ? String(data.sha256).toLowerCase() : null,
                    e2ee: data.e2ee === true,
                    name: data.name,
                    mime: data.mime,
                    isEncrypted: data.isEncrypted,
                    salt: data.salt,
                    iv: data.iv,
                    completed: false
                };
            } else if (data.type === 'CLIENT_UPLOAD_CHUNK') {
                if (fileTransfer && fileTransfer.e2ee && !data.e2ee) {
                    magicStatus.textContent = 'Decryption Failed!';
                    magicStatus.style.color = 'var(--neon-red)';
                    return;
                }
                if (fileTransfer && !fileTransfer.completed && Number.isInteger(data.index) && data.index >= 0 && data.index < fileTransfer.total) {
                    if (fileTransfer.size !== null && typeof isValidChunkSize === 'function' && !isValidChunkSize(data.chunk, fileTransfer.size, data.index, CHUNK_SIZE)) {
                        magicStatus.textContent = `Transfer failed: invalid chunk ${data.index} size.`;
                        magicStatus.style.color = 'var(--neon-red)';
                        return;
                    }
                    if (!fileTransfer.receivedSet.has(data.index)) {
                        fileTransfer.receivedSet.add(data.index);
                        fileTransfer.received++;
                    }
                    fileTransfer.chunks[data.index] = data.chunk;

                    const pct = Math.floor((fileTransfer.received / fileTransfer.total) * 100);
                    magicProgressBar.style.width = pct + '%';
                    magicProgressText.textContent = pct + '%';

                    if (fileTransfer.received === fileTransfer.total) {
                        (async () => {
                            magicStatus.textContent = 'Verifying file integrity (SHA-256)...';
                            magicStatus.style.color = 'var(--lc-premium, #A78BFA)';
                            const fileBlob = new Blob(fileTransfer.chunks, { type: fileTransfer.mime });
                            if (fileTransfer.size !== null && fileBlob.size !== fileTransfer.size) {
                                magicStatus.textContent = `Verification failed: expected ${fileTransfer.size} bytes, got ${fileBlob.size} bytes.`;
                                magicStatus.style.color = 'var(--neon-red)';
                                return;
                            }
                            if (fileTransfer.expectedSha256 && typeof computeSha256Hex === 'function') {
                                const actualHash = await computeSha256Hex(fileBlob);
                                if (actualHash !== fileTransfer.expectedSha256) {
                                    magicStatus.textContent = 'Verification failed: SHA-256 checksum mismatch.';
                                    magicStatus.style.color = 'var(--neon-red)';
                                    return;
                                }
                            }

                            const finalizeMagic = (blobToSave) => {
                                fileTransfer.completed = true;
                                magicStatus.textContent = 'Verified & Download Complete!';
                                magicStatus.style.color = 'var(--neon-green)';
                                const a = document.createElement('a');
                                const objUrl = URL.createObjectURL(blobToSave);
                                a.href = objUrl;
                                a.download = sanitizeFilename(fileTransfer.name);
                                document.body.appendChild(a);
                                a.click();
                                setTimeout(() => { if (a.parentNode) a.remove(); URL.revokeObjectURL(objUrl); }, 10000);
                                setTimeout(() => {
                                    conn.send({ type: 'UPLOAD_COMPLETE', fileId: targetFileId });
                                    setTimeout(() => { conn.close(); }, 500);
                                }, 1000);
                            };

                            if (fileTransfer.isEncrypted) {
                                while (true) {
                                    magicStatus.textContent = 'Awaiting password...';
                                    magicStatus.style.color = 'var(--lc-warn, #FFB454)';
                                    const pwd = await cyberPrompt("This file is encrypted. Enter Vault Password:", "", "VAULT DECRYPTION");
                                    if (pwd === null) {
                                        magicStatus.textContent = 'Decryption canceled.';
                                        magicStatus.style.color = 'var(--neon-red)';
                                        return;
                                    }
                                    magicStatus.textContent = 'Decrypting...';
                                    magicStatus.style.color = 'var(--lc-premium, #A78BFA)';
                                    try {
                                        const buffer = await fileBlob.arrayBuffer();
                                        const decryptedBuffer = await decryptFile(buffer, pwd, fileTransfer.salt, fileTransfer.iv);
                                        const decryptedBlob = new Blob([decryptedBuffer], { type: fileTransfer.mime });
                                        finalizeMagic(decryptedBlob);
                                        return;
                                    } catch (e) {
                                        magicStatus.textContent = 'Wrong password — retry without re-downloading.';
                                        magicStatus.style.color = 'var(--neon-red)';
                                        const retry = await cyberConfirm('Incorrect password. Try another password? (File is already verified locally.)', 'DECRYPTION FAILED', true);
                                        if (!retry) return;
                                    }
                                }
                            } else {
                                finalizeMagic(fileBlob);
                            }
                        })();
                    }
                }
            }
        });
        
        conn.on('close', () => {
            if (typeof peerEcdhSharedKeys !== 'undefined') peerEcdhSharedKeys.delete(conn.peer);
            if (typeof peerEcdhPublicKeys !== 'undefined') peerEcdhPublicKeys.delete(conn.peer);
            if (typeof e2eeCapablePeers !== 'undefined') e2eeCapablePeers.delete(conn.peer);
            refreshE2eeBadge();
            if (!(fileTransfer && fileTransfer.completed)) {
                if (magicStatus) {
                    magicStatus.textContent = 'Connection lost.';
                    magicStatus.style.color = 'var(--neon-red)';
                }
            }
        });
    });
}


// --- HOST LOGIC ---
async function initHost() {
    updateStatus('CONNECTING...', 'offline');
    
    setupHostActions();
    renderHostExplorer();
    
    try {
        // initDB has already restored the tree and pruned expired files.
        // Reading it again can bring expired entries back during a slow write.
        if (vfs.root.children.length) {

            // Backfill missing thumbnails for existing media files
            (async () => {
                let updated = false;
                async function backfill(node) {
                    if (node.type === 'file' && !node.thumbnail && node.fileObj) {
                        const isMedia = (node.mime && (node.mime.startsWith('image/') || node.mime.startsWith('video/'))) ||
                                        (node.name && node.name.match(/\.(jpe?g|png|gif|webp|svg|bmp|mp4|webm|mov)$/i));
                        if (isMedia) {
                            try {
                                const thumb = await generateThumbnail(node.fileObj);
                                if (thumb) {
                                    node.thumbnail = thumb;
                                    updated = true;
                                }
                            } catch(e) {}
                        }
                    }
                    if (node.children) {
                        for (const c of node.children) await backfill(c);
                    }
                }
                await backfill(vfs.root);
                if (updated) {
                    saveVFSToDB();
                    renderHostExplorer();
                    broadcastTree();
                }
            })();
        }
    } catch(e) {
        console.warn("VFS restore warning:", e);
    }

    try {
        await importPendingShareFiles();
    } catch (e) {
        console.warn('Share target import could not finish:', e);
    }
    
    try {
        const savedHostPass = await localforage.getItem("host_password");
        if (savedHostPass) {
            hostPassword = savedHostPass;
            if (iconUnlocked) iconUnlocked.classList.add('hidden');
            if (iconLocked) iconLocked.classList.remove('hidden');
        }
    } catch(e) {
        console.warn("Host password restore warning:", e);
    }

    const btnCyberspaceEl = document.getElementById('btn-cyberspace');
    if (btnCyberspaceEl) btnCyberspaceEl.classList.remove('hidden');
    const btnCbHeaderHost = document.getElementById('btn-cyberboard-header');
    if (btnCbHeaderHost) btnCbHeaderHost.classList.remove('hidden');

    if (btnLock) {
        btnLock.classList.remove('hidden');
        btnLock.addEventListener('click', async () => {
            if (!hostPassword) {
                const pwd = await cyberPrompt("Enter a password to lock this session:", "", "SESSION LOCK");
                if (pwd) {
                    hostPassword = pwd;
                    try { await localforage.setItem("host_password", hostPassword); } catch(e) {}
                    if (iconUnlocked) iconUnlocked.classList.add('hidden');
                    if (iconLocked) iconLocked.classList.remove('hidden');
                    const hasActiveGuests = connections.some(conn => conn.isAuthenticated);
                    // A lock must release the host's own capture as well as the
                    // per-guest calls, or a later authenticated guest can be
                    // auto-called with the still-live screen stream.
                    stopHostCaptureForLock();
                    guestNativePermissions = {};
                    nativeVaultOTP = null;
                    if (typeof activeNuclearVotes !== 'undefined') activeNuclearVotes = {};
                    if (typeof nuclearVoteTimers !== 'undefined') {
                        Object.keys(nuclearVoteTimers).forEach(k => { clearTimeout(nuclearVoteTimers[k]); delete nuclearVoteTimers[k]; });
                    }
                    if (typeof swarmBitfields !== 'undefined' && swarmBitfields) swarmBitfields.clear();
                    Object.keys(incomingTransfers).forEach(tid => {
                        if (typeof failTransfer === 'function') { try { failTransfer(tid, 'SESSION LOCKED'); } catch (e) {} }
                        delete incomingTransfers[tid];
                    });
                    connections.forEach(conn => {
                        // Locking is retroactive: a guest already in the room loses
                        // its tree and must re-authenticate like a new guest.
                        revokeHostMediaForConnection(conn.peer);
                        conn.isAuthenticated = false;
                        conn.unlockedFolders = new Set();
                        if (typeof onPeerDisconnectedFromPad === 'function') onPeerDisconnectedFromPad(conn.peer);
                        try { conn.send({ type: 'AUTH_REQUIRED' }); } catch (e) {}
                    });
                    broadcastPeers();
                    showToast(hasActiveGuests ? "Session locked; connected guests must re-authenticate" : "Session locked");
                }
            } else {
                if (await cyberConfirm("Remove password protection from this session?", "SECURITY PROTOCOL")) {
                    hostPassword = null;
                    try { await localforage.removeItem("host_password"); } catch(e) {}
                    if (iconUnlocked) iconUnlocked.classList.remove('hidden');
                    if (iconLocked) iconLocked.classList.add('hidden');
                    showToast("Session lock removed");
                    connections.forEach(conn => {
                        if (conn.open && !conn.isAuthenticated && !conn.isLockedOut) {
                            conn.isAuthenticated = true;
                            safeSend(conn, { type: 'AUTH_SUCCESS' });
                            safeSend(conn, { type: 'TREE', tree: vfs.getTree(conn.unlockedFolders || new Set()) });
                            safeSend(conn, { type: 'GUEST_PERMISSIONS', permissions: conn.permissions });
                            if (typeof sendExistingSwarmBitfieldsToConn === 'function') sendExistingSwarmBitfieldsToConn(conn);
                        }
                    });
                    broadcastPeers();
                    broadcastNetworkMap();
                }
            }
        });
    }

    try {
        await localforage.removeItem("host_peer_id");
    } catch(e) {}
    let hostOpenTimeout = null;
    let hostReconnectTimer = null;
    let hostVanityRetries = 0;

    function cleanupAllHostConnections() {
        try {
            connections.forEach(c => { try { c.close(); } catch(e) {} });
        } catch(e) {}
        connections = [];
        activePeers = {};
        if (typeof intercomUsers !== 'undefined' && intercomUsers && typeof intercomUsers.clear === 'function') {
            intercomUsers.clear();
        }
        if (typeof peerEcdhSharedKeys !== 'undefined' && peerEcdhSharedKeys && typeof peerEcdhSharedKeys.clear === 'function') {
            peerEcdhSharedKeys.clear();
        }
        if (typeof peerEcdhPublicKeys !== 'undefined' && peerEcdhPublicKeys && typeof peerEcdhPublicKeys.clear === 'function') {
            peerEcdhPublicKeys.clear();
        }
        if (typeof e2eeCapablePeers !== 'undefined') e2eeCapablePeers.clear();
        refreshE2eeBadge();
        if (typeof activeScreenCalls !== 'undefined' && activeScreenCalls) {
            Object.values(activeScreenCalls).forEach(call => { try { call.close(); } catch(e) {} });
            activeScreenCalls = {};
        }
        if (typeof swarmBitfields !== 'undefined' && swarmBitfields && typeof swarmBitfields.clear === 'function') {
            swarmBitfields.clear();
        }
        if (typeof updateTelemetryPeers === 'function') updateTelemetryPeers();
    }

    function scheduleHostRestart(delayMs) {
        if (isServerBurned) return;
        if (hostReconnectTimer) clearTimeout(hostReconnectTimer);
        hostReconnectTimer = setTimeout(() => {
            hostReconnectTimer = null;
            setupHostPeer();
        }, delayMs);
    }

    setupHostPeer = function(attempts = 0) {
        if (typeof Peer === 'undefined') {
            if (attempts < 25) {
                setTimeout(() => setupHostPeer(attempts + 1), 200);
                return;
            }
            updateStatus('PEERJS ERROR', 'offline');
            showToast("WebRTC library loading failed. Please refresh.");
            return;
        }

        if (hostOpenTimeout) {
            clearTimeout(hostOpenTimeout);
            hostOpenTimeout = null;
        }
        if (hostReconnectTimer) {
            clearTimeout(hostReconnectTimer);
            hostReconnectTimer = null;
        }

        cleanupAllHostConnections();

        if (peer && !peer.destroyed) {
            try { peer.destroy(); } catch(e) {}
        }

        const targetHostId = (customVanitySlug && customVanitySlug.length >= 3)
            ? `lc_room_${customVanitySlug.toLowerCase()}`
            : generatePeerId('host_');
        peer = new Peer(targetHostId, getPeerConfig());

        hostOpenTimeout = setTimeout(() => {
            if (isServerBurned) return;
            if (!peer || !peer.open) {
                console.warn("Signaling broker handshake timeout, rotating ID...");
                window.LocalCastNetwork?.recordConnectionError('signaling-timeout');
                updateStatus('RECONNECTING...', 'offline');
                setupHostPeer();
            }
        }, 10000);

        peer.on('error', (err) => {
            if (isServerBurned) return;
            clearTimeout(hostOpenTimeout);
            console.error("PeerJS Host Error:", err);
            if (err.type === 'unavailable-id') {
                if (customVanitySlug && hostVanityRetries < 2) {
                    hostVanityRetries++;
                    updateStatus('RETRYING...', 'offline');
                    scheduleHostRestart(1200);
                    return;
                }
                if (customVanitySlug) {
                    const taken = customVanitySlug.toUpperCase();
                    customVanitySlug = '';
                    hostVanityRetries = 0;
                    try { localStorage.removeItem('localcast_vanity_slug'); } catch(e) {}
                    const vanityInput = document.getElementById('vanity-room-input');
                    if (vanityInput) vanityInput.value = '';
                    showToast(`Room code "${taken}" is currently in use — switched to a unique ID.`);
                    logRoomActivity(`Vanity code "${taken}" already taken; rotated ID`, 'warning');
                }
                updateStatus('RETRYING...', 'offline');
                scheduleHostRestart(800);
            } else if (err.type === 'invalid-id') {
                customVanitySlug = '';
                hostVanityRetries = 0;
                try { localStorage.removeItem('localcast_vanity_slug'); } catch(e) {}
                updateStatus('RETRYING...', 'offline');
                scheduleHostRestart(800);
            } else if (err.type === 'server-error' || err.type === 'socket-error' || err.type === 'network' || err.type === 'socket-closed') {
                window.LocalCastNetwork?.recordConnectionError(err.type, err.message);
                if (peer && !peer.destroyed && peer.id && typeof peer.reconnect === 'function' && peer.disconnected) {
                    updateStatus('RECONNECTING...', 'offline');
                    try { peer.reconnect(); } catch(e) { scheduleHostRestart(1500); }
                } else if (!peer || !peer.open) {
                    updateStatus('RETRYING...', 'offline');
                    scheduleHostRestart(1500);
                }
            } else if (err.type === 'peer-unavailable') {
                // Ignore transient peer disconnect
            } else {
                updateStatus('OFFLINE', 'offline');
                if (hostReconnectTimer) clearTimeout(hostReconnectTimer);
                hostReconnectTimer = setTimeout(() => {
                    hostReconnectTimer = null;
                    if (!peer || !peer.open) {
                        updateStatus('RECONNECTING...', 'offline');
                        setupHostPeer();
                    }
                }, 3000);
            }
        });

        peer.on('disconnected', () => {
            if (isServerBurned) return;
            if (peer && !peer.destroyed && typeof peer.reconnect === 'function') {
                try { peer.reconnect(); } catch(e) {}
            }
        });

        peer.on('call', handleIncomingCall);


        peer.on('open', (id) => {
            clearTimeout(hostOpenTimeout);
            if (hostReconnectTimer) { clearTimeout(hostReconnectTimer); hostReconnectTimer = null; }
            hostVanityRetries = 0;
            if (window.LocalCastNetwork) window.LocalCastNetwork.clearConnectionError();
            updateStatus('HOST ACTIVE', 'online');
            const displayCode = formatRoomDisplayCode(id);
            const connectUrl = getHostShareUrl(id);

            // Lazy-load QR only if the Share modal is currently open; otherwise render on open
            if (shareModal && !shareModal.classList.contains('hidden')) {
                renderHostQR(connectUrl);
            }
            if (joinInfo) joinInfo.classList.remove('hidden');
            if (joinUrl) joinUrl.value = connectUrl;
            const shareRoomCodeDisplay = document.getElementById('share-room-code-display');
            if (shareRoomCodeDisplay) shareRoomCodeDisplay.textContent = displayCode;
            const heroRoomDisplay = document.getElementById('hero-room-code-display');
            if (heroRoomDisplay) heroRoomDisplay.textContent = displayCode;
            const vanityInputEl = document.getElementById('vanity-room-input');
            if (vanityInputEl && customVanitySlug) vanityInputEl.value = customVanitySlug.toUpperCase();
            if (window.LocalCastSettings && window.LocalCastNetwork) {
                const expiryMins = window.LocalCastSettings.get('roomExpiryMinutes');
                if (expiryMins > 0) window.LocalCastNetwork.setRoomExpiration(expiryMins);
                window.LocalCastNetwork.inspectPeerConnections().catch(() => {});
            }
            logRoomActivity(`Host mesh online (${displayCode})`, 'success');
            
        });

        peer.on('connection', (conn) => {
            conn.isAuthenticated = !hostPassword;
            connections.push(conn);
            conn.unlockedFolders = new Set();
            conn.permissions = { upload: false, chat: true, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false };

            const handleOpen = () => {
                logRoomActivity(`Peer connected (${conn.peer.slice(-8)})`, 'success');
                sendEcdhHandshake(conn);
                refreshE2eeBadge();
                if (hostPassword && !conn.isAuthenticated) {
                    conn.send({ type: 'AUTH_REQUIRED' });
                } else {
                    conn.send({ type: 'TREE', tree: vfs.getTree(conn.unlockedFolders || new Set()) });
                    conn.send({ type: 'GUEST_PERMISSIONS', permissions: conn.permissions });
                    if (typeof sendExistingSwarmBitfieldsToConn === 'function') sendExistingSwarmBitfieldsToConn(conn);
                    broadcastPeers();
                    broadcastNetworkMap();
                }
            };

            if (conn.open) {
                handleOpen();
            } else {
                conn.on('open', handleOpen);
            }
        
        conn.on('data', async (data) => {
            if (!data || typeof data !== 'object') return;
            if (window.handlePluginMessage && conn.isAuthenticated) window.handlePluginMessage(data, conn);
            if (data.type === 'ECDH_KEY_EXCHANGE') {
                e2eeCapablePeers.add(conn.peer);
                handlePeerEcdhKey(conn.peer, data.publicKey).then(key => {
                    if (key && !conn._ecdhSent) {
                        conn._ecdhSent = true;
                        sendEcdhHandshake(conn);
                    }
                });
                return;
            }
            if (data.type === 'CLIENT_UPLOAD_CHUNK' && !data.e2ee && data.chunk && conn.isAuthenticated && peerRequiresE2EE(conn.peer)) {
                console.warn('Rejected plaintext upload chunk from ECDH peer');
                return;
            }
            if (data.type === 'CLIENT_UPLOAD_CHUNK' && data.e2ee && data.chunk && conn.isAuthenticated) {
                try {
                    data.chunk = await decryptE2EEWhenReady(conn.peer, { iv: data.iv, data: data.chunk });
                } catch (e) {
                    console.warn('E2EE upload chunk decrypt failed:', e);
                    return;
                }
            }
            if (data.type === 'UPLOAD_COMPLETE' && conn.isAuthenticated && data.fileId) {
                const node = vfs.findNode(data.fileId);
                if (node && isNodeAuthorizedForConnection(node, conn) && claimBurnDelivery(conn, data.fileId)) {
                    consumeBurnNodeOnHost(data.fileId);
                    // The magic-link receiver is finished; close the short-lived
                    // channel so its key cannot linger in the active-peer badge.
                    setTimeout(() => { try { conn.close(); } catch(e) {} }, 250);
                }
                return;
            }
            if (data.type === 'SWARM_REQUEST_CHUNK') {
                if (!conn.isAuthenticated) return;
                const node = vfs.findNode(data.fileId);
                if (!node || node.type !== 'file' || !isNodeAuthorizedForConnection(node, conn)) return;
                handleHostSwarmChunkRequest(conn, data.fileId, data.chunkIndex);
                return;
            }
            if (data.type === 'SWARM_HAVE') {
                if (!conn.isAuthenticated) return;
                const node = vfs.findNode(data.fileId);
                if (!node || !isNodeAuthorizedForConnection(node, conn)) return;
                const originPeer = conn.peer;
                registerSwarmHave(originPeer, data.fileId, data.chunkIndex);
                connections.forEach(c => {
                    if (c.peer !== originPeer && c !== conn && c.open && c.isAuthenticated && isNodeAuthorizedForConnection(node, c)) {
                        try { c.send({ type: 'SWARM_HAVE', fileId: data.fileId, chunkIndex: data.chunkIndex, fromPeer: originPeer }); } catch(e) {}
                    }
                });
                return;
            }
            if (data.type === 'SWARM_HAVES') {
                if (!conn.isAuthenticated) return;
                const node = vfs.findNode(data.fileId);
                if (!node || !isNodeAuthorizedForConnection(node, conn)) return;
                if (Array.isArray(data.chunkIndices)) {
                    const originPeer = conn.peer;
                    registerSwarmHaves(originPeer, data.fileId, data.chunkIndices);
                    connections.forEach(c => {
                        if (c.peer !== originPeer && c !== conn && c.open && c.isAuthenticated && isNodeAuthorizedForConnection(node, c)) {
                            try { c.send({ type: 'SWARM_HAVES', fileId: data.fileId, chunkIndices: data.chunkIndices, totalChunks: data.totalChunks, fromPeer: originPeer }); } catch(e) {}
                        }
                    });
                }
                return;
            }
            if (data.type === 'SWARM_RELAY_REQUEST') {
                if (!conn.isAuthenticated || !data.targetPeer) return;
                const node = vfs.findNode(data.fileId);
                if (!node || !isNodeAuthorizedForConnection(node, conn)) return;
                const targetConn = connections.find(c => c.peer === data.targetPeer && c.open && c.isAuthenticated);
                if (targetConn && isNodeAuthorizedForConnection(node, targetConn)) {
                    try {
                        targetConn.send({
                            type: 'SWARM_REQUEST_CHUNK',
                            fileId: data.fileId,
                            chunkIndex: data.chunkIndex,
                            requesterPeer: conn.peer
                        });
                    } catch(e) {}
                }
                return;
            }
            if (data.type === 'SWARM_RELAY_CHUNK' && !data.e2ee && peerRequiresE2EE(conn.peer)) {
                console.warn('Rejected plaintext swarm relay from ECDH peer');
                return;
            }
            if (data.type === 'SWARM_RELAY_CHUNK') {
                if (!conn.isAuthenticated || !data.targetPeer) return;
                const node = vfs.findNode(data.fileId);
                if (!node || !isNodeAuthorizedForConnection(node, conn)) return;
                const targetConn = connections.find(c => c.peer === data.targetPeer && c.open && c.isAuthenticated);
                if (targetConn && isNodeAuthorizedForConnection(node, targetConn)) {
                    try {
                        // The relay is the trust boundary: decrypt from the
                        // sender when needed, then always encrypt for the
                        // target's own key (never forward plaintext).
                        const plain = data.e2ee
                            ? await decryptE2EEWhenReady(conn.peer, { iv: data.iv, data: data.chunk })
                            : data.chunk;
                        const targetKey = await waitForEcdhKey(targetConn.peer, 12000);
                        if (!targetKey) throw new Error('target ECDH key unavailable');
                        const reenc = await encryptE2EE(targetConn.peer, plain);
                        if (!reenc) throw new Error('relay re-encrypt failed');
                        targetConn.send({
                            type: 'SWARM_CHUNK_DATA',
                            fileId: data.fileId,
                            chunkIndex: data.chunkIndex,
                            chunk: reenc.data,
                            iv: reenc.iv,
                            e2ee: true,
                            fromPeer: conn.peer
                        });
                    } catch(e) { console.warn('E2EE swarm relay failed:', e); }
                }
                return;
            }
            if (data.type === 'REQUEST_MAGIC_FILE') {
                const node = vfs.findNode(data.fileId);
                // Reuse the single authorisation walk: authenticated peer, and no
                // lock, vault, native root or Dead Drop anywhere on the parent chain.
                if (node && node.type === 'file' && isNodeAuthorizedForConnection(node, conn)) {
                    // Burn is consumed only when the receiver acknowledges the
                    // completed download, never just because the sender loop ended.
                    sendFileInChunks(conn, node.id, node.fileObj, node.name, node.mime, 'CLIENT_UPLOAD_CHUNK', { isEncrypted: node.isEncrypted, salt: node.salt, iv: node.iv }).then(ok => {
                        if (!ok) {
                            try { conn.send({ type: 'MAGIC_FILE_ERROR', message: 'Secure channel unavailable.' }); } catch(e) {}
                        }
                    }).catch(err => console.warn('Magic-link send failed:', err));
                } else {
                    conn.send({ type: 'MAGIC_FILE_ERROR', message: 'File not found or access denied.' });
                }
                return;
            }
            if (data.type === 'AUTH_ATTEMPT') {
                if (conn.isLockedOut) {
                    conn.send({ type: 'AUTH_FAIL', message: 'Maximum attempts exceeded. Connection locked out.' });
                    setTimeout(() => conn.close(), 500);
                    return;
                }
                if (conn.isAuthenticated) {
                    conn.send({ type: 'AUTH_SUCCESS' });
                    conn.send({ type: 'TREE', tree: vfs.getTree(conn.unlockedFolders || new Set()) });
                    conn.send({ type: 'GUEST_PERMISSIONS', permissions: conn.permissions });
                    if (typeof sendExistingSwarmBitfieldsToConn === 'function') sendExistingSwarmBitfieldsToConn(conn);
                    broadcastPeers();
                    broadcastNetworkMap();
                    return;
                }
                if (data.password === hostPassword) {
                    conn.isAuthenticated = true;
                    conn.authFailures = 0;
                    conn.send({ type: 'AUTH_SUCCESS' });
                    conn.send({ type: 'TREE', tree: vfs.getTree(conn.unlockedFolders || new Set()) });
                    conn.send({ type: 'GUEST_PERMISSIONS', permissions: conn.permissions });
                    if (typeof sendExistingSwarmBitfieldsToConn === 'function') sendExistingSwarmBitfieldsToConn(conn);
                    broadcastPeers();
                    broadcastNetworkMap();

                    if (isScreenSharing && localScreenStream) {
                        const call = peer.call(conn.peer, localScreenStream, {
                            metadata: { type: 'SCREEN_SHARE', sharerName: getMyAlias(), sharerId: peer.id }
                        });
                        if (call) {
                            activeScreenCalls[conn.peer] = call;
                            if (typeof optimizeScreenShareCall === 'function') optimizeScreenShareCall(call);
                        }
                        try { conn.send({ type: 'SCREEN_SHARE_STARTED', sharerName: getMyAlias(), sharerId: peer.id }); } catch(e) {}
                    }
                } else {
                    conn.authFailures = (conn.authFailures || 0) + 1;
                    if (conn.authFailures >= 5) {
                        conn.isLockedOut = true;
                        conn.send({ type: 'AUTH_FAIL', message: 'Maximum attempts exceeded. Connection terminated.' });
                        setTimeout(() => conn.close(), 500);
                    } else {
                        conn.send({ type: 'AUTH_FAIL' });
                    }
                }
                return;
            } else if (data.type === 'WHISPER_RELAY' && conn.isAuthenticated) {
                if (!data.enc && peerRequiresE2EE(conn.peer)) return;
                data.fromId = conn.peer;
                if (conn.profile) {
                    data.fromAlias = conn.profile.name || data.fromAlias;
                    data.fromColor = conn.profile.color || data.fromColor;
                }
                let plainMsg = data.msg;
                if (data.enc) {
                    try {
                        plainMsg = new TextDecoder().decode(await decryptE2EEWhenReady(conn.peer, data.enc));
                    } catch (e) {
                        console.warn('E2EE whisper relay decrypt failed:', e);
                        return;
                    }
                }
                if (typeof plainMsg !== 'string' || !plainMsg) return;
                if (data.targetId === (peer ? peer.id : null)) {
                    handleWhisper({ ...data, msg: plainMsg });
                } else {
                    const target = connections.find(c => c.peer === data.targetId && c.open && c.isAuthenticated);
                    if (target) {
                        const targetKey = await waitForEcdhKey(target.peer, 12000);
                        if (!targetKey) return;
                        const reenc = await encryptE2EE(target.peer, plainMsg);
                        if (reenc) {
                            safeSend(target, { type: 'WHISPER', fromId: conn.peer, fromAlias: data.fromAlias, fromColor: data.fromColor, msg: '', enc: reenc });
                        }
                    }
                }
            } else if (data.type === 'ARCADE_RELAY' && conn.isAuthenticated) {
                if (!data.data || typeof data.data !== 'object' || typeof data.data.type !== 'string' || !data.data.type.startsWith('ARCADE_')) return;
                data.data.fromId = conn.peer;
                if (data.targetId === (peer ? peer.id : null)) {
                    // Directed at host
                    handleArcadeNetwork(data.data);
                } else {
                    const target = connections.find(c => c.peer === data.targetId && c.open && c.isAuthenticated);
                    if (target) {
                        safeSend(target, data.data);
                    }
                }
            } else if (['ARCADE_INVITE', 'ARCADE_ACCEPT', 'ARCADE_DECLINE', 'ARCADE_MOVE', 'ARCADE_RESET'].includes(data.type) && conn.isAuthenticated) {
                data.fromId = conn.peer;
                handleArcadeNetwork(data);
            } else if (data.type === 'CHAT_MSG' && conn.isAuthenticated) {
                if (conn.permissions && conn.permissions.chat === false) return;
                const sName = conn.profile ? conn.profile.name : (data.sender || 'Guest');
                const rawColor = conn.profile ? conn.profile.color : (data.color || 'var(--neon-blue)');
                const sColor = typeof sanitizeCssColor === 'function' ? sanitizeCssColor(rawColor) : rawColor;
                appendChatMessage(sName, data.text, 'other', sColor);
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated) {
                        safeSend(c, { type: 'CHAT_MSG', sender: sName, text: data.text, color: sColor });
                    }
                });
            } else if (data.type === 'PAD_EDIT' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.scratchpad) return;
                if (typeof nativePadState !== 'undefined' && nativePadState.isLocked) return;
                if (typeof applyRemotePadEdit === 'function') applyRemotePadEdit(data);
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'PAD_CURSOR' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.scratchpad) return;
                data.peerId = conn.peer;
                if (typeof padPeerCursors !== 'undefined') {
                    padPeerCursors[conn.peer] = {
                        pos: data.pos,
                        selEnd: data.selEnd,
                        fileId: data.fileId,
                        name: data.name,
                        color: data.color
                    };
                    if (typeof getActivePadFile === 'function' && getActivePadFile().id === data.fileId && typeof renderPeerCursor === 'function') {
                        renderPeerCursor(conn.peer, data.pos, data.name, data.color);
                    } else if (typeof removePeerCursor === 'function') {
                        removePeerCursor(conn.peer);
                    }
                }
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'PAD_TAB_CREATE' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.scratchpad) return;
                if (typeof nativePadState !== 'undefined' && nativePadState.isLocked) return;
                const safePadFile = sanitizePadFile(data.file);
                if (safePadFile && typeof nativePadState !== 'undefined' && !nativePadState.files.some(f => f.id === safePadFile.id)) {
                    nativePadState.files.push(safePadFile);
                    if (typeof renderPadTabs === 'function') renderPadTabs();
                    if (typeof saveNativePadState === 'function') saveNativePadState();
                    const safePayload = { type: 'PAD_TAB_CREATE', file: safePadFile };
                    connections.forEach(c => {
                        if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                            safeSend(c, safePayload);
                        }
                    });
                }
            } else if (data.type === 'PAD_TAB_RENAME' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.scratchpad) return;
                if (typeof nativePadState !== 'undefined' && nativePadState.isLocked) return;
                if (typeof renamePadTab === 'function') renamePadTab(data.fileId, data.name, false);
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'PAD_TAB_DELETE' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.scratchpad) return;
                if (typeof nativePadState !== 'undefined' && nativePadState.isLocked) return;
                if (typeof deletePadTab === 'function') deletePadTab(data.fileId, false);
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                        safeSend(c, data);
                    }
                });
            } else if ((data.type === 'PAD_PRESENCE' || data.type === 'PAD_HEARTBEAT') && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.scratchpad) return;
                const pid = conn.peer;
                if (typeof padPeerPresence !== 'undefined') {
                    padPeerPresence[pid] = {
                        name: (conn.profile && conn.profile.name) || conn.guestAlias || ('Peer ' + pid.substring(0, 6)),
                        color: (conn.profile && conn.profile.color) || conn.guestColor || 'var(--neon-blue)',
                        activeFileId: data.activeFileId || 'f_main',
                        inPad: !!data.inPad,
                        lastSeen: Date.now()
                    };
                    if (!data.inPad && typeof removePeerCursor === 'function') {
                        removePeerCursor(pid);
                    }
                    if (typeof updatePadPresenceUI === 'function') updatePadPresenceUI();
                    const presenceBroadcast = {
                        type: 'PAD_PEERS_UPDATE',
                        presenceMap: padPeerPresence
                    };
                    connections.forEach(c => {
                        if (c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                            try { c.send(presenceBroadcast); } catch(e) {}
                        }
                    });
                }
            } else if ((data.type === 'PAD_REQUEST_SYNC' || data.type === 'REQUEST_SCRATCHPAD') && conn.isAuthenticated) {
                if (conn.permissions && conn.permissions.scratchpad) {
                    if (typeof sendPadFullSync === 'function') {
                        sendPadFullSync(conn);
                    }
                } else {
                    conn.send({ type: 'SCRATCHPAD_DENIED', message: 'QuickPad permission required.' });
                }
            } else if (data.type === 'PAD_CODE_OUTPUT' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.scratchpad) return;
                if (typeof handleRemotePadCodeOutput === 'function') handleRemotePadCodeOutput(data);
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                        safeSend(c, data);
                    }
                });
            } else if ((data.type === 'WATCH_PARTY_START' || data.type === 'WATCH_PARTY_SYNC' || data.type === 'WATCH_PARTY_REACT') && conn.isAuthenticated) {
                const wpFileId = data.fileId || (typeof watchPartyFileId !== 'undefined' ? watchPartyFileId : null);
                const wpNode = wpFileId ? vfs.findNode(wpFileId) : null;
                if (data.type === 'WATCH_PARTY_START' || data.type === 'WATCH_PARTY_SYNC') {
                    if (!wpNode || wpNode.type !== 'file' || !isNodeAuthorizedForConnection(wpNode, conn)) {
                        if (data.type === 'WATCH_PARTY_START') {
                            showToast('Watch Party denied: file is locked or unauthorized.', 'warning');
                        }
                        return;
                    }
                }
                if (typeof handleIncomingWatchPartyMessage === 'function') {
                    handleIncomingWatchPartyMessage(data, conn);
                }
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && (!wpNode || isNodeAuthorizedForConnection(wpNode, c))) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'CYBERBOARD_REQUEST_SYNC' && conn.isAuthenticated) {
                if (conn.permissions && conn.permissions.cyberboard) {
                    if (typeof sendCyberboardFullSync === 'function') sendCyberboardFullSync(conn);
                } else {
                    conn.send({ type: 'CYBERBOARD_DENIED', message: 'CyberBoard permission required.' });
                }
            } else if (data.type === 'CYBERBOARD_UPDATE' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.cyberboard) return;
                if (typeof handleRemoteCyberboardUpdate === 'function') handleRemoteCyberboardUpdate(data);
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.cyberboard) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'SCREEN_SHARE_STARTED' && conn.isAuthenticated) {
                showToast(`📺 ${data.sharerName || 'Peer'} started sharing their screen!`, 'info');
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'SCREEN_SHARE_STOPPED' && conn.isAuthenticated) {
                if (typeof currentScreenSharerId !== 'undefined' && currentScreenSharerId && conn.peer !== currentScreenSharerId) return;
                if (typeof closeScreenShareViewer === 'function') closeScreenShareViewer();
                if (!isScreenSharing && typeof activeScreenCalls !== 'undefined') {
                    Object.values(activeScreenCalls).forEach(call => {
                        try { call.close(); } catch (e) {}
                    });
                    activeScreenCalls = {};
                }
                showToast("Screen stream ended by presenter.", "info");
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'WHITEBOARD_DRAW' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.whiteboard) return;
                if (typeof drawLine === 'function' && wbCanvas) {
                    const w = wbCanvas.width; const h = wbCanvas.height;
                    if (w > 0 && h > 0) {
                        drawLine(data.x0 * w, data.y0 * h, data.x1 * w, data.y1 * h, data.color, data.size, data.tool, false);
                    }
                }
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'WHITEBOARD_SHAPE' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.whiteboard) return;
                if (typeof commitShape === 'function' && wbCanvas) {
                    const w = wbCanvas.width; const h = wbCanvas.height;
                    if (w > 0 && h > 0) {
                        commitShape(data.shape, data.x0 * w, data.y0 * h, data.x1 * w, data.y1 * h, data.color, data.size, data.tool, false);
                    }
                }
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'WHITEBOARD_TEXT' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.whiteboard) return;
                if (typeof commitText === 'function' && wbCanvas) {
                    const w = wbCanvas.width; const h = wbCanvas.height;
                    if (w > 0 && h > 0) {
                        commitText(data.x * w, data.y * h, data.text, data.color, data.size, false);
                    }
                }
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'WHITEBOARD_STAMP' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.whiteboard) return;
                const safeStampImg = sanitizeWhiteboardImageUrl(data.image);
                if (!safeStampImg) return;
                data.image = safeStampImg;
                if (typeof stampImageOnWhiteboard === 'function' && wbCanvas) {
                    stampImageOnWhiteboard(safeStampImg, data.x, data.y, data.w, data.h, false);
                }
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'WHITEBOARD_LASER' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.whiteboard) return;
                if (typeof handleLaserPoint === 'function' && wbCanvas) {
                    const w = wbCanvas.width; const h = wbCanvas.height;
                    if (w > 0 && h > 0) {
                        handleLaserPoint(data.x * w, data.y * h, data.color, data.peerName || 'Peer');
                    }
                }
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'WHITEBOARD_THEME' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.whiteboard) return;
                if (typeof setWbTheme === 'function') {
                    setWbTheme(data.theme, false);
                }
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'WHITEBOARD_UNDO' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.whiteboard) return;
                if (typeof undoWb === 'function') {
                    undoWb(true);
                }
            } else if (data.type === 'WHITEBOARD_REDO' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.whiteboard) return;
                if (typeof redoWb === 'function') {
                    redoWb(true);
                }
            } else if (data.type === 'WHITEBOARD_CLEAR' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.whiteboard) return;
                if (typeof clearWhiteboard === 'function') {
                    clearWhiteboard(false);
                } else if (wbCtx && wbCanvas) {
                    wbCtx.clearRect(0, 0, wbCanvas.width, wbCanvas.height);
                }
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'WHITEBOARD_SYNC' && conn.isAuthenticated) {
                if (!conn.permissions || !conn.permissions.whiteboard) return;
                if (data.theme && typeof setWbTheme === 'function') {
                    setWbTheme(data.theme, false);
                }
                const safeSyncImg = data.image ? sanitizeWhiteboardImageUrl(data.image) : null;
                if (data.image && !safeSyncImg) return;
                if (safeSyncImg) data.image = safeSyncImg;
                if (wbCtx && safeSyncImg) {
                    if (typeof initWbCanvasResolution === 'function') initWbCanvasResolution();
                    const img = new Image();
                    img.onload = () => {
                        wbCtx.clearRect(0, 0, wbCanvas.width, wbCanvas.height);
                        wbCtx.drawImage(img, 0, 0, wbCanvas.width, wbCanvas.height);
                    };
                    img.src = safeSyncImg;
                }
                connections.forEach(c => {
                    if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                        safeSend(c, data);
                    }
                });
            } else if (data.type === 'REQUEST_WHITEBOARD' && conn.isAuthenticated) {
                if (conn.permissions && conn.permissions.whiteboard) {
                    if (wbCanvas && wbCanvas.width > 0 && wbCanvas.height > 0) {
                        safeSend(conn, { 
                            type: 'WHITEBOARD_SYNC', 
                            image: wbCanvas.toDataURL(),
                            theme: typeof currentWbTheme !== 'undefined' ? currentWbTheme : 'cyber'
                        });
                    }
                } else {
                    safeSend(conn, { type: 'WHITEBOARD_DENIED', message: 'Whiteboard permission required.' });
                }
            } else if (data.type === 'INTERCOM_JOIN' && conn.isAuthenticated) {
                intercomUsers.add(conn.peer);
                const others = Array.from(intercomUsers).filter(id => id !== conn.peer);
                safeSend(conn, { type: 'INTERCOM_LIST', users: others });
            } else if (data.type === 'INTERCOM_LEAVE' && conn.isAuthenticated) {
                intercomUsers.delete(conn.peer);
            } else if (data.type === 'PROFILE_UPDATE' && conn.isAuthenticated) {
                const safeColor = typeof sanitizeCssColor === 'function' ? sanitizeCssColor(data.color) : data.color;
                conn.profile = { name: String(data.name || 'Guest').slice(0, 80), color: safeColor, avatar: sanitizeAvatarUrl(data.avatar) };
                broadcastPeers();
                if (!conn._hasAnnouncedJoin) {
                    conn._hasAnnouncedJoin = true;
                    const safeJoinName = conn.profile.name;
                    appendChatMessage('System', `${safeJoinName} joined the network`, 'system', 'var(--text-muted)');
                    connections.forEach(c => {
                        if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && (!c.permissions || c.permissions.chat !== false)) {
                            safeSend(c, { type: 'CHAT_MSG', sender: 'System', text: `${safeJoinName} joined the network`, color: 'var(--text-muted)' });
                        }
                    });
                }
            } else if (data.type === 'REQUEST_NATIVE_VAULT_ACCESS' && conn.isAuthenticated) {
                if (!nativeVaultHandle) {
                    safeSend(conn, { type: 'NATIVE_VAULT_ACCESS_DENIED' });
                    return;
                }
                requestingGuestName.textContent = conn.profile ? conn.profile.name : 'Unknown Guest';
                hostApprovalModal.classList.remove('hidden');
                if (window._nativeVaultApproveHandler) btnApproveVault.removeEventListener('click', window._nativeVaultApproveHandler);
                if (window._nativeVaultDenyHandler) btnDenyVault.removeEventListener('click', window._nativeVaultDenyHandler);
                
                const handleApprove = () => {
                    hostApprovalModal.classList.add('hidden');
                    const randArr = new Uint32Array(1);
                    crypto.getRandomValues(randArr);
                    const otpCode = String(100000 + (randArr[0] % 900000));
                    nativeVaultOTP = { code: otpCode, peerId: conn.peer };
                    conn.nativeOtpAttempts = 0;
                    hostOtpCode.textContent = otpCode;
                    otpGuestName.textContent = conn.profile ? conn.profile.name : 'Guest';
                    
                    const permEl = document.querySelector('input[name="vault-permission"]:checked');
                    const permission = permEl ? permEl.value : 'read';
                    guestNativePermissions[conn.peer] = permission;
                    if (conn.permissions) conn.permissions.nativeVaultWrite = permission === 'write';
                    
                    hostOtpDisplayModal.classList.remove('hidden');
                    
                    btnApproveVault.removeEventListener('click', handleApprove);
                    btnDenyVault.removeEventListener('click', handleDeny);
                };
                
                const handleDeny = () => {
                    hostApprovalModal.classList.add('hidden');
                    safeSend(conn, { type: 'NATIVE_VAULT_ACCESS_DENIED' });
                    btnApproveVault.removeEventListener('click', handleApprove);
                    btnDenyVault.removeEventListener('click', handleDeny);
                };
                
                window._nativeVaultApproveHandler = handleApprove;
                window._nativeVaultDenyHandler = handleDeny;
                btnApproveVault.addEventListener('click', handleApprove);
                btnDenyVault.addEventListener('click', handleDeny);
                
            } else if (data.type === 'SUBMIT_NATIVE_VAULT_OTP' && conn.isAuthenticated) {
                conn.nativeOtpAttempts = (conn.nativeOtpAttempts || 0) + 1;
                if (conn.nativeOtpAttempts > 5) {
                    safeSend(conn, { type: 'NATIVE_VAULT_AUTH_FAIL' });
                    return;
                }
                const validOtp = nativeVaultOTP && typeof nativeVaultOTP === 'object'
                    && nativeVaultOTP.peerId === conn.peer
                    && String(data.pin || '') === nativeVaultOTP.code;
                if (data.folderId === 'native_root' && validOtp) {
                    conn.nativeOtpAttempts = 0;
                    conn.unlockedFolders.add('native_root');
                    safeSend(conn, { type: 'NATIVE_VAULT_AUTH_SUCCESS', folderId: 'native_root', permission: guestNativePermissions[conn.peer] });
                    safeSend(conn, { type: 'TREE', tree: vfs.getTree(conn.unlockedFolders) });
                    nativeVaultOTP = null; 
                } else {
                    safeSend(conn, { type: 'NATIVE_VAULT_AUTH_FAIL' });
                }
            } else if (data.type === 'FOLDER_AUTH_ATTEMPT' && conn.isAuthenticated) {
                conn.folderAuthAttempts = conn.folderAuthAttempts || {};
                const attempts = (conn.folderAuthAttempts[data.folderId] || 0) + 1;
                conn.folderAuthAttempts[data.folderId] = attempts;
                if (attempts > 5) {
                    conn.send({ type: 'FOLDER_AUTH_FAIL', folderId: data.folderId, locked: true });
                    return;
                }
                const node = vfs.findNode(data.folderId);
                if (node && node.type === 'folder' && !node.isNuclear && !isNodeConcealed(node)) {
                    const expectedPass = node.password || unlockedVaults[node.id];
                    const givenPass = (data.password !== undefined && data.password !== null) ? String(data.password) : '';
                    const validPass = (expectedPass !== undefined && expectedPass !== null) ? String(expectedPass) : '';
                    const isMatch = validPass.length > 0 && (validPass === givenPass || validPass === givenPass.trim() || validPass.trim() === givenPass.trim());
                    if (node.isHoneyPot) {
                        conn.honeyPotStrikes = (conn.honeyPotStrikes || 0) + 1;
                        if (isMatch || conn.honeyPotStrikes >= 3) {
                            showToast(`🚨 HoneyPot Trap Triggered by ${conn.profile ? conn.profile.name : conn.peer}!`);
                            conn.send({ type: 'HONEYPOT_LOCKDOWN' });
                            setTimeout(() => conn.close(), 500);
                        } else {
                            conn.send({ type: 'FOLDER_AUTH_FAIL', folderId: data.folderId });
                        }
                    } else if (isMatch) {
                        conn.folderAuthAttempts[data.folderId] = 0;
                        conn.unlockedFolders = conn.unlockedFolders || new Set();
                        conn.unlockedFolders.add(node.id);
                        conn.send({ type: 'FOLDER_AUTH_SUCCESS', folderId: node.id });
                        conn.send({ type: 'TREE', tree: vfs.getTree(conn.unlockedFolders) });
                    } else {
                        conn.send({ type: 'FOLDER_AUTH_FAIL', folderId: data.folderId });
                    }
                } else if (node && isNodeConcealed(node)) {
                    // Generic refusal: a Dead Drop is indistinguishable from a locked folder.
                    conn.send({ type: 'FOLDER_AUTH_FAIL', folderId: data.folderId });
                }
            } else if (data.type === 'REQUEST_FILE' && conn.isAuthenticated) {
                const node = vfs.findNode(data.id);
                if (node && node.type === 'file' && isNodeAuthorizedForConnection(node, conn)) {
                    if (node.isNative) {
                        getDecryptedFileObj(node).then(blob => {
                            sendFileInChunks(conn, node.id, blob, node.name, node.mime, 'FILE_CHUNK', { isEncrypted: false });
                        }).catch(e => console.error('Native read error:', e));
                    } else {
                        logRoomActivity(`Peer "${conn.peer.slice(-8)}" downloading ${node.name}`, 'info');
                        sendFileInChunks(conn, node.id, node.fileObj, node.name, node.mime, 'FILE_CHUNK', { isEncrypted: node.isEncrypted, salt: node.salt, iv: node.iv });
                    }
                } else {
                    conn.send({ type: 'ALERT', message: 'Access denied: protected file or unauthorized folder.' });
                }
            } else if (data.type === 'REQUEST_ZIP_ALL' && conn.isAuthenticated) {
                generateZipBlob(conn).then(blob => {
                    sendFileInChunks(conn, 'zip-all', blob, 'local-cast-backup.zip', 'application/zip', 'ZIP_CHUNK');
                });
            } else if (data.type === 'DIRECT_SEND_CANCELED' && conn.isAuthenticated) {
                receiveDirectCancel(conn, data.id);
            } else if (data.type === 'CLIENT_UPLOAD_CHUNK_START' && conn.isAuthenticated) {
                if (peerRequiresE2EE(conn.peer) && data.e2ee !== true) {
                    conn.send({ type: 'ALERT', message: 'Encrypted upload required.' });
                    return;
                }
                let uploadTargetNode = vfs.currentDir;
                if (data.targetFolderId) {
                    const found = vfs.findNode(data.targetFolderId);
                    if (found && found.type === 'folder') uploadTargetNode = found;
                }
                const uploadTargetIsNative = isNativeVaultTarget(uploadTargetNode);
                const canUploadHere = uploadTargetIsNative
                    ? guestNativePermissions[conn.peer] === 'write'
                    : !!(conn.permissions && conn.permissions.upload);
                if (canUploadHere) {
                    const targetNode = uploadTargetNode;
                    if (!isNodeAuthorizedForConnection(targetNode, conn)) {
                        conn.send({ type: 'ALERT', message: 'Upload rejected: Target folder is locked or unauthorized.' });
                        return;
                    }
                    const safeName = sanitizeFilename(data.name);
                    const safeThumb = sanitizeThumbnailUrl(data.thumbnail);
                    const hasExplicitSize = (typeof data.size === 'number' && Number.isFinite(data.size) && data.size >= 0);
                    const totalChunks = Math.max(1, Number(data.totalChunks) || 1);
                    incomingTransfers[data.id] = {
                        peerId: conn.peer,
                        connection: conn,
                        chunks: new Array(totalChunks),
                        receivedSet: new Set(),
                        received: 0,
                        total: totalChunks,
                        e2ee: data.e2ee === true,
                        name: safeName,
                        mime: data.mime,
                        size: hasExplicitSize ? data.size : (totalChunks * CHUNK_SIZE),
                        hasExplicitSize,
                        expectedSha256: data.sha256 ? String(data.sha256).toLowerCase() : null,
                        path: data.path,
                        targetFolderId: data.targetFolderId,
                        thumbnail: safeThumb,
                        finalizing: false
                    };
                    createTransferItem(data.id, safeName, 'download', { totalChunks, totalSize: incomingTransfers[data.id].size, initialState: 'receiving' });
                }
            } else if (data.type === 'CLIENT_UPLOAD_CHUNK' && conn.isAuthenticated) {
                const transfer = incomingTransfers[data.id];
                const hasUploadPermission = !!(conn.permissions && conn.permissions.upload);
                const hasNativeWritePermission = !!(transfer && guestNativePermissions[conn.peer] === 'write');
                if (!hasUploadPermission && !hasNativeWritePermission) return;
                if (transfer && transfer.e2ee && !data.e2ee) {
                    console.warn('Rejected unencrypted upload chunk for E2EE transfer:', data.id);
                    return;
                }
                const chunkSize = data.chunk ? (data.chunk.byteLength || data.chunk.size || 0) : 0;
                if (transfer && !transfer.finalizing && transfer.peerId === conn.peer && data.chunk && Number.isInteger(data.index) && data.index >= 0 && data.index < transfer.total) {
                    if (transfer.hasExplicitSize && typeof isValidChunkSize === 'function' && !isValidChunkSize(data.chunk, transfer.size, data.index, CHUNK_SIZE)) {
                        console.warn(`Rejected invalid upload chunk ${data.index} for ${data.id}`);
                        failTransfer(data.id, 'CHUNK_SIZE_MISMATCH');
                        delete incomingTransfers[data.id];
                        conn.send({ type: 'ALERT', message: `Upload rejected: corrupted chunk ${data.index} for "${transfer.name}".` });
                        return;
                    }
                    if (!transfer.receivedSet.has(data.index)) {
                        transfer.receivedSet.add(data.index);
                        transfer.received++;
                    }
                    transfer.chunks[data.index] = data.chunk;
                    updateTransferProgress(data.id, chunkSize, transfer.size, data.index);
                    const now = Date.now();
                    if (window.triggerCyberspaceBeam && (!transfer.lastBeamTime || now - transfer.lastBeamTime > 250)) {
                        transfer.lastBeamTime = now;
                        window.triggerCyberspaceBeam(conn.peer, 'host', '#00f0ff');
                    }
                    if (transfer.received === transfer.total) {
                        transfer.finalizing = true;
                        const fileBlob = new Blob(transfer.chunks, { type: transfer.mime });
                        transfer.chunks = [];
                        if (transfer.hasExplicitSize && fileBlob.size !== transfer.size) {
                            failTransfer(data.id, `SIZE_MISMATCH (${fileBlob.size}/${transfer.size}B)`);
                            delete incomingTransfers[data.id];
                            conn.send({ type: 'ALERT', message: `Upload rejected: size mismatch for "${transfer.name}".` });
                            return;
                        }
                        const fileObj = new File([fileBlob], transfer.name, { type: transfer.mime });
                        const newId = 'file_' + Math.random().toString(36).substr(2);
                        
                        let current = vfs.currentDir;
                        if (transfer.targetFolderId) {
                            const found = vfs.findNode(transfer.targetFolderId);
                            if (found && found.type === 'folder') current = found;
                        }
                        if (!isNodeAuthorizedForConnection(current, conn)) {
                            failTransfer(data.id, 'UNAUTHORIZED');
                            delete incomingTransfers[data.id];
                            conn.send({ type: 'ALERT', message: 'Upload rejected: Target folder is locked or unauthorized.' });
                            return;
                        }
                        
                        if (transfer.path && typeof transfer.path === 'string') {
                            const parts = transfer.path.split('/').map(p => p.trim()).filter(p => p && p !== '.' && p !== '..');
                            for(let i=0; i<parts.length-1; i++) {
                                let folderName = sanitizeFilename(parts[i]);
                                if (!folderName) continue;
                                let existing = current.children.find(c => c.type === 'folder' && c.name === folderName);
                                if (!existing) {
                                    existing = { id: 'folder_' + Math.random().toString(36).substr(2), name: folderName, type: 'folder', children: [], parent: current, createdAt: Date.now() };
                                    current.children.push(existing);
                                }
                                current = existing;
                                if (!isNodeAuthorizedForConnection(current, conn)) {
                                    failTransfer(data.id, 'UNAUTHORIZED');
                                    delete incomingTransfers[data.id];
                                    conn.send({ type: 'ALERT', message: 'Upload rejected: Subfolder is locked or unauthorized.' });
                                    return;
                                }
                            }
                        }
                        
                        delete incomingTransfers[data.id];
                        (async () => {
                            if (window.LocalCastTransfers) {
                                window.LocalCastTransfers.updateTransferState(data.id, 'verifying', 'Checking size & SHA-256');
                            }
                            let verifiedHash = null;
                            if (typeof computeSha256Hex === 'function') {
                                try {
                                    verifiedHash = await computeSha256Hex(fileBlob);
                                    if (transfer.expectedSha256 && verifiedHash !== transfer.expectedSha256) {
                                        failTransfer(data.id, 'CHECKSUM_MISMATCH');
                                        conn.send({ type: 'ALERT', message: `Upload rejected: SHA-256 verification failed for "${transfer.name}".` });
                                        return;
                                    }
                                } catch (e) {
                                    failTransfer(data.id, 'CHECKSUM_UNAVAILABLE');
                                    conn.send({ type: 'ALERT', message: 'Upload rejected: unable to calculate SHA-256.' });
                                    return;
                                }
                            }
                            const matchedUpload = !!transfer.expectedSha256 && verifiedHash === transfer.expectedSha256;
                            const uploadHash = verifiedHash;

                            let finalFileObj = fileObj;
                            let isEncrypted = false;
                            let salt = null;
                            let iv = null;
                            let nativeHandle = null;
                            let isNative = false;

                            let c = current;
                            let vaultNode = null;
                            let nativeNode = null;
                            while(c) {
                                if (c.isNative) { nativeNode = c; break; }
                                if (c.isVault) { vaultNode = c; break; }
                                c = c.parent;
                            }

                            if (nativeNode) {
                                if (guestNativePermissions[conn.peer] !== 'write') {
                                    failTransfer(data.id, 'READ ONLY');
                                    conn.send({ type: 'ALERT', message: 'Upload rejected: Read-only access to Native Vault.' });
                                    return;
                                }
                                try {
                                    const buffer = await fileBlob.arrayBuffer();
                                    const encryptedBuffer = await encryptNativeFile(buffer, nativeVaultPassword);
                                    let dirHandle = current.nativeHandle;
                                    if (!dirHandle && current.isNativeRoot) dirHandle = nativeVaultHandle;
                                    if (!dirHandle) {
                                        failTransfer(data.id, 'NATIVE ERROR');
                                        conn.send({ type: 'ALERT', message: 'Upload rejected: Native folder handle unavailable.' });
                                        return;
                                    }
                                    const fileHandle = await dirHandle.getFileHandle(transfer.name + '.loc', { create: true });
                                    const writable = await fileHandle.createWritable();
                                    await writable.write(encryptedBuffer);
                                    await writable.close();
                                    nativeHandle = fileHandle;
                                    finalFileObj = null;
                                    isEncrypted = true;
                                    isNative = true;
                                } catch (e) {
                                    console.error("Native save failed", e);
                                    failTransfer(data.id, 'NATIVE SAVE ERROR');
                                    conn.send({ type: 'ALERT', message: 'Upload failed: Native Vault encryption/save error.' });
                                    return;
                                }
                            } else if (vaultNode) {
                                try {
                                    const buffer = await fileBlob.arrayBuffer();
                                    const pass = unlockedVaults[vaultNode.id] || vaultNode.password;
                                    if (!pass) {
                                        failTransfer(data.id, 'VAULT LOCKED');
                                        conn.send({ type: 'ALERT', message: 'Upload rejected: Target Vault is locked.' });
                                        return;
                                    }
                                    const encData = await encryptFile(buffer, pass);
                                    finalFileObj = new Blob([encData.encrypted], { type: 'application/octet-stream' });
                                    isEncrypted = true;
                                    salt = encData.salt;
                                    iv = encData.iv;
                                    if (typeof computeSha256Hex === 'function') {
                                        try { verifiedHash = await computeSha256Hex(finalFileObj); } catch (e) { verifiedHash = null; }
                                    } else {
                                        verifiedHash = null;
                                    }
                                } catch(e) {
                                    console.error("Guest Vault upload failed:", e);
                                    failTransfer(data.id, 'VAULT ENCRYPT ERROR');
                                    conn.send({ type: 'ALERT', message: 'Upload failed: Vault encryption error.' });
                                    return;
                                }
                            }

                            const storedSize = finalFileObj ? finalFileObj.size : fileBlob.size;
                            current.children.push({ id: newId, name: transfer.name, type: 'file', size: storedSize, mime: transfer.mime, fileObj: finalFileObj, sha256: verifiedHash, parent: current, thumbnail: transfer.thumbnail, createdAt: Date.now(), isEncrypted, salt, iv, nativeHandle, isNative });
                            finishTransfer(data.id, { verified: matchedUpload, sha256: uploadHash, encrypted: isEncrypted, size: storedSize });
                            saveVFSToDB();
                            renderHostExplorer();
                            broadcastTree();
                            conn.send({ type: 'UPLOAD_COMPLETE' });
                            notifyFileAdded(transfer.name, current);
                        })();
                    }
                }
            } else if (data.type === 'BURN_CONSUMED' && conn.isAuthenticated) {
                const node = vfs.findNode(data.fileId);
                if (node && isNodeAuthorizedForConnection(node, conn) && claimBurnDelivery(conn, data.fileId)) {
                    consumeBurnNodeOnHost(data.fileId);
                }
            } else if (data.type === 'CLIENT_MOVE_NODE' && conn.isAuthenticated) {
                if (conn.permissions && (conn.permissions.delete || conn.permissions.edit)) {
                    const node = vfs.findNode(data.id);
                    const target = vfs.findNode(data.targetFolderId);
                    const findSecurityBoundary = (n) => {
                        let cur = n;
                        while (cur && cur.id !== 'root') {
                            if (cur.isNativeRoot || cur.isNative || cur.isVault || cur.isNuclear || cur.isLocked || cur.password) return cur.id;
                            cur = cur.parent;
                        }
                        return 'root';
                    };
                    const isNativeNode = (n) => {
                        let cur = n;
                        while (cur) { if (cur.isNative || cur.isNativeRoot) return true; cur = cur.parent; }
                        return false;
                    };
                    if (node && target && isNodeAuthorizedForConnection(node, conn) && isNodeAuthorizedForConnection(target, conn)) {
                        if (isNativeNode(node) || isNativeNode(target)) {
                            safeSend(conn, { type: 'ALERT', message: 'Move failed: Native Vault items cannot be moved via P2P.' });
                        } else if (findSecurityBoundary(node.parent || node) !== findSecurityBoundary(target)) {
                            safeSend(conn, { type: 'ALERT', message: 'Move failed: Cannot move items across Vault or locked folder boundaries.' });
                        } else if (await moveNode(data.id, data.targetFolderId)) {
                            saveVFSToDB();
                            renderHostExplorer();
                            broadcastTree();
                        } else {
                            safeSend(conn, { type: 'ALERT', message: 'Move failed: Invalid node or target.' });
                        }
                    } else {
                        safeSend(conn, { type: 'ALERT', message: 'Move failed: Target or source is locked or unauthorized.' });
                    }
                } else {
                    safeSend(conn, { type: 'ALERT', message: 'Move failed: No move/edit permission on Host.' });
                }
            } else if (data.type === 'CLIENT_RENAME_NODE' && conn.isAuthenticated) {
                if (conn.permissions && (conn.permissions.delete || conn.permissions.edit)) {
                    const node = vfs.findNode(data.id);
                    const isNative = !!(node && (node.isNative || node.isNativeRoot || (node.parent && node.parent.isNative)));
                    if (isNative && guestNativePermissions[conn.peer] !== 'write') {
                        safeSend(conn, { type: 'ALERT', message: 'Rename failed: Read-only access to Native Vault.' });
                    } else if (node && !node.isLocked && !node.isNativeRoot && isNodeAuthorizedForConnection(node, conn)) {
                        node.name = sanitizeFilename(data.newName);
                        saveVFSToDB();
                        renderHostExplorer();
                        broadcastTree();
                    } else {
                        safeSend(conn, { type: 'ALERT', message: 'Rename failed: Node not found or locked.' });
                    }
                } else {
                    safeSend(conn, { type: 'ALERT', message: 'Rename failed: No edit permission on Host.' });
                }
            } else if (data.type === 'CLIENT_CREATE_FOLDER' && conn.isAuthenticated) {
                if (conn.permissions && conn.permissions.upload) {
                    let target = vfs.root;
                    if (data.targetFolderId) {
                        const found = vfs.findNode(data.targetFolderId);
                        if (found && found.type === 'folder') target = found;
                    }
                    let inNative = false;
                    for (let cur = target; cur; cur = cur.parent) { if (cur.isNative || cur.isNativeRoot) { inNative = true; break; } }
                    if (inNative) {
                        safeSend(conn, { type: 'ALERT', message: 'Folder creation inside Native Vault is not supported remotely.' });
                    } else if (data.name && typeof data.name === 'string' && isNodeAuthorizedForConnection(target, conn)) {
                        const parts = data.name.split('/').map(p => sanitizeFilename(p.trim())).filter(p => p && p !== '.' && p !== '..');
                        let changed = false;
                        for (const folderName of parts) {
                            if (!isNodeAuthorizedForConnection(target, conn)) break;
                            let existing = target.children.find(c => c.type === 'folder' && c.name === folderName && !c.isHidden);
                            if (!existing) {
                                existing = vfs.addNode(target, { name: folderName, type: 'folder', children: [] });
                                changed = true;
                            }
                            target = existing;
                        }
                        if (changed) {
                            saveVFSToDB();
                            renderHostExplorer();
                            broadcastTree();
                        }
                    }
                }
            } else if ((data.type === 'CLIENT_TOGGLE_BURN' || data.type === 'CLIENT_SET_BURN_POLICY') && conn.isAuthenticated) {
                if (conn.permissions && (conn.permissions.upload || conn.permissions.edit)) {
                    const node = vfs.findNode(data.id);
                    if (node && node.id !== 'root' && !node.isLocked && isNodeAuthorizedForConnection(node, conn)) {
                        if (data.type === 'CLIENT_SET_BURN_POLICY') {
                            applyNodeBurnPolicy(node, {
                                isBurn: !!data.isBurn,
                                maxDownloads: Number(data.maxDownloads) || 0,
                                timerMinutes: Number(data.timerMinutes) || 0
                            });
                        } else {
                            if (node.isBurn) {
                                applyNodeBurnPolicy(node, { isBurn: false });
                            } else {
                                applyNodeBurnPolicy(node, { isBurn: true, maxDownloads: 1, timerMinutes: 0 });
                            }
                        }
                        saveVFSToDB();
                        renderHostExplorer();
                        broadcastTree();
                    }
                } else {
                    safeSend(conn, { type: 'ALERT', message: 'Action failed: No upload or edit permission.' });
                }
            } else if (data.type === 'NUCLEAR_VOTE' && conn.isAuthenticated) {
                handleNuclearVote(data.folderId, conn.peer, data.pin);
            } else if (data.type === 'CLIENT_DELETE_NODE' && conn.isAuthenticated) {
                if (conn.permissions && conn.permissions.delete) {
                    const node = vfs.findNode(data.id);
                    const isNative = !!(node && (node.isNative || node.isNativeRoot || (node.parent && node.parent.isNative)));
                    if (isNative && guestNativePermissions[conn.peer] !== 'write') {
                        safeSend(conn, { type: 'ALERT', message: 'Delete failed: Read-only access to Native Vault.' });
                    } else if (node && node.parent && !node.isNativeRoot && isNodeAuthorizedForConnection(node, conn)) {
                        deleteHostNodesByIds([data.id]);
                        saveVFSToDB();
                        renderHostExplorer();
                        broadcastTree();
                    }
                }
            } else if (data.type === 'TEXT_EDIT_SYNC' && conn.isAuthenticated) {
                if (conn.permissions && conn.permissions.edit && typeof data.text === 'string') {
                    const node = vfs.findNode(data.fileId);
                    if (node && node.type === 'file' && !node.isLocked && !node.isNative && isNodeAuthorizedForConnection(node, conn)) {
                        const plainBlob = new Blob([data.text], { type: 'text/plain' });
                        if (!node.isEncrypted) {
                            node.size = plainBlob.size;
                            node.fileObj = new File([plainBlob], node.name, { type: 'text/plain' });
                            node.sha256 = null;
                        }
                        if (node._textSyncTimer) clearTimeout(node._textSyncTimer);
                        const latestText = data.text;
                        node._textSyncTimer = setTimeout(async () => {
                            node._textSyncTimer = null;
                            let fileBlob = new Blob([latestText], { type: 'text/plain' });
                            if (node.isEncrypted) {
                                let vaultDir = node.parent;
                                while (vaultDir && !vaultDir.isVault && vaultDir.parent) vaultDir = vaultDir.parent;
                                const pass = (vaultDir && vaultDir.isVault) ? (unlockedVaults[vaultDir.id] || vaultDir.password) : null;
                                if (!pass) {
                                    console.warn('Skipping encrypted TEXT_EDIT_SYNC save: vault key unavailable');
                                    return;
                                }
                                try {
                                    const buffer = await fileBlob.arrayBuffer();
                                    const encData = await encryptFile(buffer, pass, node.salt);
                                    fileBlob = new Blob([encData.encrypted], { type: 'text/plain' });
                                    node.iv = encData.iv;
                                    node.salt = encData.salt;
                                } catch (encErr) {
                                    console.warn('Encrypted TEXT_EDIT_SYNC encryption failed:', encErr);
                                    return;
                                }
                            }
                            node.fileObj = new File([fileBlob], node.name, { type: 'text/plain' });
                            node.size = fileBlob.size;
                            node.sha256 = null;
                            if (typeof purgeSwarmCacheForFileIds === 'function') purgeSwarmCacheForFileIds([node.id]);
                            await saveVFSToDB();
                            broadcastTree();
                            renderHostExplorer();
                        }, 300);
                        
                        if (currentEditorFileId === data.fileId && !editorModal.classList.contains('hidden')) {
                            const selStart = editorTextarea.selectionStart;
                            editorTextarea.value = data.text;
                            editorTextarea.setSelectionRange(selStart, selStart);
                            editorTextarea.style.borderColor = 'var(--neon-green)';
                            setTimeout(() => editorTextarea.style.borderColor = 'var(--border-color)', 500);
                        }
                        
                        connections.forEach(c => {
                            if (c.peer !== conn.peer && c !== conn && c.open && c.isAuthenticated && isNodeAuthorizedForConnection(node, c)) {
                                safeSend(c, { type: 'TEXT_EDIT_SYNC', fileId: data.fileId, text: data.text });
                            }
                        });
                    }
                }
            } else if (data.type === 'JUKEBOX_REQUEST_SYNC' && conn.isAuthenticated) {
                if (typeof currentJukeboxFileId !== 'undefined' && currentJukeboxFileId) {
                    const jukeNode = vfs.findNode(currentJukeboxFileId);
                    if (jukeNode && isNodeAuthorizedForConnection(jukeNode, conn)) {
                        const curTime = (typeof jukeboxPlayer !== 'undefined' && jukeboxPlayer) ? jukeboxPlayer.currentTime : 0;
                        safeSend(conn, { type: 'JUKEBOX_SYNC', fileId: currentJukeboxFileId, time: curTime });
                    }
                }
            }
        });
        
        const handlePeerDisconnect = () => {
            if (conn._disconnectHandled) return;
            conn._disconnectHandled = true;
            logRoomActivity(`Peer disconnected (${conn.peer.slice(-8)})`, 'warning');
            connections = connections.filter(c => c !== conn);
            const hasAnotherActiveConn = connections.some(c => c.peer === conn.peer && c.open);
            if (!hasAnotherActiveConn) {
                if (typeof intercomUsers !== 'undefined') intercomUsers.delete(conn.peer);
                if (typeof cleanupAudio === 'function') cleanupAudio(conn.peer);
                if (typeof peerEcdhSharedKeys !== 'undefined') peerEcdhSharedKeys.delete(conn.peer);
                if (typeof peerEcdhPublicKeys !== 'undefined') peerEcdhPublicKeys.delete(conn.peer);
                if (typeof e2eeCapablePeers !== 'undefined') e2eeCapablePeers.delete(conn.peer);
                if (typeof guestNativePermissions !== 'undefined') delete guestNativePermissions[conn.peer];
                if (nativeVaultOTP && typeof nativeVaultOTP === 'object' && nativeVaultOTP.peerId === conn.peer) {
                    nativeVaultOTP = null;
                }
                if (typeof activeNuclearVotes !== 'undefined' && activeNuclearVotes) {
                    Object.keys(activeNuclearVotes).forEach(fid => {
                        if (activeNuclearVotes[fid] && activeNuclearVotes[fid].delete(conn.peer)) {
                            const fNode = vfs.findNode(fid);
                            if (fNode) broadcastNuclearUpdate(fid, activeNuclearVotes[fid].size, fNode.nuclearVotesRequired);
                        }
                        const voteKey = fid + '_' + conn.peer;
                        if (typeof nuclearVoteTimers !== 'undefined' && nuclearVoteTimers[voteKey]) {
                            clearTimeout(nuclearVoteTimers[voteKey]);
                            delete nuclearVoteTimers[voteKey];
                        }
                    });
                }
            }
            refreshE2eeBadge();
            if (typeof swarmBitfields !== 'undefined') {
                for (const key of Array.from(swarmBitfields.keys())) {
                    if (key.startsWith(`${conn.peer}:`)) swarmBitfields.delete(key);
                }
            }
            if (typeof activeScreenCalls !== 'undefined' && activeScreenCalls[conn.peer]) {
                try { activeScreenCalls[conn.peer].close(); } catch(e) {}
                delete activeScreenCalls[conn.peer];
            }
            Object.keys(incomingTransfers).forEach(tid => {
                if (incomingTransfers[tid] && incomingTransfers[tid].peerId === conn.peer) {
                    if (typeof failTransfer === 'function') failTransfer(tid, 'DISCONNECTED');
                    delete incomingTransfers[tid];
                }
            });
            broadcastPeers();
            broadcastNetworkMap();
            if (typeof onPeerDisconnectedFromPad === 'function') onPeerDisconnectedFromPad(conn.peer);
        };

        conn.on('close', handlePeerDisconnect);
        conn.on('error', (err) => {
            console.warn("Host connection error with peer:", conn.peer, err);
            handlePeerDisconnect();
        });
    });
    };

    setupHostPeer();
}


function resetNuclearVaultState(folderId) {
    if (typeof nuclearUnlocked !== 'undefined') nuclearUnlocked.delete(folderId);
    if (typeof activeNuclearVotes !== 'undefined' && activeNuclearVotes[folderId]) {
        delete activeNuclearVotes[folderId];
    }
    if (typeof nuclearVoteTimers !== 'undefined') {
        Object.keys(nuclearVoteTimers).forEach(key => {
            if (key.startsWith(folderId + '_')) {
                clearTimeout(nuclearVoteTimers[key]);
                delete nuclearVoteTimers[key];
            }
        });
    }
    if (Array.isArray(connections)) {
        connections.forEach(c => {
            if (c.folderAuthAttempts) delete c.folderAuthAttempts[folderId];
            if (c.unlockedFolders) c.unlockedFolders.delete(folderId);
        });
    }
}

function broadcastNuclearUpdate(folderId, current, required) {
    const msg = { type: 'NUCLEAR_VOTE_UPDATE', folderId, current, required };
    if (typeof updateNuclearModalUI === 'function') updateNuclearModalUI(folderId, current, required);
    connections.forEach(c => {
        if (c.open && c.isAuthenticated) c.send(msg);
    });
}

function handleNuclearVote(folderId, peerId, pin) {
    const node = vfs.findNode(folderId);
    if (!node || !node.isNuclear || isNodeConcealed(node)) return false;
    if (peerId !== 'host') {
        const c = connections.find(conn => conn.peer === peerId);
        if (c) {
            c.folderAuthAttempts = c.folderAuthAttempts || {};
            if ((c.folderAuthAttempts[folderId] || 0) >= 5) {
                if (c.open) c.send({ type: 'ALERT', message: '❌ Maximum Nuclear PIN attempts exceeded.' });
                return false;
            }
        }
    }
    if (node.password !== pin) {
        if (peerId === 'host') {
            showToast("❌ Incorrect Nuclear Launch Code", "error");
        } else {
            const c = connections.find(conn => conn.peer === peerId);
            if (c) {
                c.folderAuthAttempts = c.folderAuthAttempts || {};
                c.folderAuthAttempts[folderId] = (c.folderAuthAttempts[folderId] || 0) + 1;
                if (c.open) c.send({ type: 'ALERT', message: '❌ Incorrect Nuclear Launch Code. Authorization rejected.' });
            }
        }
        return false;
    }
    
    if (!activeNuclearVotes[folderId]) activeNuclearVotes[folderId] = new Set();
    activeNuclearVotes[folderId].add(peerId);
    
    const currentVotes = activeNuclearVotes[folderId].size;
    const requiredVotes = node.nuclearVotesRequired;
    
    broadcastNuclearUpdate(folderId, currentVotes, requiredVotes);
    
    // Set 60-second timer to remove vote
    const voteKey = folderId + '_' + peerId;
    if (nuclearVoteTimers[voteKey]) clearTimeout(nuclearVoteTimers[voteKey]);
    nuclearVoteTimers[voteKey] = setTimeout(() => {
        if (activeNuclearVotes[folderId]) {
            activeNuclearVotes[folderId].delete(peerId);
            broadcastNuclearUpdate(folderId, activeNuclearVotes[folderId].size, requiredVotes);
        }
    }, 60000);
    
    // Check if unlocked
    if (currentVotes >= requiredVotes) {
        // Unlock it globally for this session. The marker lives in its own Set so a
        // Secure Vault's password in unlockedVaults is never shadowed.
        node.isLocked = false;
        resetNuclearVaultState(folderId);
        nuclearUnlocked.add(folderId);
        connections.forEach(c => {
            if (c.open && c.isAuthenticated) {
                c.unlockedFolders = c.unlockedFolders || new Set();
                c.unlockedFolders.add(folderId);
            }
        });
        
        // Notify success. Quorum grants access; it does not distribute the secret.
        const successMsg = { type: 'NUCLEAR_UNLOCK_SUCCESS', folderId };
        if (typeof handleNuclearUnlockSuccess === 'function') handleNuclearUnlockSuccess(folderId);
        connections.forEach(c => {
            if (c.open && c.isAuthenticated) c.send(successMsg);
        });
        
        broadcastTree();
        if (typeof renderHostExplorer === 'function') renderHostExplorer();
        return true;
    }
    return false;
}

function broadcastPeers() {
    if (!isHost) return;
    renderGuidedSendPeers();
    const peers = connections.filter(c => c.open && c.profile && c.isAuthenticated).map(c => ({ id: c.peer, alias: c.profile.name, color: c.profile.color, avatar: c.profile.avatar }));
    const hostInfo = {
        id: (peer ? peer.id : 'host'),
        alias: (typeof getMyAlias === 'function' ? getMyAlias() : 'HOST'),
        color: '#39ff14',
        avatar: sanitizeAvatarUrl(localStorage.getItem('localcast_avatar')) || 'hat-logo.png'
    };
    connections.forEach(c => {
        if (c.open && c.isAuthenticated) c.send({ type: 'PEER_LIST', peers, host: hostInfo });
    });
    // Update host's own list
    activePeers = {};
    peers.forEach(p => activePeers[p.id] = p);

    const countEl = document.getElementById('telemetry-peer-count');
    if (countEl) countEl.textContent = `${peers.length} ${peers.length === 1 ? 'PEER' : 'PEERS'}`;
    if (typeof renderWbGuestList === 'function') renderWbGuestList();
    if (typeof renderSpGuestList === 'function') renderSpGuestList();
    if (typeof renderCbGuestList === 'function') renderCbGuestList();
}

let broadcastTreeTimer = null;

function doBroadcastTree() {
    connections.forEach(conn => {
        if (conn.open && conn.isAuthenticated) {
            try {
                conn.send({ type: 'TREE', tree: vfs.getTree(conn.unlockedFolders || new Set()) });
            } catch (err) {
                console.warn("broadcastTree failed to send to peer:", conn.peer, err);
            }
        }
    });
}

function broadcastTree(immediate = false) {
    if (immediate) {
        if (broadcastTreeTimer) { clearTimeout(broadcastTreeTimer); broadcastTreeTimer = null; }
        doBroadcastTree();
        return;
    }
    if (broadcastTreeTimer) clearTimeout(broadcastTreeTimer);
    broadcastTreeTimer = setTimeout(() => {
        broadcastTreeTimer = null;
        doBroadcastTree();
    }, 150);
}

async function generateZipBlob(targetConn = null) {
    const zip = await createLocalCastArchive();
    const isBurnNode = (n) => (window.LocalCastVault && typeof window.LocalCastVault.isNodeBurnProtected === 'function')
        ? window.LocalCastVault.isNodeBurnProtected(n)
        : !!(n && (n.isBurn || n.burnMaxDownloads || n.burnExpiresAt));

    async function addNodeToZip(node, currentZipFolder) {
        for (const child of node.children) {
            if (targetConn && !isNodeAuthorizedForConnection(child, targetConn)) {
                continue; // Skip unauthorized files or locked folders for guest download
            }
            if (isBurnNode(child)) {
                continue; // Never bypass Burn-After-Download limits via bulk ZIP download (Host or Guest)
            }
            if (!targetConn && child.isHidden && !hostRevealDeadDrops) {
                continue;
            }
            if (child.type === 'folder') {
                const newFolder = currentZipFolder.folder(child.name);
                await addNodeToZip(child, newFolder);
            } else if (child.type === 'file') {
                const blob = await getDecryptedFileObj(child);
                if (blob) currentZipFolder.file(child.name, blob);
            }
        }
    }

    await addNodeToZip(vfs.root, zip);
    return await zip.generateAsync({ type: 'blob' });
}

function setupHostActions() {
    const btnCopyUrl = document.getElementById('btn-copy-url');
    if (btnCopyUrl) {
        // Attach this before the PeerJS open event so Copy works as soon as the
        // share modal is usable, instead of remaining a dead button while connecting.
        btnCopyUrl.addEventListener('click', () => copyHostShareUrl(btnCopyUrl));
    }

    if (btnShareServer) {
        btnShareServer.addEventListener('click', () => {
            if (shareModal) shareModal.classList.remove('hidden');
            if (peer && peer.id) {
                const connectUrl = getHostShareUrl(peer.id);
                renderHostQR(connectUrl);
                if (joinInfo) joinInfo.classList.remove('hidden');
                if (joinUrl) joinUrl.value = connectUrl;
                const shareRoomCodeDisplay = document.getElementById('share-room-code-display');
                if (shareRoomCodeDisplay) shareRoomCodeDisplay.textContent = formatRoomDisplayCode(peer.id);
            } else {
                if (!peer || !peer.open) {
                    updateStatus('CONNECTING...', 'offline');
                    setupHostPeer();
                }
            }
        });
    }

    if (btnCloseShare) {
        btnCloseShare.addEventListener('click', () => {
            if (shareModal) shareModal.classList.add('hidden');
        });
    }

    if (btnDoneShare) {
        btnDoneShare.addEventListener('click', () => {
            if (shareModal) shareModal.classList.add('hidden');
        });
    }

    if (shareModal) {
        shareModal.addEventListener('click', (e) => {
            if (e.target === shareModal) shareModal.classList.add('hidden');
        });
    }

    const btnNativeShare = document.getElementById('btn-native-share');
    if (btnNativeShare) {
        if (!navigator.share) {
            btnNativeShare.style.display = 'none';
        } else {
            btnNativeShare.addEventListener('click', async () => {
                if (peer && peer.id) {
                    const connectUrl = getHostShareUrl(peer.id);
                    try {
                        await navigator.share({
                            title: 'LocalCast P2P Room',
                            text: 'Connect to my private LocalCast peer-to-peer room:',
                            url: connectUrl
                        });
                    } catch (err) {
                        if (err && err.name !== 'AbortError') {
                            console.warn("Share failed:", err);
                        }
                    }
                }
            });
        }
    }

    btnNewFolder.addEventListener('click', () => {
        if (createFolderNameInput) createFolderNameInput.value = '';
        const stdRadio = document.querySelector('input[name="folder-security-type"][value="standard"]');
        if (stdRadio) stdRadio.checked = true;
        if (createFolderVaultSettings) createFolderVaultSettings.classList.add('hidden');
        if (createFolderNuclearSettings) createFolderNuclearSettings.classList.add('hidden');
        if (createFolderVaultPassInput) createFolderVaultPassInput.value = '';
        if (createFolderNuclearPinInput) createFolderNuclearPinInput.value = '';
        if (createFolderNuclearVotesInput) createFolderNuclearVotesInput.value = '1';
        createFolderModal.classList.remove('hidden');
        if (createFolderNameInput) setTimeout(() => createFolderNameInput.focus(), 60);
    });
    
    // Toggle security settings based on selected radio
    document.querySelectorAll('input[name="folder-security-type"]').forEach(radio => {
        radio.addEventListener('change', () => {
            const val = radio.value;
            if (createFolderVaultSettings) {
                createFolderVaultSettings.classList.toggle('hidden', val !== 'vault');
                if (val === 'vault' && createFolderVaultPassInput) setTimeout(() => createFolderVaultPassInput.focus(), 60);
            }
            if (createFolderNuclearSettings) {
                createFolderNuclearSettings.classList.toggle('hidden', val !== 'nuclear');
                if (val === 'nuclear' && createFolderNuclearPinInput) setTimeout(() => createFolderNuclearPinInput.focus(), 60);
            }
        });
    });

    btnCloseCreateFolder.addEventListener('click', () => createFolderModal.classList.add('hidden'));
    createFolderModal.addEventListener('click', (e) => {
        if (e.target === createFolderModal) createFolderModal.classList.add('hidden');
    });

    const submitCreateFolder = async () => {
        const name = createFolderNameInput ? createFolderNameInput.value.trim() : '';
        if (!name) {
            return await cyberAlert("Please enter a directory name.", "INVALID NAME");
        }
        
        const secType = document.querySelector('input[name="folder-security-type"]:checked')?.value || 'standard';
        
        if (secType === 'vault') {
            const pass = createFolderVaultPassInput ? createFolderVaultPassInput.value : '';
            if (!pass) {
                return await cyberAlert("Master password is required for Secure Vault!", "VAULT SECURITY", true);
            }
            
            const salt = crypto.getRandomValues(new Uint8Array(16));
            const folder = vfs.addFolder(name, true, salt);
            folder.isLocked = true;
            folder.password = pass;
            unlockedVaults[folder.id] = pass; // auto-unlock for host on creation
            
            saveVFSToDB();
            renderHostExplorer();
            broadcastTree();
            createFolderModal.classList.add('hidden');
            showToast(`🔐 Secure Vault "${name}" created!`, "success");
        } else if (secType === 'nuclear') {
            const votes = Math.max(1, parseInt(createFolderNuclearVotesInput?.value, 10) || 1);
            const pin = createFolderNuclearPinInput?.value?.trim();
            if (createFolderNuclearPinInput) createFolderNuclearPinInput.value = '';
            if (!pin) {
                return await cyberAlert("Launch Code (PIN) is required for Nuclear Vault!", "NUCLEAR SECURITY", true);
            }
            
            const folder = vfs.addFolder(name);
            folder.isNuclear = true;
            folder.isLocked = true;
            folder.nuclearVotesRequired = votes;
            folder.password = pin;
            delete unlockedVaults[folder.id];
            if (activeNuclearVotes[folder.id]) delete activeNuclearVotes[folder.id];
            
            saveVFSToDB();
            renderHostExplorer();
            broadcastTree();
            createFolderModal.classList.add('hidden');
            showToast(`☢️ Nuclear Vault "${name}" created (${votes} approval${votes > 1 ? 's' : ''} required)!`, "warning");
        } else {
            vfs.addFolder(name);
            saveVFSToDB();
            renderHostExplorer();
            broadcastTree();
            createFolderModal.classList.add('hidden');
            showToast(`📁 Directory "${name}" created!`, "success");
        }
    };

    btnConfirmCreateFolder.addEventListener('click', submitCreateFolder);
    
    // Enable Enter key submission
    [createFolderNameInput, createFolderVaultPassInput, createFolderNuclearPinInput].forEach(inp => {
        if (inp) {
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') submitCreateFolder();
            });
        }
    });
    
    btnUploadFiles.addEventListener('click', () => fileInput.click());
    btnUploadFolder.addEventListener('click', () => folderInput.click());
    
    btnBurn.addEventListener('click', async () => {
        const time = await cyberPrompt("SET BURN TIMER (seconds) or 0 for instant destruction:", "10", "EMERGENCY BURN NOTICE");
        const trimmedTime = time !== null ? String(time).trim() : '';
        if (trimmedTime !== '' && !isNaN(Number(trimmedTime))) {
            const seconds = Math.max(0, parseInt(trimmedTime, 10));
            if (seconds === 0) {
                connections.forEach(c => {
                    try { c.send({ type: 'SERVER_BURNED' }); } catch (e) {}
                });
                if (typeof swarmConnections !== 'undefined' && Array.isArray(swarmConnections)) {
                    swarmConnections.forEach(c => {
                        try { c.send({ type: 'SERVER_BURNED' }); } catch (e) {}
                    });
                }
                playBurnAlarm();
                await new Promise(r => setTimeout(r, 250));
                triggerBurnSequence();
            } else {
                connections.forEach(c => {
                    try { c.send({ type: 'BURN_NOTICE', seconds: seconds }); } catch (e) {}
                });
                if (typeof swarmConnections !== 'undefined' && Array.isArray(swarmConnections)) {
                    swarmConnections.forEach(c => {
                        try { c.send({ type: 'BURN_NOTICE', seconds: seconds }); } catch (e) {}
                    });
                }
                playBurnAlarm();
                startBurnCountdown(seconds);
            }
        }
    });
    
    btnDownloadAllHost.addEventListener('click', async () => {
        const origHtml = btnDownloadAllHost.innerHTML;
        btnDownloadAllHost.style.opacity = '0.5';
        btnDownloadAllHost.innerText = 'Zipping...';
        try {
            const blob = await generateZipBlob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'local-cast-backup.zip';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                if (a.parentNode) document.body.removeChild(a);
                URL.revokeObjectURL(url);
            }, 10000);
        } catch (err) {
            console.error('Host zip backup error:', err);
            showToast('Failed to create backup zip.');
        } finally {
            btnDownloadAllHost.style.opacity = '1';
            btnDownloadAllHost.innerHTML = origHtml;
        }
    });
    
    fileInput.addEventListener('change', (e) => processFiles(Array.from(e.target.files)));
    folderInput.addEventListener('change', (e) => processFiles(Array.from(e.target.files)));
}


async function generateThumbnail(file) {
    if (!file) return null;
    if (file.size && file.size > 80 * 1024 * 1024) return null; // Skip thumbnail extraction on large files to maximize upload speed
    let mime = file.type || '';
    if (!mime && file.name) {
        const ext = file.name.split('.').pop().toLowerCase();
        const mimeMap = {
            jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
            gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
            bmp: 'image/bmp', avif: 'image/avif',
            mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
            m4v: 'video/mp4', mkv: 'video/x-matroska'
        };
        mime = mimeMap[ext] || '';
    }
    if (!mime) return null;

    return new Promise((resolve) => {
        let timeout = setTimeout(() => { resolve(null); }, 600);
        try {
            if (mime.startsWith('image/')) {
                const img = new Image();
                const url = URL.createObjectURL(file);
                img.onload = () => {
                    clearTimeout(timeout);
                    try {
                        const canvas = document.createElement('canvas');
                        const MAX_SIZE = 96;
                        let width = img.naturalWidth || img.width || 96;
                        let height = img.naturalHeight || img.height || 96;
                        if (width > height) {
                            if (width > MAX_SIZE) { height = Math.round(height * (MAX_SIZE / width)); width = MAX_SIZE; }
                        } else {
                            if (height > MAX_SIZE) { width = Math.round(width * (MAX_SIZE / height)); height = MAX_SIZE; }
                        }
                        canvas.width = Math.max(width, 16);
                        canvas.height = Math.max(height, 16);
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                        URL.revokeObjectURL(url);
                        resolve(canvas.toDataURL('image/jpeg', 0.5));
                    } catch(e) { resolve(null); }
                };
                img.onerror = () => { clearTimeout(timeout); URL.revokeObjectURL(url); resolve(null); };
                img.src = url;
            } else if (mime.startsWith('video/')) {
                const video = document.createElement('video');
                const url = URL.createObjectURL(file);
                video.src = url;
                video.muted = true;
                video.playsInline = true;
                
                const processVideo = () => {
                    clearTimeout(timeout);
                    try {
                        const canvas = document.createElement('canvas');
                        const MAX_SIZE = 96;
                        let width = video.videoWidth || 96;
                        let height = video.videoHeight || 96;
                        if (width > height) {
                            if (width > MAX_SIZE) { height = Math.round(height * (MAX_SIZE / width)); width = MAX_SIZE; }
                        } else {
                            if (height > MAX_SIZE) { width = Math.round(width * (MAX_SIZE / height)); height = MAX_SIZE; }
                        }
                        canvas.width = Math.max(width, 16);
                        canvas.height = Math.max(height, 16);
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                        URL.revokeObjectURL(url);
                        resolve(canvas.toDataURL('image/jpeg', 0.5));
                    } catch(e) { resolve(null); }
                };

                video.onloadedmetadata = () => {
                    video.currentTime = Math.min(1, (video.duration || 2) / 2);
                };
                video.onseeked = processVideo;
                video.onerror = () => { clearTimeout(timeout); URL.revokeObjectURL(url); resolve(null); };
                video.load();
            } else {
                clearTimeout(timeout);
                resolve(null);
            }
        } catch(e) {
            clearTimeout(timeout);
            resolve(null);
        }
    });
}

async function processFiles(files) {
    const vaultDir = (() => { let c = vfs.currentDir; while (c) { if (c.isVault) return c; c = c.parent; } return null; })();
    const isVault = !!vaultDir;
    const isNativeDir = vfs.currentDir.isNative || (() => { let c=vfs.currentDir; while(c){ if(c.isNative)return true; c=c.parent; } return false; })();
    let password = null;
    if (isVault) {
        password = unlockedVaults[vaultDir.id];
        if (!password) {
            await cyberAlert("Please unlock this Vault before adding files.", "VAULT LOCKED", true);
            return;
        }
    }
    if (isNativeDir && !nativeVaultPassword) {
        await cyberAlert("Native Vault is locked! Please authenticate first.", "NATIVE VAULT LOCKED", true);
        return;
    }

    for (const file of files) {
        let thumbnailData = await generateThumbnail(file);
        const localTransferId = "local_" + Date.now() + "_" + Math.floor(Math.random()*1000);
        createTransferItem(localTransferId, (isNativeDir || isVault) ? ("Encrypting " + file.name) : file.name, "upload");
        updateTransferProgress(localTransferId, 0, file.size || 1);

        let finalFileObj = file;
        let finalSize = file.size;
        let isEncrypted = false;
        let salt = null;
        let iv = null;
        let nativeHandle = null;

        if (isNativeDir) {
            try {
                const buffer = await file.arrayBuffer();
                const encryptedBuffer = await encryptNativeFile(buffer, nativeVaultPassword);
                
                // Write to Native FS
                let dirHandle = vfs.currentDir.nativeHandle;
                if (!dirHandle && vfs.currentDir.isNativeRoot) dirHandle = nativeVaultHandle;
                
                const fileHandle = await dirHandle.getFileHandle(file.name + '.loc', { create: true });
                const writable = await fileHandle.createWritable();
                await writable.write(encryptedBuffer);
                await writable.close();
                
                nativeHandle = fileHandle;
                finalSize = encryptedBuffer.byteLength;
                isEncrypted = true;
                // For VFS representation, we don't need a Blob since we read directly from OS
                finalFileObj = null; 
            } catch (e) {
                console.error("Native write failed", e);
                finishTransfer(localTransferId);
                continue;
            }
        } else if (isVault) {
            try {
                const buffer = await file.arrayBuffer();
                const encData = await encryptFile(buffer, password);
                finalFileObj = new Blob([encData.encrypted], { type: 'application/octet-stream' });
                finalSize = finalFileObj.size;
                isEncrypted = true;
                salt = encData.salt;
                iv = encData.iv;
            } catch (e) {
                console.error("Encryption failed for", file.name, e);
                finishTransfer(localTransferId);
                continue;
            }
        }

        let fileSha256 = null;
        if (finalFileObj && typeof computeSha256Hex === 'function') {
            try {
                fileSha256 = await computeSha256Hex(finalFileObj);
            } catch (hashErr) {
                console.warn('SHA-256 compute skipped for', file.name, hashErr);
            }
        }

        if (file.webkitRelativePath) {
            const parts = file.webkitRelativePath.split('/');
            let current = vfs.currentDir;
            for(let i=0; i<parts.length-1; i++) {
                let folderName = parts[i];
                let existing = current.children.find(c => c.type === 'folder' && c.name === folderName);
                if (!existing) {
                    existing = { id: 'folder_' + Math.random().toString(36).substr(2), name: folderName, type: 'folder', children: [], parent: current, createdAt: Date.now() };
                    vfs.addNode(current, existing);
                }
                current = existing;
            }
            vfs.addNode(current, {
                type: 'file',
                name: file.name,
                size: finalSize,
                mime: file.type,
                fileObj: finalFileObj,
                isEncrypted, salt, iv,
                sha256: fileSha256,
                nativeHandle,
                isNative: !!nativeHandle,
                thumbnail: thumbnailData
            });
        } else {
            vfs.addNode(vfs.currentDir, {
                type: 'file',
                name: file.name,
                size: finalSize,
                mime: file.type,
                fileObj: finalFileObj,
                isEncrypted, salt, iv,
                sha256: fileSha256,
                nativeHandle,
                isNative: !!nativeHandle,
                thumbnail: thumbnailData
            });
        }
        updateTransferProgress(localTransferId, finalSize, finalSize);
        finishTransfer(localTransferId, { verified: !!fileSha256, sha256: fileSha256, skipHistory: true });
        renderHostExplorer();
    }
    saveVFSToDB();
    fileInput.value = '';
    folderInput.value = '';
    renderHostExplorer();
    broadcastTree();
    if (files && files.length > 0) {
        logRoomActivity(`Added ${files.length} item${files.length === 1 ? '' : 's'} to ${vfs.currentDir.name || 'Home'}`, 'success');
    }
}

async function moveNode(nodeId, targetFolderId, autoRender = true) {
    if (window.LocalCastVault && typeof window.LocalCastVault.moveNodeWithVaultRekey === 'function') {
        return await window.LocalCastVault.moveNodeWithVaultRekey(nodeId, targetFolderId, autoRender);
    }
    const node = vfs.findNode(nodeId);
    const target = vfs.findNode(targetFolderId);
    if (!node || !target || target.type !== 'folder') return false;
    let curr = target;
    while (curr) {
        if (curr.id === node.id) return false;
        curr = curr.parent;
    }
    if (node.parent) {
        node.parent.children = node.parent.children.filter(c => c.id !== node.id);
    }
    node.parent = target;
    target.children.push(node);
    if (autoRender) {
        saveVFSToDB();
        renderHostExplorer();
        broadcastTree();
    }
    return true;
}


    // Konami code for dead drops — host terminal only.
    // No tree broadcast: revealing on the host must not change any guest's view.
    if (hostSearch) {
        hostSearch.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            if (hostSearch.value.trim().toLowerCase() !== '/deaddrop') return;
            if (typeof isHost !== 'undefined' && !isHost) return;
            hostRevealDeadDrops = !hostRevealDeadDrops;
            hostSearch.value = '';
            hostSearchQuery = '';
            renderHostExplorer();
            showToast(hostRevealDeadDrops ? "Dead Drops revealed (host only)" : "Dead Drops concealed");

            // Glitch effect
            document.body.style.animation = 'glitch-anim 0.2s';
            setTimeout(() => document.body.style.animation = '', 200);
        });
    }

function configureContextMenuForTarget(node, isHost) {
    if (!node) return;
    const isFolder = node.type === 'folder';
    const isFile = node.type === 'file';
    
    // 1. Open / Stream
    const ctxOpenEl = document.getElementById('ctx-open');
    const ctxOpenLabel = document.getElementById('ctx-open-label');
    if (ctxOpenEl) {
        ctxOpenEl.style.display = 'flex';
        if (ctxOpenLabel) {
            ctxOpenLabel.textContent = isFolder ? 'Open Folder' : 'Open / Stream';
        }
    }

    // 1b. Watch Party (Video / Audio files)
    const ctxWatchPartyEl = document.getElementById('ctx-watch-party');
    if (ctxWatchPartyEl) {
        const lowerName = (node.name || '').toLowerCase();
        const isPlayableMedia = isFile && (
            (node.mime && (node.mime.startsWith('video/') || node.mime.startsWith('audio/'))) ||
            /\.(mp4|webm|ogg|mov|mkv|mp3|wav|m4a|flac|aac)$/i.test(lowerName)
        );
        ctxWatchPartyEl.classList.toggle('hidden', !isPlayableMedia);
        ctxWatchPartyEl.style.display = isPlayableMedia ? 'flex' : 'none';
    }

    // 2. Download (Files, or Folders on Host)
    const ctxDownloadEl = document.getElementById('ctx-download');
    if (ctxDownloadEl) {
        ctxDownloadEl.style.display = (isFile || isHost) ? 'flex' : 'none';
    }

    // 3. Magic Link (Host files only)
    const ctxMagicLinkEl = document.getElementById('ctx-magic-link');
    if (ctxMagicLinkEl) {
        ctxMagicLinkEl.style.display = (isHost && isFile && !hostPassword) ? 'flex' : 'none';
    }

    // 4. Lock / Unlock (Host folders only)
    const ctxLockEl = document.getElementById('ctx-lock');
    if (ctxLockEl) {
        ctxLockEl.style.display = (isHost && isFolder) ? 'flex' : 'none';
    }

    // 5. Nuclear Vault (Host folders only)
    const ctxMultisigEl = document.getElementById('ctx-multisig');
    if (ctxMultisigEl) {
        if (isHost && isFolder) {
            ctxMultisigEl.style.display = 'flex';
            ctxMultisigEl.innerHTML = node.isNuclear 
                ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg> Disarm Nuclear Vault`
                : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg> Make Nuclear Vault`;
        } else {
            ctxMultisigEl.style.display = 'none';
        }
    }

    // 6. Burn Protocol (Files and folders; Host or guest with upload/edit)
    const ctxBurnEl = document.getElementById('ctx-burn');
    if (ctxBurnEl) {
        const canBurn = isHost || (typeof myPermissions !== 'undefined' && myPermissions && (myPermissions.upload || myPermissions.edit));
        const isEligibleNode = (isFile || isFolder) && node.id !== 'root';
        ctxBurnEl.style.display = (isEligibleNode && canBurn) ? 'flex' : 'none';
        const ctxBurnLabelEl = document.getElementById('ctx-burn-label');
        if (ctxBurnLabelEl) {
            const isArmed = !!(node.isBurn || node.burnMaxDownloads || node.burnExpiresAt);
            ctxBurnLabelEl.textContent = isArmed ? 'Configure / Disarm Burn Protocol' : 'Burn / Self-Destruct Protocol';
        }
    }

    // 7. Rename (Both files and folders; Host or guest with edit)
    const ctxRenameEl = document.getElementById('ctx-rename');
    if (ctxRenameEl) {
        const canRename = isHost || (typeof myPermissions !== 'undefined' && myPermissions && myPermissions.edit);
        ctxRenameEl.style.display = canRename ? 'flex' : 'none';
    }

    // 8. Dead Drop (Host folders only)
    const ctxDeaddropEl = document.getElementById('ctx-deaddrop');
    if (ctxDeaddropEl) {
        ctxDeaddropEl.style.display = (isHost && isFolder) ? 'flex' : 'none';
    }

    // 9. Honey-Pot (Host folders only)
    const ctxHoneypotEl = document.getElementById('ctx-honeypot');
    if (ctxHoneypotEl) {
        ctxHoneypotEl.style.display = (isHost && isFolder) ? 'flex' : 'none';
    }

    // 10. Delete (Both files and folders; Host or guest with delete)
    const ctxDeleteEl = document.getElementById('ctx-delete');
    if (ctxDeleteEl) {
        const canDelete = isHost || (typeof myPermissions !== 'undefined' && myPermissions && myPermissions.delete);
        ctxDeleteEl.style.display = canDelete ? 'flex' : 'none';
    }

    // 11. Play in Jukebox (Audio files only)
    const ctxJukeEl = document.getElementById('ctx-juke');
    if (ctxJukeEl) {
        const lowerName = (node.name || '').toLowerCase();
        const isAudio = isFile && (
            (node.mime && node.mime.startsWith('audio/')) ||
            lowerName.endsWith('.mp3') || lowerName.endsWith('.wav') ||
            lowerName.endsWith('.ogg') || lowerName.endsWith('.m4a') ||
            lowerName.endsWith('.flac') || lowerName.endsWith('.aac')
        );
        ctxJukeEl.style.display = isAudio ? 'flex' : 'none';
    }
}


const pendingSwarmPeers = new Set();

// Direct guest-to-guest swarm is only for peers the host has listed as
// authenticated in PEER_LIST. An unauthenticated peer that learned a guest ID
// can open a WebRTC connection, but it never enters activePeers and therefore
// cannot register, receive bitfields, or request chunks.
function isSwarmPeerAuthorized(peerId) {
    return !!(peerId && typeof activePeers !== 'undefined' && activePeers[peerId]);
}

function activateSwarmPeerConnection(conn) {
    if (!conn || !conn.open) return false;
    if (conn._swarmAuthorized) return true;
    if (!isSwarmPeerAuthorized(conn.peer)) return false;
    conn._swarmAuthorized = true;
    if (!swarmConnections.find(c => c.peer === conn.peer)) {
        swarmConnections.push(conn);
        printCli('⚡ Swarm peer connected: ' + conn.peer, 'var(--neon-green)');
        sendEcdhHandshake(conn);
        // Immediately broadcast local bitfields in batched SWARM_HAVES messages
        if (typeof localFileBitfields !== 'undefined') {
            localFileBitfields.forEach((bitfield, fileId) => {
                const indices = Array.from(bitfield);
                if (indices.length > 0 && isGuestSwarmFileSafeForDirectPeers(fileId)) {
                    try {
                        conn.send({
                            type: 'SWARM_HAVES',
                            fileId,
                            chunkIndices: indices,
                            fromPeer: (typeof peer !== 'undefined' && peer) ? peer.id : null
                        });
                    } catch(e) {}
                }
            });
        }
        if (window.triggerCyberspaceBeam && peer) {
            window.triggerCyberspaceBeam(peer.id, conn.peer, '#00f0ff');
        }
    }
    return true;
}

function setupSwarmPeerConnection(conn) {
    if (!conn) return;
    let authPoll = null;
    const stopAuthPoll = () => {
        if (authPoll) clearInterval(authPoll);
        authPoll = null;
    };
    const handleOpen = () => {
        pendingSwarmPeers.delete(conn.peer);
        refreshE2eeBadge();
        if (activateSwarmPeerConnection(conn)) return;
        // PEER_LIST and NETWORK_MAP race on join. Give the host's authenticated
        // peer list a short window, then drop a connection that never appears.
        stopAuthPoll();
        let tries = 0;
        authPoll = setInterval(() => {
            if (activateSwarmPeerConnection(conn)) { stopAuthPoll(); return; }
            if (!conn.open || ++tries >= 20) {
                stopAuthPoll();
                try { conn.close(); } catch(e) {}
            }
        }, 250);
    };
    if (conn.open) handleOpen();
    else conn.on('open', handleOpen);

    conn.on('data', async (data) => {
        if (!data || typeof data !== 'object') return;
        if (!isSwarmPeerAuthorized(conn.peer)) return;
        if (data.type === 'ECDH_KEY_EXCHANGE') {
            e2eeCapablePeers.add(conn.peer);
            handlePeerEcdhKey(conn.peer, data.publicKey).then(key => {
                if (key && !conn._ecdhSent) {
                    conn._ecdhSent = true;
                    sendEcdhHandshake(conn);
                }
            });
            return;
        }
        if (!conn._swarmAuthorized) return;
        if (data.type === 'SWARM_CHUNK_DATA' && !data.e2ee && data.chunk && peerRequiresE2EE(conn.peer)) {
            console.warn('Rejected plaintext direct-swarm chunk from ECDH peer');
            return;
        }
        if (data.type === 'SWARM_CHUNK_DATA' && data.e2ee && data.chunk) {
            try {
                data.chunk = await decryptE2EEWhenReady(conn.peer, { iv: data.iv, data: data.chunk });
            } catch (e) {
                console.warn('E2EE direct swarm chunk decrypt failed:', e);
                return;
            }
        }
        if (data.type === 'SWARM_REQUEST_CHUNK') {
            handleGuestSwarmChunkRequest(conn, data.fileId, data.chunkIndex);
        } else if (data.type === 'SWARM_CHUNK_DATA') {
            handleIncomingSwarmChunk(data.fileId, data.chunkIndex, data.chunk, conn.peer);
        } else if (data.type === 'SWARM_HAVE') {
            registerSwarmHave(conn.peer, data.fileId, data.chunkIndex);
        } else if (data.type === 'SWARM_HAVES') {
            if (Array.isArray(data.chunkIndices)) {
                registerSwarmHaves(conn.peer, data.fileId, data.chunkIndices);
            }
        } else if (['ARCADE_INVITE', 'ARCADE_ACCEPT', 'ARCADE_DECLINE', 'ARCADE_MOVE', 'ARCADE_RESET'].includes(data.type)) {
            data.fromId = conn.peer;
            handleArcadeNetwork(data);
        }
    });

    const cleanupSwarmConn = () => {
        stopAuthPoll();
        pendingSwarmPeers.delete(conn.peer);
        swarmConnections = swarmConnections.filter(c => c !== conn);
        const stillConnected = swarmConnections.some(c => c.peer === conn.peer && c.open);
        if (!stillConnected) {
            if (typeof peerEcdhSharedKeys !== 'undefined') peerEcdhSharedKeys.delete(conn.peer);
            if (typeof peerEcdhPublicKeys !== 'undefined') peerEcdhPublicKeys.delete(conn.peer);
            if (typeof e2eeCapablePeers !== 'undefined') e2eeCapablePeers.delete(conn.peer);
            if (typeof swarmBitfields !== 'undefined') {
                for (const key of Array.from(swarmBitfields.keys())) {
                    if (key.startsWith(`${conn.peer}:`)) swarmBitfields.delete(key);
                }
            }
        }
        refreshE2eeBadge();
    };
    conn.on('close', cleanupSwarmConn);
    conn.on('error', (err) => {
        console.warn('Swarm peer error:', conn.peer, err);
        cleanupSwarmConn();
    });
}

function closeGuestSessionModalsForLock() {
    if (typeof closeContextMenu === 'function') { try { closeContextMenu(false); } catch(e) {} }
    if (typeof closeHostMore === 'function') { try { closeHostMore(false); } catch(e) {} }
    if (typeof closeScratchpadModal === 'function') { try { closeScratchpadModal(); } catch(e) {} }
    else if (typeof scratchpadModal !== 'undefined' && scratchpadModal) scratchpadModal.classList.add('hidden');
    if (typeof closeBurnProtocolModal === 'function') { try { closeBurnProtocolModal(); } catch(e) {} }
    if (typeof window.stopSwarmEmulator === 'function') { try { window.stopSwarmEmulator(); } catch(e) {} }
    if (typeof window.exitCyberspace === 'function') { try { window.exitCyberspace(false); } catch(e) {} }
    if (typeof pongState !== 'undefined' && pongState) {
        pongState.active = false;
        if (pongState.loopId) { cancelAnimationFrame(pongState.loopId); pongState.loopId = null; }
    }
    if (typeof isArcadeActive !== 'undefined') isArcadeActive = false;
    if (typeof setWatchPartyUIActive === 'function') { try { setWatchPartyUIActive(false); } catch(e) {} }
    if (typeof watchPartyFileId !== 'undefined') watchPartyFileId = null;
    if (typeof stopJukeboxPlayback === 'function') { try { stopJukeboxPlayback(); } catch(e) {} }
    else if (typeof jukeboxPlayer !== 'undefined' && jukeboxPlayer) {
        try { jukeboxPlayer.pause(); } catch(e) {}
        const jb = document.getElementById('cyber-jukebox');
        if (jb) jb.classList.add('hidden');
    }

    revokeActiveMediaModalUrls();
    if (typeof mediaContainer !== 'undefined' && mediaContainer) {
        mediaContainer.innerHTML = '';
    }
    if (typeof currentMediaNodeMeta !== 'undefined') currentMediaNodeMeta = null;
    if (typeof currentEditorFileId !== 'undefined') currentEditorFileId = null;
    if (typeof editorTextarea !== 'undefined' && editorTextarea) editorTextarea.value = '';
    if (typeof activePreviewFileId !== 'undefined') activePreviewFileId = null;
    if (typeof activeAuthFolderId !== 'undefined') activeAuthFolderId = null;

    const modalsToHide = [
        'media-modal', 'editor-modal', 'preview-modal', 'whiteboard-modal',
        'cyberboard-modal', 'cb-card-modal', 'folder-password-modal',
        'vault-password-modal', 'nuclear-vote-modal', 'guest-otp-entry-modal',
        'whisper-modal', 'radar-modal', 'radar-guest-modal', 'arcade-lobby-modal',
        'arcade-modal', 'call-setup-modal', 'incoming-call-modal', 'batch-move-modal',
        'burn-protocol-modal', 'screenshare-modal', 'chat-sidebar', 'cli-terminal',
        'cyberspace-overlay'
    ];
    modalsToHide.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });
    if (typeof clientSelectedNodes !== 'undefined' && clientSelectedNodes) clientSelectedNodes.clear();
    if (typeof updateBatchBar === 'function') { try { updateBatchBar(); } catch(e) {} }
}

function revokeGuestSessionAccess() {
    isClientAuthenticated = false;
    if (typeof myPermissions !== 'undefined' && myPermissions) {
        myPermissions = { upload: false, chat: false, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false, nativeVaultWrite: false };
    }
    renderGuidedGuestFiles();
    scheduleGuidedTransferProgress();
    activePeers = {};
    pendingSwarmPeers.clear();
    swarmConnections.forEach(c => {
        c._swarmAuthorized = false;
        try { c.close(); } catch(e) {}
    });
    swarmConnections = [];
    try { swarmBitfields.clear(); } catch(e) {}
    if (typeof incomingTransfers !== 'undefined' && incomingTransfers) {
        Object.keys(incomingTransfers).forEach(tid => {
            if (typeof failTransfer === 'function') { try { failTransfer(tid, 'SESSION LOCKED'); } catch(e) {} }
            delete incomingTransfers[tid];
        });
    }

    try {
        activeSwarmDownloads.forEach((dl, fid) => {
            try { dl.abort(); } catch(e) {}
            if (typeof failTransfer === 'function') { try { failTransfer(fid, 'SESSION LOCKED'); } catch(e) {} }
        });
        activeSwarmDownloads.clear();
    } catch(e) {}
    if (typeof activeMediaStreamDownloader !== 'undefined' && activeMediaStreamDownloader) {
        try { activeMediaStreamDownloader.abort(); } catch(e) {}
        activeMediaStreamDownloader = null;
    }
    if (typeof activeScreenCalls !== 'undefined' && activeScreenCalls) {
        Object.keys(activeScreenCalls).forEach(k => {
            try { activeScreenCalls[k].close(); } catch(e) {}
            delete activeScreenCalls[k];
        });
    }
    if (typeof currentScreenSharerId !== 'undefined') currentScreenSharerId = null;
    if (typeof closeScreenShareViewer === 'function') { try { closeScreenShareViewer(); } catch(e) {} }
    if (typeof currentCall !== 'undefined' && currentCall) {
        try { currentCall.close(); } catch(e) {}
        currentCall = null;
    }
    if (typeof endCommLink === 'function') { try { endCommLink(); } catch(e) {} }
    if (typeof localScreenStream !== 'undefined' && localScreenStream) {
        try { localScreenStream.getTracks().forEach(t => t.stop()); } catch(e) {}
        localScreenStream = null;
    }
    if (typeof isScreenSharing !== 'undefined') isScreenSharing = false;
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
}

// --- CLIENT LOGIC ---
async function initClient() {
    const btnCyberspaceEl = document.getElementById('btn-cyberspace');
    if (btnCyberspaceEl) btnCyberspaceEl.classList.remove('hidden');
    updateStatus('CONNECTING...', 'offline');
    
    let clientOpenTimeout = null;
    let clientConnectionTimeout = null;
    let clientReconnectTimer = null;

    function scheduleClientRestart(delayMs) {
        if (isServerBurned) return;
        if (clientReconnectTimer) clearTimeout(clientReconnectTimer);
        clientReconnectTimer = setTimeout(() => {
            clientReconnectTimer = null;
            setupClientPeer();
        }, delayMs);
    }

    setupClientPeer = function(attempts = 0) {
        if (!roomCode) {
            updateStatus('INVALID ROOM CODE', 'offline');
            showToast('Invalid or missing Room Code.');
            return;
        }
        if (typeof Peer === 'undefined') {
            if (attempts < 25) {
                setTimeout(() => setupClientPeer(attempts + 1), 200);
                return;
            }
            updateStatus('PEERJS ERROR', 'offline');
            showToast("WebRTC library loading failed. Please refresh.");
            return;
        }

        if (clientOpenTimeout) {
            clearTimeout(clientOpenTimeout);
            clientOpenTimeout = null;
        }
        if (clientConnectionTimeout) {
            clearTimeout(clientConnectionTimeout);
            clientConnectionTimeout = null;
        }
        if (clientReconnectTimer) {
            clearTimeout(clientReconnectTimer);
            clientReconnectTimer = null;
        }

        if (peer && !peer.destroyed) {
            try { peer.destroy(); } catch(e) {}
        }

        const freshGuestId = generatePeerId('guest_');
        peer = new Peer(freshGuestId, getPeerConfig());

        clientOpenTimeout = setTimeout(() => {
            if (isServerBurned) return;
            if (!peer || !peer.open) {
                console.warn("Client signaling broker handshake timeout, retrying...");
                window.LocalCastNetwork?.recordConnectionError('signaling-timeout');
                updateStatus('RECONNECTING...', 'offline');
                setupClientPeer();
            }
        }, 10000);

        peer.on("error", err => {
            if (isServerBurned) return;
            clearTimeout(clientOpenTimeout);
            if (clientConnectionTimeout) {
                clearTimeout(clientConnectionTimeout);
                clientConnectionTimeout = null;
            }
            console.error("PeerJS Client Error:", err);
            const rec = window.LocalCastNetwork ? window.LocalCastNetwork.recordConnectionError(err.type, err.message) : null;
            if (err.type === 'unavailable-id' || err.type === 'server-error' || err.type === 'socket-error' || err.type === 'network' || err.type === 'socket-closed') {
                if (peer && !peer.destroyed && peer.id && typeof peer.reconnect === 'function' && peer.disconnected) {
                    updateStatus('RECONNECTING...', 'offline');
                    try { peer.reconnect(); } catch (e) { scheduleClientRestart(1000); }
                } else {
                    updateStatus('RETRYING...', 'offline');
                    scheduleClientRestart(1000);
                }
            } else if (err.type === 'peer-unavailable') {
                updateStatus('HOST NOT FOUND', 'offline');
                showToast(rec ? rec.explanation.summary : "Host room unavailable or offline.");
            } else {
                updateStatus('HOST OFFLINE', 'offline');
                if (rec) showToast(rec.explanation.title + ': ' + rec.explanation.summary);
            }
        });

        peer.on('disconnected', () => {
            if (isServerBurned) return;
            if (peer && !peer.destroyed && typeof peer.reconnect === 'function') {
                try { peer.reconnect(); } catch(e) {}
            }
        });
        
        // Intercept incoming connections for Swarm
        peer.on('connection', (conn) => {
            if (!isHost) {
                setupSwarmPeerConnection(conn);
            }
        });

        peer.on('call', handleIncomingCall);


        peer.on('open', () => {
            clearTimeout(clientOpenTimeout);
            window.LocalCastNetwork?.clearConnectionError();
            updateStatus('CONNECTING TO HOST...', 'offline');
            
            if (clientConnectionTimeout) clearTimeout(clientConnectionTimeout);
            const connTimeoutMs = (window.LC_CONFIG && window.LC_CONFIG.CONNECTION_TIMEOUT_MS) || 12000;
            clientConnectionTimeout = setTimeout(() => {
                clientConnectionTimeout = null;
                if (!hostConnection || !hostConnection.open) {
                    updateStatus('CONNECTION TIMED OUT', 'offline');
                    const rec = window.LocalCastNetwork ? window.LocalCastNetwork.recordConnectionError('timeout', 'ICE / WebRTC handshake timed out') : null;
                    showToast(rec ? rec.explanation.summary : "Could not connect directly. Check room code or configure a TURN relay in Settings.");
                }
            }, connTimeoutMs);

            try {
                hostConnection = peer.connect(roomCode, { reliable: true });
            } catch (connErr) {
                clearTimeout(clientConnectionTimeout);
                clientConnectionTimeout = null;
                updateStatus('INVALID ROOM CODE', 'offline');
                showToast('Invalid Room Code format.');
                return;
            }
            
            hostConnection.on('open', () => {
                if (clientConnectionTimeout) {
                    clearTimeout(clientConnectionTimeout);
                    clientConnectionTimeout = null;
                }
                if (window.LocalCastNetwork) window.LocalCastNetwork.clearConnectionError();
                updateStatus('CONNECTED TO HOST', 'online');
                showToast("Connected to host mesh!");
                showClientView();
                sendEcdhHandshake(hostConnection);
                refreshE2eeBadge();
                if (window.LocalCastNetwork) window.LocalCastNetwork.inspectPeerConnections().catch(() => {});
            });

            hostConnection.on('error', (err) => {
                if (clientConnectionTimeout) {
                    clearTimeout(clientConnectionTimeout);
                    clientConnectionTimeout = null;
                }
                if (window.LocalCastNetwork) window.LocalCastNetwork.recordConnectionError('ice-failed', err && err.message ? err.message : '');
                updateStatus('CONNECTION FAILED', 'offline');
            });
        
                hostConnection.on('data', async (data) => {
            if (!data || typeof data !== 'object') return;

            if (window.handlePluginMessage && isClientAuthenticated) window.handlePluginMessage(data, hostConnection);
            if (data.type === 'ECDH_KEY_EXCHANGE') {
                e2eeCapablePeers.add(hostConnection.peer || roomCode);
                handlePeerEcdhKey(hostConnection.peer || roomCode, data.publicKey).then(key => {
                    if (key && !hostConnection._ecdhSent) {
                        hostConnection._ecdhSent = true;
                        sendEcdhHandshake(hostConnection);
                    }
                });
                return;
            }
            if ((data.type === 'FILE_CHUNK' || data.type === 'ZIP_CHUNK' || data.type === 'SWARM_CHUNK_DATA') && !data.e2ee && data.chunk && peerRequiresE2EE(hostConnection.peer)) {
                console.warn('Rejected plaintext chunk from ECDH host');
                return;
            }
            if ((data.type === 'FILE_CHUNK' || data.type === 'ZIP_CHUNK' || data.type === 'SWARM_CHUNK_DATA') && data.e2ee && data.chunk) {
                try {
                    data.chunk = await decryptE2EEWhenReady(hostConnection.peer, { iv: data.iv, data: data.chunk });
                } catch (e) {
                    console.warn('E2EE chunk decrypt failed from host:', e);
                    return;
                }
            }
            if (data.type === 'WHISPER' && !data.enc && peerRequiresE2EE(hostConnection.peer)) {
                console.warn('Rejected plaintext whisper from ECDH host');
                return;
            }
            if (data.type === 'WHISPER' && data.enc) {
                try {
                    data.msg = new TextDecoder().decode(await decryptE2EEWhenReady(hostConnection.peer, data.enc));
                } catch (e) {
                    console.warn('E2EE whisper decrypt failed from host:', e);
                    return;
                }
            }
            if (data.type === 'SWARM_REQUEST_CHUNK') {
                handleGuestSwarmChunkRequest(hostConnection, data.fileId, data.chunkIndex, data.requesterPeer);
                return;
            } else if (data.type === 'SWARM_CHUNK_DATA') {
                handleIncomingSwarmChunk(data.fileId, data.chunkIndex, data.chunk, data.fromPeer || hostConnection.peer, { sha256: data.sha256 || null });
                return;
            } else if (data.type === 'ROOM_EXPIRED') {
                updateStatus('ROOM EXPIRED', 'offline');
                showToast(data.message || 'The host room timer expired.');
                return;
            } else if (data.type === 'SWARM_HAVE') {
                registerSwarmHave(data.fromPeer || hostConnection.peer, data.fileId, data.chunkIndex);
                return;
            } else if (data.type === 'SWARM_HAVES') {
                if (Array.isArray(data.chunkIndices)) {
                    registerSwarmHaves(data.fromPeer || hostConnection.peer, data.fileId, data.chunkIndices);
                }
                return;
            } else if (data.type === 'SWARM_ANNOUNCE') {
                registerSwarmAnnounce(data.fromPeer || hostConnection.peer, data.fileId, data.totalChunks, data.name, data.mime, data.size);
                return;
            } else if (['ARCADE_INVITE', 'ARCADE_ACCEPT', 'ARCADE_DECLINE', 'ARCADE_MOVE', 'ARCADE_RESET'].includes(data.type)) {
                handleArcadeNetwork(data);
            } else if (data.type === 'AUTH_REQUIRED') {
                // Close any open tool/file modals first so sensitive synced state is
                // hidden and cannot visually cover the session password prompt.
                closeGuestSessionModalsForLock();
                revokeGuestSessionAccess();
                passwordModal.classList.remove('hidden');
                passwordError.classList.add('hidden');
                updateStatus('PASSWORD REQUIRED', 'offline');
                // Do not leave a previously authorized tree visible after the host
                // locks the session. Clear local navigation and cached unlocks.
                clientVFS = null;
                clientCurrentDir = null;
                clientUnlockedVaults = {};
                clientNuclearUnlocked = new Set();
                clientSelectedNodes.clear();
                if (clientExplorerGrid) {
                    clientExplorerGrid.innerHTML = '<p style="color: var(--text-muted); padding: 1rem;">Session locked. Enter the password to continue.</p>';
                }
                if (clientBreadcrumbs) clientBreadcrumbs.innerHTML = '';
                if (btnUploadFilesClient) btnUploadFilesClient.classList.add('hidden');
                if (btnUploadFolderClient) btnUploadFolderClient.classList.add('hidden');
                setTimeout(() => { if (clientPasswordInput) clientPasswordInput.focus(); }, 150);
            } else if (data.type === 'AUTH_SUCCESS') {
                isClientAuthenticated = true;
                passwordModal.classList.add('hidden');
                passwordError.classList.add('hidden');
                updateStatus('CONNECTED TO HOST', 'online');
                showToast("Access granted! Session unlocked.");
            } else if (data.type === 'AUTH_FAIL') {
                isClientAuthenticated = false;
                passwordError.classList.remove('hidden');
                showToast("Incorrect session password. Access denied.");
                if (clientPasswordInput) {
                    clientPasswordInput.value = '';
                    clientPasswordInput.focus();
                }
            } else if (data.type === 'TREE') {
                if (!data.tree) return;
                isClientAuthenticated = true;
                if (!hostConnection._profileSent) {
                    hostConnection._profileSent = true;
                    hostConnection.send({ type: 'PROFILE_UPDATE', name: guestAlias, color: guestColor, avatar: guestAvatar });
                }
                clientVFS = data.tree;
                
                // Reconstruct parent links for client navigation
                function linkParents(node, parent) {
                    node.parent = parent;
                    if (!node.isUnlocked && typeof clientUnlockedVaults !== 'undefined') {
                        delete clientUnlockedVaults[node.id];
                        if (typeof clientNuclearUnlocked !== 'undefined') clientNuclearUnlocked.delete(node.id);
                    }
                    if (node.children) node.children.forEach(c => linkParents(c, node));
                }
                linkParents(clientVFS, null);
                
                const findInTree = (id, n) => {
                    if (!n) return null;
                    if (n.id === id) return n;
                    if (n.children) {
                        for (let c of n.children) {
                            let f = findInTree(id, c);
                            if (f) return f;
                        }
                    }
                    return null;
                };

                if (autoEnterFolderId) {
                    const target = findInTree(autoEnterFolderId, clientVFS);
                    if (target) {
                        clientCurrentDir = target;
                        if (clientExplorerGrid) clientExplorerGrid.dataset.focusPending = '1';
                    }
                    autoEnterFolderId = null;
                } else if (clientCurrentDir) {
                    const stillExists = findInTree(clientCurrentDir.id, clientVFS);
                    let isPermitted = true;
                    if (stillExists) {
                        let cur = stillExists;
                        while (cur && cur.id !== 'root') {
                            if ((cur.isLocked || cur.isVault || cur.isNuclear || cur.password || cur.hasPassword) && !cur.isUnlocked) {
                                isPermitted = false;
                                break;
                            }
                            cur = cur.parent;
                        }
                    }
                    clientCurrentDir = (stillExists && isPermitted) ? stillExists : clientVFS;
                } else {
                    clientCurrentDir = clientVFS;
                }
                
                renderClientExplorer();
            } else if (data.type === 'DIRECT_SEND_CANCELED') {
                receiveDirectCancel(hostConnection, data.id);
            } else if (data.type === 'FILE_CHUNK_START' || data.type === 'ZIP_CHUNK_START') {
                if (peerRequiresE2EE(hostConnection.peer) && data.e2ee !== true) return;
                const expectedSize = (typeof data.size === 'number' && data.size >= 0) ? data.size : (data.totalChunks * CHUNK_SIZE);
                incomingTransfers[data.id] = {
                    connection: hostConnection,
                    chunks: new Array(data.totalChunks),
                    receivedSet: new Set(),
                    received: 0,
                    total: data.totalChunks,
                    e2ee: data.e2ee === true,
                    name: data.name,
                    mime: data.mime,
                    size: expectedSize,
                    hasExplicitSize: (typeof data.size === 'number' && data.size >= 0),
                    expectedSha256: data.sha256 ? String(data.sha256).toLowerCase() : null,
                    isEncrypted: !!data.isEncrypted,
                    salt: data.salt,
                    iv: data.iv,
                    finalizing: false
                };
                createTransferItem(data.id, data.name, 'download', { totalChunks: data.totalChunks, totalSize: expectedSize, initialState: 'receiving' });
                const pct = document.getElementById(data.type === 'ZIP_CHUNK_START' ? 'client-progress-text' : 'preview-progress-text');
                if (pct) pct.textContent = '0%';
            } else if (data.type === 'FILE_CHUNK' || data.type === 'ZIP_CHUNK') {
                const transfer = incomingTransfers[data.id];
                if (transfer && transfer.e2ee && !data.e2ee) {
                    console.warn('Rejected unencrypted chunk for E2EE transfer:', data.id);
                    return;
                }
                if (transfer && !transfer.finalizing && data.chunk && Number.isInteger(data.index) && data.index >= 0 && data.index < transfer.total) {
                    if (transfer.hasExplicitSize && typeof isValidChunkSize === 'function' && !isValidChunkSize(data.chunk, transfer.size, data.index, CHUNK_SIZE)) {
                        console.warn(`Rejected invalid chunk ${data.index} for ${data.id}`);
                        failTransfer(data.id, 'CHUNK_SIZE_MISMATCH');
                        delete incomingTransfers[data.id];
                        return;
                    }
                    const chunkLen = data.chunk.byteLength || data.chunk.size || 0;
                    if (!transfer.receivedSet.has(data.index)) {
                        transfer.receivedSet.add(data.index);
                        transfer.received++;
                    }
                    transfer.chunks[data.index] = data.chunk;
                    updateTransferProgress(data.id, chunkLen, transfer.size, data.index);
                    const now = Date.now();
                    if (window.triggerCyberspaceBeam && (!transfer.lastBeamTime || now - transfer.lastBeamTime > 250)) {
                        transfer.lastBeamTime = now;
                        window.triggerCyberspaceBeam('host', peer ? peer.id : 'unknown', '#39ff14');
                    }
                    saveChunkToCache(data.id, data.index, data.chunk, transfer);
                    broadcastSwarmHave(data.id, data.index, transfer.total);
                    if (activeMediaStreamDownloader && activeMediaStreamDownloader.fileId === data.id) {
                        activeMediaStreamDownloader.receiveChunk(data.index, data.chunk, 'host');
                    }
                    if (activeSwarmDownloads.has(data.id)) {
                        activeSwarmDownloads.get(data.id).receiveChunk(data.index, data.chunk, 'host');
                    }
                    const pctVal = Math.floor((transfer.received / transfer.total) * 100);
                    const pct = document.getElementById(data.type === 'ZIP_CHUNK' ? 'client-progress-text' : 'preview-progress-text');
                    if (pct) pct.textContent = `${pctVal}%`;

                    if (transfer.received === transfer.total) {
                        transfer.finalizing = true;
                        (async () => {
                            if (window.LocalCastTransfers) {
                                window.LocalCastTransfers.updateTransferState(data.id, 'verifying', 'Checking size & SHA-256');
                            }
                            const blob = new Blob(transfer.chunks, { type: transfer.mime });
                            transfer.chunks = [];
                            if (transfer.hasExplicitSize && blob.size !== transfer.size) {
                                failTransfer(data.id, `SIZE_MISMATCH (${blob.size}/${transfer.size}B)`);
                                delete incomingTransfers[data.id];
                                return;
                            }
                            let actualHash = null;
                            if (typeof computeSha256Hex === 'function') {
                                actualHash = await computeSha256Hex(blob);
                                if (transfer.expectedSha256 && actualHash !== transfer.expectedSha256) {
                                    clearCachedTransfer(data.id, transfer.total);
                                    failTransfer(data.id, 'CHECKSUM_MISMATCH');
                                    delete incomingTransfers[data.id];
                                    return;
                                }
                            }
                            if (transfer.isEncrypted) {
                                let pass = null;
                                const targetNode = findClientNode(clientVFS, data.id);
                                let curDir = targetNode ? targetNode.parent : clientCurrentDir;
                                while (curDir) {
                                    const candidate = clientUnlockedVaults[curDir.id];
                                    if (typeof candidate === 'string' && candidate.length > 0) {
                                        pass = candidate;
                                        break;
                                    }
                                    curDir = curDir.parent;
                                }
                                if (!pass && clientCurrentDir && typeof clientUnlockedVaults[clientCurrentDir.id] === 'string') {
                                    pass = clientUnlockedVaults[clientCurrentDir.id];
                                }
                                await decryptVerifiedBlobWithRetry({
                                    fileId: data.id,
                                    fileName: transfer.name,
                                    fileMime: transfer.mime,
                                    encryptedBlob: blob,
                                    salt: transfer.salt,
                                    iv: transfer.iv,
                                    cachedPassword: pass,
                                    verified: !!transfer.expectedSha256 && actualHash === transfer.expectedSha256,
                                    sha256: actualHash,
                                    totalChunks: transfer.total,
                                    onDecrypted: async (decryptedBlob) => {
                                        triggerDownload(decryptedBlob, transfer.name, transfer.mime, data.id);
                                        finishTransfer(data.id, { verified: !!transfer.expectedSha256 && actualHash === transfer.expectedSha256, sha256: actualHash, encrypted: true, size: decryptedBlob.size });
                                        clearCachedTransfer(data.id, transfer.total);
                                    },
                                    onCancel: () => {
                                        clearCachedTransfer(data.id, transfer.total);
                                    }
                                });
                                delete incomingTransfers[data.id];
                            } else {
                                triggerDownload(blob, transfer.name, transfer.mime, data.id);
                                finishTransfer(data.id, { verified: !!transfer.expectedSha256 && actualHash === transfer.expectedSha256, sha256: actualHash, size: blob.size });
                                clearCachedTransfer(data.id, transfer.total);
                                delete incomingTransfers[data.id];
                            }
                        })();
                    }
                }
            } else if (data.type === 'ALERT') {
                cyberAlert(data.message, "HOST BROADCAST");
            } else if (data.type === 'GUEST_PERMISSIONS') {
                const prevWb = (typeof myPermissions !== 'undefined' && myPermissions) ? !!myPermissions.whiteboard : false;
                const prevSp = (typeof myPermissions !== 'undefined' && myPermissions) ? !!myPermissions.scratchpad : false;
                const prevCb = (typeof myPermissions !== 'undefined' && myPermissions) ? !!myPermissions.cyberboard : false;
                myPermissions = Object.assign({}, data.permissions || {});
                myPermissions.nativeVaultWrite = !!(data.permissions && data.permissions.nativeVaultWrite);
                if (btnUploadFilesClient) btnUploadFilesClient.classList.toggle('hidden', !(myPermissions.upload || myPermissions.nativeVaultWrite));
                if (btnUploadFolderClient) btnUploadFolderClient.classList.toggle('hidden', !myPermissions.upload);
                if (btnChatToggle) btnChatToggle.classList.toggle('hidden', myPermissions.chat === false);
                if (chatSidebar && myPermissions.chat === false) chatSidebar.classList.add('hidden');
                if (editorTextarea && !isHost) editorTextarea.readOnly = !myPermissions.edit;
                
                // Hide context menu rename/delete buttons if not allowed
                const ctxRename = document.getElementById('ctx-rename');
                const ctxDelete = document.getElementById('ctx-delete');
                if (ctxRename) ctxRename.style.display = myPermissions.edit ? 'flex' : 'none';
                if (ctxDelete) ctxDelete.style.display = myPermissions.delete ? 'flex' : 'none';

                // Whiteboard Permission Handling
                const btnWbClient = document.getElementById('btn-whiteboard-client');
                if (btnWbClient) btnWbClient.classList.toggle('hidden', !myPermissions.whiteboard);
                const btnWbHeader = document.getElementById('btn-whiteboard-header');
                if (btnWbHeader) btnWbHeader.classList.toggle('hidden', !myPermissions.whiteboard);

                if (!myPermissions.whiteboard && prevWb) {
                    if (whiteboardModal && !whiteboardModal.classList.contains('hidden')) {
                        whiteboardModal.classList.add('hidden');
                    }
                }

                // QuickPad Permission Handling
                const btnSpClient = document.getElementById('btn-scratchpad-client');
                if (btnSpClient) btnSpClient.classList.toggle('hidden', !myPermissions.scratchpad);
                const btnSpHeader = document.getElementById('btn-scratchpad-header');
                if (btnSpHeader) btnSpHeader.classList.toggle('hidden', !myPermissions.scratchpad);

                if (!myPermissions.scratchpad && prevSp) {
                    if (typeof closeScratchpadModal === 'function') closeScratchpadModal();
                    else if (scratchpadModal) scratchpadModal.classList.add('hidden');
                }

                // CyberBoard Permission Handling
                const btnCbClient = document.getElementById('btn-cyberboard-client');
                if (btnCbClient) btnCbClient.classList.toggle('hidden', !myPermissions.cyberboard);
                const btnCbHeader = document.getElementById('btn-cyberboard-header');
                if (btnCbHeader) btnCbHeader.classList.toggle('hidden', !myPermissions.cyberboard);

                if (!myPermissions.cyberboard && prevCb) {
                    const cbModal = document.getElementById('cyberboard-modal');
                    if (cbModal) cbModal.classList.add('hidden');
                    const cbCardM = document.getElementById('cb-card-modal');
                    if (cbCardM) cbCardM.classList.add('hidden');
                }
            } else if (data.type === 'WHITEBOARD_INVITE') {
                if (typeof myPermissions !== 'undefined') myPermissions.whiteboard = true;
                const btnWbClient = document.getElementById('btn-whiteboard-client');
                if (btnWbClient) btnWbClient.classList.remove('hidden');
                const btnWbHeader = document.getElementById('btn-whiteboard-header');
                if (btnWbHeader) btnWbHeader.classList.remove('hidden');
                showToast("🎨 Whiteboard access granted by Host!", "success");
                cyberConfirm("The Host has invited you to the Collaborative Whiteboard. Would you like to open it now?", "WHITEBOARD INVITATION").then(join => {
                    if (join && typeof openWhiteboardModal === 'function') openWhiteboardModal();
                });
            } else if (data.type === 'WHITEBOARD_REVOKED') {
                if (typeof myPermissions !== 'undefined') myPermissions.whiteboard = false;
                const btnWbClient = document.getElementById('btn-whiteboard-client');
                if (btnWbClient) btnWbClient.classList.add('hidden');
                const btnWbHeader = document.getElementById('btn-whiteboard-header');
                if (btnWbHeader) btnWbHeader.classList.add('hidden');
                if (whiteboardModal && !whiteboardModal.classList.contains('hidden')) {
                    whiteboardModal.classList.add('hidden');
                }
                showToast("Whiteboard access was revoked by Host.", "warning");
            } else if (data.type === 'SCRATCHPAD_INVITE') {
                if (typeof myPermissions !== 'undefined') myPermissions.scratchpad = true;
                const btnSpClient = document.getElementById('btn-scratchpad-client');
                if (btnSpClient) btnSpClient.classList.remove('hidden');
                const btnSpHeader = document.getElementById('btn-scratchpad-header');
                if (btnSpHeader) btnSpHeader.classList.remove('hidden');
                showToast("⚡ QuickPad access granted by Host!", "success");
                cyberConfirm("The Host has invited you to the Live QuickPad session. Would you like to open it now?", "QUICKPAD INVITATION").then(join => {
                    if (join && typeof openScratchpadModal === 'function') openScratchpadModal();
                });
            } else if (data.type === 'SCRATCHPAD_REVOKED') {
                if (typeof myPermissions !== 'undefined') myPermissions.scratchpad = false;
                const btnSpClient = document.getElementById('btn-scratchpad-client');
                if (btnSpClient) btnSpClient.classList.add('hidden');
                const btnSpHeader = document.getElementById('btn-scratchpad-header');
                if (btnSpHeader) btnSpHeader.classList.add('hidden');
                if (typeof closeScratchpadModal === 'function') closeScratchpadModal();
                else if (scratchpadModal) scratchpadModal.classList.add('hidden');
                showToast("QuickPad access was revoked by Host.", "warning");
            } else if (data.type === 'CYBERBOARD_INVITE') {
                if (typeof myPermissions !== 'undefined') myPermissions.cyberboard = true;
                const btnCbClient = document.getElementById('btn-cyberboard-client');
                if (btnCbClient) btnCbClient.classList.remove('hidden');
                const btnCbHeader = document.getElementById('btn-cyberboard-header');
                if (btnCbHeader) btnCbHeader.classList.remove('hidden');
                showToast("📋 CyberBoard access granted by Host!", "success");
                cyberConfirm("The Host has invited you to the Collaborative CyberBoard (Kanban & Data Table). Would you like to open it now?", "CYBERBOARD INVITATION").then(join => {
                    if (join && typeof openCyberboardModal === 'function') openCyberboardModal();
                });
            } else if (data.type === 'CYBERBOARD_REVOKED') {
                if (typeof myPermissions !== 'undefined') myPermissions.cyberboard = false;
                const btnCbClient = document.getElementById('btn-cyberboard-client');
                if (btnCbClient) btnCbClient.classList.add('hidden');
                const btnCbHeader = document.getElementById('btn-cyberboard-header');
                if (btnCbHeader) btnCbHeader.classList.add('hidden');
                const cbModal = document.getElementById('cyberboard-modal');
                if (cbModal) cbModal.classList.add('hidden');
                const cbCardM = document.getElementById('cb-card-modal');
                if (cbCardM) cbCardM.classList.add('hidden');
                showToast("CyberBoard access was revoked by Host.", "warning");
            } else if (data.type === 'NUCLEAR_VOTE_UPDATE') {
                if (typeof updateNuclearModalUI === 'function') {
                    updateNuclearModalUI(data.folderId, data.current, data.required);
                }
            } else if (data.type === 'NUCLEAR_UNLOCK_SUCCESS') {
                if (typeof handleNuclearUnlockSuccess === 'function') {
                    handleNuclearUnlockSuccess(data.folderId);
                }
            } else if (data.type === 'NUCLEAR_VAULT_RESET') {
                if (typeof clientUnlockedVaults !== 'undefined' && clientUnlockedVaults) {
                    delete clientUnlockedVaults[data.folderId];
                }
                if (typeof clientNuclearUnlocked !== 'undefined') clientNuclearUnlocked.delete(data.folderId);
                if (typeof activeNuclearFolderId !== 'undefined' && activeNuclearFolderId === data.folderId) {
                    const m = document.getElementById('nuclear-vote-modal');
                    if (m) m.classList.add('hidden');
                    activeNuclearFolderId = null;
                }
                renderClientExplorer();
            } else if (data.type === 'UPLOAD_COMPLETE') {
                // Let the processClientFiles loop handle the UI and final alert
            } else if (data.type === 'WHITEBOARD_DRAW') {
                if (typeof drawLine === 'function' && wbCanvas) {
                    const w = wbCanvas.width; const h = wbCanvas.height;
                    if (w > 0 && h > 0) {
                        drawLine(data.x0 * w, data.y0 * h, data.x1 * w, data.y1 * h, data.color, data.size, data.tool, false);
                    }
                }
            } else if (data.type === 'WHITEBOARD_SHAPE') {
                if (typeof commitShape === 'function' && wbCanvas) {
                    const w = wbCanvas.width; const h = wbCanvas.height;
                    if (w > 0 && h > 0) {
                        commitShape(data.shape, data.x0 * w, data.y0 * h, data.x1 * w, data.y1 * h, data.color, data.size, data.tool, false);
                    }
                }
            } else if (data.type === 'WHITEBOARD_TEXT') {
                if (typeof commitText === 'function' && wbCanvas) {
                    const w = wbCanvas.width; const h = wbCanvas.height;
                    if (w > 0 && h > 0) {
                        commitText(data.x * w, data.y * h, data.text, data.color, data.size, false);
                    }
                }
            } else if (data.type === 'WHITEBOARD_STAMP') {
                if (typeof stampImageOnWhiteboard === 'function' && wbCanvas) {
                    stampImageOnWhiteboard(data.image, data.x, data.y, data.w, data.h, false);
                }
            } else if (data.type === 'WHITEBOARD_LASER') {
                if (typeof handleLaserPoint === 'function' && wbCanvas) {
                    const w = wbCanvas.width; const h = wbCanvas.height;
                    if (w > 0 && h > 0) {
                        handleLaserPoint(data.x * w, data.y * h, data.color, data.peerName || 'Host');
                    }
                }
            } else if (data.type === 'WHITEBOARD_THEME') {
                if (typeof setWbTheme === 'function') {
                    setWbTheme(data.theme, false);
                }
            } else if (data.type === 'WHITEBOARD_CLEAR') {
                if (typeof clearWhiteboard === 'function') {
                    clearWhiteboard(false);
                } else if (wbCtx && wbCanvas) {
                    wbCtx.clearRect(0, 0, wbCanvas.width, wbCanvas.height);
                }
            } else if (data.type === 'SCREEN_SHARE_STARTED') {
                showToast(`🖥️ ${data.sharerName || 'Peer'} started screen sharing`, 'info');
            } else if (data.type === 'SCREEN_SHARE_STOPPED') {
                if (typeof closeScreenShareViewer === 'function') closeScreenShareViewer();
                showToast("Screen stream ended by presenter.", "info");
            } else if (data.type === 'TEXT_EDIT_SYNC') {
                if (currentEditorFileId === data.fileId && !editorModal.classList.contains('hidden')) {
                    const selStart = editorTextarea.selectionStart;
                    editorTextarea.value = data.text;
                    editorTextarea.setSelectionRange(selStart, selStart);
                    editorTextarea.style.borderColor = 'var(--neon-blue)';
                    setTimeout(() => editorTextarea.style.borderColor = 'var(--border-color)', 500);
                }
            } else if (data.type === 'INTERCOM_LIST') {
                data.users.forEach(id => {
                    if (id !== peer.id && inIntercom) {
                        const call = peer.call(id, localAudioStream, { metadata: { type: 'INTERCOM' } });
                        call.on('stream', (remoteStream) => playAudioStream(remoteStream, id));
                        call.on('close', () => cleanupAudio(id));
                        activeCalls[id] = call;
                    }
                });
            } else if (data.type === 'WHITEBOARD_SYNC') {
                if (data.theme && typeof setWbTheme === 'function') {
                    setWbTheme(data.theme, false);
                }
                const safeWbImg = data.image ? sanitizeWhiteboardImageUrl(data.image) : null;
                if (wbCtx && safeWbImg) {
                    if (typeof initWbCanvasResolution === 'function') initWbCanvasResolution();
                    const img = new Image();
                    img.onload = () => {
                        wbCtx.clearRect(0, 0, wbCanvas.width, wbCanvas.height);
                        wbCtx.imageSmoothingEnabled = true;
                        wbCtx.imageSmoothingQuality = 'high';
                        wbCtx.drawImage(img, 0, 0, wbCanvas.width, wbCanvas.height);
                        wbUndoStack = [wbCanvas.toDataURL()];
                        wbRedoStack = [];
                    };
                    img.src = safeWbImg;
                }
            } else if (data.type === 'WHITEBOARD_DENIED') {
                if (whiteboardModal && !whiteboardModal.classList.contains('hidden')) {
                    whiteboardModal.classList.add('hidden');
                }
                showToast("Host has not granted whiteboard permission.", "warning");
            } else if (data.type === 'SCRATCHPAD_DENIED') {
                if (typeof closeScratchpadModal === 'function') closeScratchpadModal();
                else if (scratchpadModal) scratchpadModal.classList.add('hidden');
                showToast("Host has not granted QuickPad permission.", "warning");
            } else if (data.type === 'PAD_FULL_SYNC') {
                if (data.files && Array.isArray(data.files) && data.files.length > 0) {
                    const cleanFiles = data.files.map(sanitizePadFile).filter(Boolean);
                    if (cleanFiles.length === 0) return;
                    nativePadState.files = cleanFiles;
                    const keepExistingTab = nativePadState.activeFileId && cleanFiles.some(f => f.id === nativePadState.activeFileId);
                    nativePadState.activeFileId = keepExistingTab ? nativePadState.activeFileId : (data.activeFileId || cleanFiles[0].id);
                    nativePadState.isLocked = !!data.isLocked;
                    if (data.presenceMap && typeof data.presenceMap === 'object') {
                        const localNow = Date.now();
                        padPeerPresence = {};
                        Object.entries(data.presenceMap).forEach(([pid, p]) => {
                            if (!p || (peer && pid === peer.id) || pid === 'guest') return;
                            padPeerPresence[pid] = Object.assign({}, p, { lastSeen: localNow });
                        });
                    }
                    const active = (typeof getActivePadFile === 'function') ? getActivePadFile() : cleanFiles[0];
                    if (padEditor && active) {
                        padEditor.value = active.content || '';
                        padEditor.readOnly = nativePadState.isLocked;
                    }
                    if (typeof updatePadLockUI === 'function') updatePadLockUI();
                    if (typeof renderPadTabs === 'function') renderPadTabs();
                    if (typeof updatePadLineNumbers === 'function') updatePadLineNumbers();
                    if (typeof updatePadStats === 'function') updatePadStats();
                    if (typeof padPreviewMode !== 'undefined' && padPreviewMode && typeof renderPadPreview === 'function') renderPadPreview();
                    if (typeof updatePadPresenceUI === 'function') updatePadPresenceUI();
                }
            } else if (data.type === 'PAD_PRESENCE') {
                if (data.peerId && typeof padPeerPresence !== 'undefined') {
                    if (data.inPad) {
                        padPeerPresence[data.peerId] = {
                            name: data.name || 'Host',
                            color: data.color || 'var(--neon-purple)',
                            activeFileId: data.activeFileId || 'f_main',
                            inPad: true,
                            isHost: data.peerId === 'host' || (hostConnection && data.peerId === hostConnection.peer),
                            lastSeen: Date.now()
                        };
                    } else {
                        delete padPeerPresence[data.peerId];
                        if (typeof removePeerCursor === 'function') removePeerCursor(data.peerId);
                    }
                    if (typeof updatePadPresenceUI === 'function') updatePadPresenceUI();
                }
            } else if (data.type === 'PAD_HEARTBEAT') {
                if (data.peerId && typeof padPeerPresence !== 'undefined' && padPeerPresence[data.peerId]) {
                    padPeerPresence[data.peerId].lastSeen = Date.now();
                    if (data.activeFileId) padPeerPresence[data.peerId].activeFileId = data.activeFileId;
                    if (typeof updatePadPresenceUI === 'function') updatePadPresenceUI();
                }
            } else if (data.type === 'PAD_EDIT') {
                if (typeof applyRemotePadEdit === 'function') applyRemotePadEdit(data);
            } else if (data.type === 'PAD_CURSOR') {
                if (data.peerId && typeof padPeerCursors !== 'undefined') {
                    padPeerCursors[data.peerId] = {
                        pos: data.pos,
                        selEnd: data.selEnd,
                        fileId: data.fileId,
                        name: data.name,
                        color: data.color
                    };
                    if (typeof getActivePadFile === 'function' && getActivePadFile().id === data.fileId && typeof renderPeerCursor === 'function') {
                        renderPeerCursor(data.peerId, data.pos, data.name, data.color);
                    } else if (typeof removePeerCursor === 'function') {
                        removePeerCursor(data.peerId);
                    }
                }
            } else if (data.type === 'PAD_TAB_CREATE') {
                const safePadFile = sanitizePadFile(data.file);
                if (safePadFile && typeof nativePadState !== 'undefined' && !nativePadState.files.some(f => f.id === safePadFile.id)) {
                    nativePadState.files.push(safePadFile);
                    if (typeof renderPadTabs === 'function') renderPadTabs();
                }
            } else if (data.type === 'PAD_TAB_RENAME') {
                if (typeof renamePadTab === 'function') renamePadTab(data.fileId, data.name, false);
            } else if (data.type === 'PAD_TAB_DELETE') {
                if (typeof deletePadTab === 'function') deletePadTab(data.fileId, false);
            } else if (data.type === 'PAD_LOCK_TOGGLE') {
                if (typeof nativePadState !== 'undefined') {
                    nativePadState.isLocked = !!data.isLocked;
                    if (padEditor) padEditor.readOnly = nativePadState.isLocked;
                    if (typeof updatePadLockUI === 'function') updatePadLockUI();
                    showToast(nativePadState.isLocked ? "🔒 Host locked QuickPad (read-only)." : "🔓 QuickPad unlocked by Host.", "info");
                }
            } else if (data.type === 'PAD_RESET') {
                if (typeof nativePadState !== 'undefined') {
                    nativePadState.files = [{ id: 'f_main', name: 'main.txt', content: '', rev: 0 }];
                    nativePadState.activeFileId = 'f_main';
                    if (padEditor) padEditor.value = '';
                    if (typeof renderPadTabs === 'function') renderPadTabs();
                    if (typeof updatePadLineNumbers === 'function') updatePadLineNumbers();
                    if (typeof updatePadStats === 'function') updatePadStats();
                    if (typeof padPreviewMode !== 'undefined' && padPreviewMode && typeof renderPadPreview === 'function') renderPadPreview();
                    showToast("✨ Host reset the QuickPad workspace.", "info");
                }
            } else if (data.type === 'PAD_PEERS_UPDATE') {
                if (data.presenceMap && typeof data.presenceMap === 'object' && typeof padPeerPresence !== 'undefined') {
                    const localNow = Date.now();
                    padPeerPresence = {};
                    Object.entries(data.presenceMap).forEach(([pid, p]) => {
                        if (!p || (peer && pid === peer.id) || pid === 'guest') return;
                        padPeerPresence[pid] = Object.assign({}, p, { lastSeen: localNow });
                    });
                    if (typeof updatePadPresenceUI === 'function') updatePadPresenceUI();
                }
            } else if (data.type === 'SCRATCHPAD_CLOSED') {
                if (typeof closeScratchpadModal === 'function') closeScratchpadModal();
                else if (scratchpadModal) scratchpadModal.classList.add('hidden');
                showToast("QuickPad session was closed by the Host.", "info");
            } else if (data.type === 'PAD_CODE_OUTPUT') {
                if (typeof handleRemotePadCodeOutput === 'function') handleRemotePadCodeOutput(data);
            } else if (data.type === 'WATCH_PARTY_START' || data.type === 'WATCH_PARTY_SYNC' || data.type === 'WATCH_PARTY_REACT') {
                if (typeof handleIncomingWatchPartyMessage === 'function') {
                    handleIncomingWatchPartyMessage(data, hostConnection);
                }
            } else if (data.type === 'CYBERBOARD_DENIED') {
                const cbModal = document.getElementById('cyberboard-modal');
                if (cbModal) cbModal.classList.add('hidden');
                const cbCardM = document.getElementById('cb-card-modal');
                if (cbCardM) cbCardM.classList.add('hidden');
                showToast("Host has not granted CyberBoard permission.", "warning");
            } else if (data.type === 'CYBERBOARD_SYNC' || data.type === 'CYBERBOARD_UPDATE') {
                if (typeof handleRemoteCyberboardUpdate === 'function') {
                    handleRemoteCyberboardUpdate(data);
                }
            } else if (data.type === 'CYBERBOARD_CLOSED') {
                const cbModal = document.getElementById('cyberboard-modal');
                if (cbModal) cbModal.classList.add('hidden');
                const cbCardM = document.getElementById('cb-card-modal');
                if (cbCardM) cbCardM.classList.add('hidden');
                showToast("CyberBoard session was closed by the Host.", "info");
            } else if (data.type === 'NETWORK_MAP') {
                const map = data.peers || [];
                map.forEach(peerId => {
                    if (peerId !== peer.id && !swarmConnections.find(c => c.peer === peerId) && !pendingSwarmPeers.has(peerId)) {
                        // Deterministic initiator: only connect if my peer.id is alphabetically less than peerId
                        if (peer.id < peerId) {
                            pendingSwarmPeers.add(peerId);
                            const conn = peer.connect(peerId, { reliable: true });
                            setupSwarmPeerConnection(conn);
                        }
                    }
                });
            } else if (data.type === 'KICK') {
                if (peer && !peer.destroyed) {
                    try { peer.destroy(); } catch(e) {}
                }
                alert("You have been disconnected from the session by the host.");
                window.location.href = window.location.origin + window.location.pathname;
            } else if (data.type === 'PEER_LIST') {
                activePeers = {};
                const peerEntries = Array.isArray(data.peers) ? data.peers : [];
                peerEntries.forEach(p => {
                    if (!p || !p.id) return;
                    activePeers[p.id] = {
                        id: p.id,
                        alias: String(p.alias || 'Guest').slice(0, 80),
                        color: sanitizeCssColor(p.color || '#00f0ff'),
                        avatar: sanitizeAvatarUrl(p.avatar)
                    };
                });
                if (data.host && typeof data.host === 'object') {
                    window.hostPeerInfo = {
                        id: data.host.id,
                        alias: String(data.host.alias || data.host.name || 'HOST').slice(0, 80),
                        color: sanitizeCssColor(data.host.color || '#39ff14'),
                        avatar: sanitizeAvatarUrl(data.host.avatar)
                    };
                }
                // A peer removed by the host must not keep an already-open direct
                // swarm channel. Close it now; per-request checks also revalidate.
                const authorizedIds = new Set(Object.keys(activePeers));
                swarmConnections.forEach(c => {
                    if (!authorizedIds.has(c.peer)) {
                        c._swarmAuthorized = false;
                        try { c.close(); } catch(e) {}
                    }
                });
                swarmConnections = swarmConnections.filter(c => authorizedIds.has(c.peer));
                if (typeof swarmBitfields !== 'undefined') {
                    const hostPeerId = hostConnection ? hostConnection.peer : null;
                    const myPeerId = peer ? peer.id : null;
                    for (const key of Array.from(swarmBitfields.keys())) {
                        const sepIdx = key.indexOf(':');
                        if (sepIdx === -1) continue;
                        const pid = key.slice(0, sepIdx);
                        if (pid !== hostPeerId && pid !== 'host' && pid !== myPeerId && !authorizedIds.has(pid)) {
                            swarmBitfields.delete(key);
                        }
                    }
                }
            } else if (data.type === 'WHISPER') {
                handleWhisper(data);
            } else if (data.type === 'CHAT_MSG') {
                if (typeof myPermissions !== 'undefined' && myPermissions && myPermissions.chat === false) return;
                appendChatMessage(data.sender, data.text, data.sender === 'System' ? 'system' : 'other', data.color);
            } else if (data.type === 'FILE_ADDED_TOAST') {
                showToast(`New file: ${data.filename}`);
            } else if (data.type === 'JUKEBOX_PLAY') {
                if (data.fileId && (typeof currentJukeboxFileId === 'undefined' || currentJukeboxFileId !== data.fileId || !jukeboxPlayer.src)) {
                    if (typeof startGuestJukeboxTrack === 'function') startGuestJukeboxTrack(data.fileId, data.time || 0);
                } else if (jukeboxPlayer) {
                    if (typeof data.time === 'number' && Math.abs(jukeboxPlayer.currentTime - data.time) > 1.5) {
                        jukeboxPlayer.currentTime = data.time;
                    }
                    jukeboxPlayer.play().catch(e => console.warn("Jukebox auto-play error:", e));
                    if (btnJukePlay) btnJukePlay.classList.add('hidden');
                    if (btnJukePause) btnJukePause.classList.remove('hidden');
                }
            } else if (data.type === 'JUKEBOX_PAUSE') {
                if (jukeboxPlayer) {
                    if (typeof data.time === 'number') jukeboxPlayer.currentTime = data.time;
                    jukeboxPlayer.pause();
                    if (btnJukePause) btnJukePause.classList.add('hidden');
                    if (btnJukePlay) btnJukePlay.classList.remove('hidden');
                }
            } else if (data.type === 'JUKEBOX_SYNC') {
                if (data.fileId && (typeof currentJukeboxFileId === 'undefined' || currentJukeboxFileId !== data.fileId || !jukeboxPlayer.src)) {
                    if (typeof startGuestJukeboxTrack === 'function') startGuestJukeboxTrack(data.fileId, data.time || 0);
                } else if (jukeboxPlayer && typeof data.time === 'number') {
                    if (Math.abs(jukeboxPlayer.currentTime - data.time) > 1.5) {
                        jukeboxPlayer.currentTime = data.time;
                    }
                }
            } else if (data.type === 'NATIVE_VAULT_AUTH_SUCCESS') {
                clientUnlockedVaults[data.folderId] = true;
                autoEnterFolderId = data.folderId;
                if (guestOtpEntryModal) guestOtpEntryModal.classList.add('hidden');
                let enteredNativeVault = false;
                if (clientVFS && clientVFS.children) {
                    const found = clientVFS.children.find(c => c.id === data.folderId);
                    if (found) {
                        navigateClientExplorer(found);
                        enteredNativeVault = true;
                    }
                }
                myPermissions.nativeVaultWrite = data.permission === 'write';
                if (btnUploadFilesClient) btnUploadFilesClient.classList.toggle('hidden', !(myPermissions.upload || myPermissions.nativeVaultWrite));
                if (!enteredNativeVault) renderClientExplorer();
            } else if (data.type === 'NATIVE_VAULT_AUTH_FAIL') {
                cyberAlert("Incorrect Native Vault PIN.", "AUTH ERROR", true);
            } else if (data.type === 'NATIVE_VAULT_ACCESS_DENIED') {
                cyberAlert("The Host denied your request to access the Native Vault.", "ACCESS DENIED", true);
                guestOtpEntryModal.classList.add('hidden');
            } else if (data.type === 'FOLDER_AUTH_SUCCESS') {
                const unlockedFolderId = data.folderId || activeAuthFolderId;
                if (unlockedFolderId) {
                    const rawPass = folderPasswordInput ? folderPasswordInput.value : '';
                    if (typeof clientUnlockedVaults !== 'undefined') {
                        clientUnlockedVaults[unlockedFolderId] = rawPass || true;
                    }
                    autoEnterFolderId = unlockedFolderId;
                }
                activeAuthFolderId = null;
                if (folderPasswordModal) folderPasswordModal.classList.add('hidden');
                if (folderPasswordError) folderPasswordError.classList.add('hidden');
                if (folderPasswordInput) folderPasswordInput.value = '';
                showToast("Folder access granted");
                // The updated TREE will arrive next and we can navigate in
            } else if (data.type === 'FOLDER_AUTH_FAIL') {
                if (folderPasswordError) {
                    folderPasswordError.textContent = 'Access Denied: Invalid Password';
                    folderPasswordError.classList.remove('hidden');
                }
                if (folderPasswordInput) {
                    folderPasswordInput.value = '';
                    folderPasswordInput.focus();
                }
                showToast("Access Denied: Invalid Password");
            } else if (data.type === 'BURN_NOTICE') {
                isBurnSequenceActive = true;
                playBurnAlarm();
                startBurnCountdown(data.seconds);
            } else if (data.type === 'HONEYPOT_LOCKDOWN') {
                if (folderPasswordModal) folderPasswordModal.classList.add('hidden');
                if (vaultPasswordModal) vaultPasswordModal.classList.add('hidden');
                document.getElementById('lockdown-overlay').classList.remove('hidden');
            } else if (data.type === 'SWARM_PURGE_FILE') {
                if (Array.isArray(data.fileIds)) {
                    purgeSwarmCacheForFileIds(data.fileIds);
                    data.fileIds.forEach(fid => {
                        if (activeSwarmDownloads && activeSwarmDownloads.has(fid)) {
                            try { activeSwarmDownloads.get(fid).abort(); } catch (e) {}
                            activeSwarmDownloads.delete(fid);
                            failTransfer(fid, 'BURNED');
                        }
                        if ((activeMediaStreamDownloader && activeMediaStreamDownloader.fileId === fid) || (typeof currentMediaNodeMeta !== 'undefined' && currentMediaNodeMeta && currentMediaNodeMeta.id === fid)) {
                            if (activeMediaStreamDownloader && activeMediaStreamDownloader.fileId === fid) {
                                try { activeMediaStreamDownloader.abort(); } catch (e) {}
                                activeMediaStreamDownloader = null;
                            }
                            revokeActiveMediaModalUrls();
                            if (typeof currentMediaNodeMeta !== 'undefined') currentMediaNodeMeta = null;
                            if (mediaModal) mediaModal.classList.add('hidden');
                            if (mediaContainer) mediaContainer.innerHTML = '';
                        }
                        if (activePreviewFileId === fid && previewModal) {
                            activePreviewFileId = null;
                            if (btnDownloadDirect && btnDownloadDirect.href && btnDownloadDirect.href.startsWith('blob:')) {
                                try { URL.revokeObjectURL(btnDownloadDirect.href); } catch (e) {}
                                btnDownloadDirect.removeAttribute('href');
                            }
                            previewModal.classList.add('hidden');
                        }
                        if (currentEditorFileId === fid && editorModal) {
                            currentEditorFileId = null;
                            if (editorTextarea) editorTextarea.value = '';
                            editorModal.classList.add('hidden');
                        }
                        if (activeBurnModalTargetId === fid && burnProtocolModal) {
                            closeBurnProtocolModal();
                        }
                        if (incomingTransfers && incomingTransfers[fid]) {
                            delete incomingTransfers[fid];
                        }
                        if (typeof clientSelectedNodes !== 'undefined' && clientSelectedNodes) {
                            clientSelectedNodes.delete(fid);
                        }
                    });
                    if (typeof updateBatchBar === 'function') updateBatchBar();
                }
                if (data.nodeName) {
                    showToast(`🔥 "${data.nodeName}" self-destructed (${data.reason || 'Burn Protocol'}).`);
                }
            } else if (data.type === 'SERVER_BURNED') {
                isServerBurned = true;
                if (burnTimerInterval) {
                    clearInterval(burnTimerInterval);
                    burnTimerInterval = null;
                }
                if (burnOverlay) burnOverlay.style.display = 'none';
                triggerBurnSequence();
            }
        });
        
        hostConnection.on('close', () => {
            if (clientConnectionTimeout) {
                clearTimeout(clientConnectionTimeout);
                clientConnectionTimeout = null;
            }
            if (typeof peerEcdhSharedKeys !== 'undefined' && hostConnection && hostConnection.peer) {
                peerEcdhSharedKeys.delete(hostConnection.peer);
                if (typeof peerEcdhPublicKeys !== 'undefined') peerEcdhPublicKeys.delete(hostConnection.peer);
                if (typeof e2eeCapablePeers !== 'undefined') e2eeCapablePeers.delete(hostConnection.peer);
            }
            if (isServerBurned || isBurnSequenceActive) {
                triggerBurnSequence();
                return;
            }
            closeGuestSessionModalsForLock();
            revokeGuestSessionAccess();
            clientVFS = null;
            clientCurrentDir = null;
            clientUnlockedVaults = {};
            clientNuclearUnlocked = new Set();
            clientSelectedNodes.clear();
            if (typeof updateBatchBar === 'function') updateBatchBar();
            refreshE2eeBadge();
            updateStatus('HOST DISCONNECTED', 'offline');
            showGuestView();
        });
    });
    }

    setupClientPeer();

    if (window._clientListenersInitialized) return;
    window._clientListenersInitialized = true;

    const btnSwitchToHost = document.getElementById('btn-switch-to-host');
    if (btnSwitchToHost) {
        btnSwitchToHost.addEventListener('click', () => {
            window.location.href = window.location.origin + window.location.pathname;
        });
    }
    
    if (btnSubmitFolderPassword) {
        btnSubmitFolderPassword.addEventListener('click', () => {
            const pwd = folderPasswordInput ? folderPasswordInput.value : '';
            if (!pwd) {
                if (folderPasswordError) {
                    folderPasswordError.textContent = 'Password is required';
                    folderPasswordError.classList.remove('hidden');
                }
                return;
            }
            if (hostConnection && hostConnection.open && activeAuthFolderId) {
                if (folderPasswordError) folderPasswordError.classList.add('hidden');
                hostConnection.send({ type: 'FOLDER_AUTH_ATTEMPT', folderId: activeAuthFolderId, password: pwd });
            }
        });
    }

    const closeFolderPasswordModal = () => {
        if (folderPasswordModal) folderPasswordModal.classList.add('hidden');
        if (folderPasswordError) folderPasswordError.classList.add('hidden');
        if (folderPasswordInput) folderPasswordInput.value = '';
        activeAuthFolderId = null;
    };

    if (btnCancelFolderPassword) {
        btnCancelFolderPassword.addEventListener('click', closeFolderPasswordModal);
    }
    if (btnCloseFolderPasswordTop) {
        btnCloseFolderPasswordTop.addEventListener('click', closeFolderPasswordModal);
    }
    if (folderPasswordInput) {
        folderPasswordInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                if (btnSubmitFolderPassword) btnSubmitFolderPassword.click();
            }
        });
    }

    btnSubmitPassword.addEventListener('click', () => {
        const pwd = clientPasswordInput.value;
        if (pwd && hostConnection && hostConnection.open) {
            hostConnection.send({ type: 'AUTH_ATTEMPT', password: pwd });
        }
    });

    if (clientPasswordInput) {
        clientPasswordInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                btnSubmitPassword.click();
            }
        });
    }
    
    if(btnUploadFilesClient) btnUploadFilesClient.addEventListener("click", () => clientFileInput.click());
    if(btnUploadFolderClient) btnUploadFolderClient.addEventListener("click", () => clientFolderInput.click());
    
    if(clientFileInput) clientFileInput.addEventListener("change", (e) => processClientFiles(Array.from(e.target.files)));
    if(clientFolderInput) clientFolderInput.addEventListener("change", (e) => processClientFiles(Array.from(e.target.files)));
    
    btnDownloadAllClient.addEventListener('click', () => {
        if (hostConnection && hostConnection.open) {
            clientDownloading.classList.remove('hidden');
            downloadFilename.textContent = 'local-cast-backup.zip (Zipping on Host...)';
            hostConnection.send({ type: 'REQUEST_ZIP_ALL' });
        }
    });
    
}

async function processClientFiles(files) {
    if (!files.length || !hostConnection || !hostConnection.open) return;
    const btnUploadFilesClient = document.getElementById('btn-upload-files-client');
    const canUpload = (typeof myPermissions === 'undefined' || !myPermissions)
        ? true
        : !!(myPermissions.upload || myPermissions.nativeVaultWrite);
    if (!canUpload || (btnUploadFilesClient && btnUploadFilesClient.classList.contains('hidden'))) {
        await cyberAlert("The host has disabled guest uploads.", "PERMISSION RESTRICTED", true);
        return;
    }
    
    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        downloadFilename.textContent = `Uploading ${file.name} (${i + 1}/${files.length})`;
        document.getElementById("client-progress-text").textContent = "Starting...";
        const thumbnailData = await generateThumbnail(file);
        const extraData = { targetFolderId: clientCurrentDir ? clientCurrentDir.id : 'root', path: file.webkitRelativePath || '', thumbnail: thumbnailData };
        await sendFileInChunks(hostConnection, "upload_" + Date.now() + "_" + i, file, file.name, file.type, "CLIENT_UPLOAD_CHUNK", extraData);
    }
    if (clientFileInput) clientFileInput.value = '';
    if (clientFolderInput) clientFolderInput.value = '';
    // Upload complete
}

if (btnDownloadMedia) {
    btnDownloadMedia.addEventListener('click', () => {
        if (typeof isHost !== 'undefined' && isHost && typeof currentMediaNodeMeta !== 'undefined' && currentMediaNodeMeta && currentMediaNodeMeta.id) {
            const targetId = currentMediaNodeMeta.id;
            const node = vfs.findNode(targetId);
            if (node && ((window.LocalCastVault && window.LocalCastVault.isNodeBurnProtected(node)) || node.isBurn || node.burnMaxDownloads || node.burnExpiresAt)) {
                // Defer slightly so the browser initiates the anchor blob download before burn purge updates VFS
                setTimeout(() => {
                    consumeBurnNodeOnHost(targetId);
                }, 120);
            }
        }
    });
}

if (btnCloseMedia) {
    btnCloseMedia.addEventListener('click', () => {
        if (activeMediaStreamDownloader) {
            activeMediaStreamDownloader.abort();
            activeMediaStreamDownloader = null;
        }
        if (typeof setWatchPartyUIActive === 'function') {
            setWatchPartyUIActive(false);
        }
        if (typeof watchPartyFileId !== 'undefined') {
            watchPartyFileId = null;
        }
        const activeMediaEl = mediaContainer ? mediaContainer.querySelector('video, audio, img, iframe') : null;
        if (activeMediaEl && activeMediaEl.src && activeMediaEl.src.startsWith('blob:')) {
            try { URL.revokeObjectURL(activeMediaEl.src); } catch (e) {}
        }
        if (btnWatchPartyToggle) btnWatchPartyToggle.classList.remove('hidden');
        if (btnDownloadMedia) btnDownloadMedia.textContent = 'DOWNLOAD FILE';
        if (btnDownloadMedia && btnDownloadMedia.href && btnDownloadMedia.href.startsWith('blob:')) {
            try { URL.revokeObjectURL(btnDownloadMedia.href); } catch (e) {}
            btnDownloadMedia.removeAttribute('href');
        }
        mediaModal.classList.add('hidden');
        mediaContainer.innerHTML = ''; // Stop playback
        const bufferContainer = document.getElementById('stream-buffer-container');
        if (bufferContainer) bufferContainer.classList.add('hidden');
    });
}

btnClosePreview.addEventListener('click', () => {
    activePreviewFileId = null;
    previewModal.classList.add('hidden');
    btnDownloadDirect.classList.add('hidden');
    btnDownloadDirect.style.display = "none";
    if(btnStreamDirect) { btnStreamDirect.classList.add('hidden'); btnStreamDirect.style.display = 'none'; }
    btnRequestFile.classList.remove("hidden");
    document.getElementById("preview-loader-container").classList.add("hidden");
    document.getElementById("preview-icon").innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 80px; height: 80px; color: var(--neon-blue);"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>`;
    if (btnDownloadDirect.href && btnDownloadDirect.href.startsWith('blob:')) {
        URL.revokeObjectURL(btnDownloadDirect.href);
    }
    btnDownloadDirect.removeAttribute('href');
});

btnRequestFile.addEventListener('click', async () => {
    if (activePreviewFileId) {
        btnRequestFile.classList.add("hidden");
        const loaderContainer = document.getElementById("preview-loader-container");
        if (loaderContainer) loaderContainer.classList.remove("hidden");

        const cachedMeta = await getCachedTransferMeta(activePreviewFileId);
        if (cachedMeta && cachedMeta.receivedIndices && cachedMeta.receivedIndices.length > 0 && cachedMeta.receivedIndices.length < cachedMeta.totalChunks) {
            showToast(`Resuming transfer: ${cachedMeta.receivedIndices.length}/${cachedMeta.totalChunks} chunks in cache`);
        }

        startSwarmDownload(activePreviewFileId);
    }
});


function openGuestNativeVaultOtpModal(folderId) {
    if (!hostConnection || !hostConnection.open || !guestOtpEntryModal || !btnSubmitGuestOtp || !btnCloseGuestOtp) return;
    hostConnection.send({ type: 'REQUEST_NATIVE_VAULT_ACCESS' });
    guestOtpEntryModal.classList.remove('hidden');
    if (guestOtpInput) guestOtpInput.value = '';
    if (window._activeGuestOtpSubmit) btnSubmitGuestOtp.removeEventListener('click', window._activeGuestOtpSubmit);
    if (window._activeGuestOtpClose) btnCloseGuestOtp.removeEventListener('click', window._activeGuestOtpClose);

    const cleanup = () => {
        guestOtpEntryModal.classList.add('hidden');
        btnSubmitGuestOtp.removeEventListener('click', handleGuestOtpSubmit);
        btnCloseGuestOtp.removeEventListener('click', handleGuestOtpClose);
        window._activeGuestOtpSubmit = null;
        window._activeGuestOtpClose = null;
    };
    const handleGuestOtpSubmit = () => {
        const pin = guestOtpInput ? guestOtpInput.value : '';
        if (!pin) return;
        if (hostConnection && hostConnection.open) {
            hostConnection.send({ type: 'SUBMIT_NATIVE_VAULT_OTP', pin, folderId });
        }
        cleanup();
    };
    const handleGuestOtpClose = () => cleanup();
    window._activeGuestOtpSubmit = handleGuestOtpSubmit;
    window._activeGuestOtpClose = handleGuestOtpClose;
    btnSubmitGuestOtp.addEventListener('click', handleGuestOtpSubmit);
    btnCloseGuestOtp.addEventListener('click', handleGuestOtpClose);
}

async function triggerDownload(fileData, name, mime, fileId = null) {
    if (name === 'local-cast-backup.zip') {
        clientDownloading.classList.add('hidden');
        const url = URL.createObjectURL(fileData);
        const a = document.createElement('a');
        a.href = url; a.download = name; document.body.appendChild(a); a.click();
        setTimeout(() => { if (a.parentNode) document.body.removeChild(a); URL.revokeObjectURL(url); }, 10000);
    } else {
        const loaderContainer = document.getElementById('preview-loader-container');
        if (loaderContainer) loaderContainer.classList.add('hidden');

        if (activePreviewFileId === null || (previewModal && previewModal.classList.contains('hidden')) || (fileId && activePreviewFileId !== fileId)) {
            const url = URL.createObjectURL(fileData);
            const a = document.createElement('a');
            a.href = url; a.download = name; document.body.appendChild(a); a.click();
            setTimeout(() => { if (a.parentNode) document.body.removeChild(a); URL.revokeObjectURL(url); }, 10000);
            
            // Check for BURN-AFTER-DOWNLOAD (file or ancestor folder)
            if (fileId && hostConnection && hostConnection.open) {
                if (hasBurnPolicyInLineage(clientVFS, fileId)) {
                    hostConnection.send({ type: 'BURN_CONSUMED', fileId: fileId });
                }
            }
            return;
        }
        
        // If preview mode
        if (fileId && hostConnection && hostConnection.open) {
            if (hasBurnPolicyInLineage(clientVFS, fileId)) {
                hostConnection.send({ type: 'BURN_CONSUMED', fileId: fileId });
            }
        }
        
        const lowerName = name.toLowerCase();
        const isPdf = isPdfFile(name, mime);
        const isMedia = (mime && (mime.startsWith('video/') || mime.startsWith('audio/') || mime.startsWith('image/'))) || 
                        lowerName.endsWith('.mp4') || lowerName.endsWith('.webm') || lowerName.endsWith('.ogg') ||
                        lowerName.endsWith('.mp3') || lowerName.endsWith('.wav') ||
                        lowerName.endsWith('.png') || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg') || lowerName.endsWith('.gif');
        const isText = lowerName.endsWith('.txt') || lowerName.endsWith('.md');
        
        if (btnDownloadDirect && btnDownloadDirect.href && btnDownloadDirect.href.startsWith('blob:')) {
            try { URL.revokeObjectURL(btnDownloadDirect.href); } catch (e) {}
        }
        if (isPdf) {
            const safeDownloadBlob = new Blob([fileData], { type: 'application/pdf' });
            const url = URL.createObjectURL(safeDownloadBlob);
            btnDownloadDirect.href = url;
            btnDownloadDirect.download = name;
            btnDownloadDirect.classList.remove('hidden');
            btnDownloadDirect.style.display = "block";
            if (btnStreamDirect) {
                btnStreamDirect.classList.remove('hidden');
                btnStreamDirect.style.display = "block";
                btnStreamDirect.textContent = "📄 OPEN PDF VIEWER";
                btnStreamDirect.onclick = async () => {
                    const viewerUrl = await createSafePdfBlobUrl(fileData);
                    if (!viewerUrl) {
                        await cyberAlert("Blocked inline preview: file does not have a valid PDF header. Use Direct Download if you trust this file.", "PDF PREVIEW BLOCKED", true);
                        return;
                    }
                    if (btnDownloadDirect && btnDownloadDirect.href && btnDownloadDirect.href.startsWith('blob:')) {
                        try { URL.revokeObjectURL(btnDownloadDirect.href); } catch (e) {}
                        btnDownloadDirect.removeAttribute('href');
                    }
                    previewModal.classList.add('hidden');
                    activePreviewFileId = null;
                    openPdfInMediaModal(viewerUrl, name);
                    if (typeof currentMediaNodeMeta !== 'undefined') {
                        currentMediaNodeMeta = { id: fileId, name, mime: 'application/pdf', size: fileData.size || 0 };
                    }
                };
            }
        } else if (isMedia) {
            const url = URL.createObjectURL(fileData);
            btnDownloadDirect.href = url;
            btnDownloadDirect.download = name;
            btnDownloadDirect.classList.remove('hidden');
            btnDownloadDirect.style.display = "block";
            btnStreamDirect.classList.remove('hidden');
            btnStreamDirect.style.display = "block";
            btnStreamDirect.textContent = "STREAM MEDIA";
            btnStreamDirect.onclick = () => {
                if (btnDownloadDirect && btnDownloadDirect.href && btnDownloadDirect.href.startsWith('blob:')) {
                    try { URL.revokeObjectURL(btnDownloadDirect.href); } catch (e) {}
                    btnDownloadDirect.removeAttribute('href');
                }
                revokeActiveMediaModalUrls();
                previewModal.classList.add('hidden');
                activePreviewFileId = null;
                const bufferContainer = document.getElementById('stream-buffer-container');
                if (bufferContainer) bufferContainer.classList.add('hidden');
                const mediaUrl = URL.createObjectURL(fileData);
                const isImg = (mime && mime.startsWith('image/')) || lowerName.endsWith('.png') || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg') || lowerName.endsWith('.gif');
                if (btnWatchPartyToggle) btnWatchPartyToggle.classList.toggle('hidden', !!isImg);
                if (typeof currentMediaNodeMeta !== 'undefined') {
                    currentMediaNodeMeta = { id: fileId, name, mime: mime || (isImg ? 'image/png' : 'video/mp4'), size: fileData.size || 0 };
                }
                mediaModal.classList.remove('hidden');
                mediaTitle.innerText = name;
                mediaContainer.innerHTML = '';
                if (btnDownloadMedia) {
                    btnDownloadMedia.href = mediaUrl;
                    btnDownloadMedia.download = name;
                    btnDownloadMedia.style.display = "block";
                    btnDownloadMedia.textContent = 'DOWNLOAD FILE';
                }
                if ((mime && mime.startsWith('video/')) || lowerName.endsWith('.mp4') || lowerName.endsWith('.webm') || lowerName.endsWith('.ogg')) {
                    mediaContainer.innerHTML = `<video id="active-stream-media" src="${mediaUrl}" controls autoplay playsinline style="width:100%; max-height:70vh; display:block;"></video>`;
                } else if ((mime && mime.startsWith('audio/')) || lowerName.endsWith('.mp3') || lowerName.endsWith('.wav')) {
                    mediaContainer.innerHTML = `<audio id="active-stream-media" src="${mediaUrl}" controls autoplay style="width:100%; margin: 2rem 0;"></audio>`;
                } else {
                    mediaContainer.innerHTML = `<img src="${mediaUrl}" style="width:100%; max-height:70vh; display:block; object-fit: contain;">`;
                }
                const mediaEl = (typeof getActiveMediaPlayerElement === 'function') ? getActiveMediaPlayerElement() : null;
                if (mediaEl && typeof bindWatchPartyMediaEvents === 'function') bindWatchPartyMediaEvents(mediaEl);
            };
        } else if (isText && fileId && activePreviewFileId === fileId) {
            previewModal.classList.add('hidden');
            activePreviewFileId = null;
            const text = await fileData.text();
            currentEditorFileId = fileId;
            editorFilename.value = name;
            editorTextarea.value = text;
            editorTextarea.readOnly = !isHost && !myPermissions.edit;
            editorModal.classList.remove('hidden');
        } else {
            const url = URL.createObjectURL(fileData);
            btnDownloadDirect.href = url;
            btnDownloadDirect.download = name;
            btnDownloadDirect.classList.remove('hidden');
            btnDownloadDirect.style.display = "block";
        }
    }
}


// --- UTILS ---
async function sendFileInChunks(conn, fileId, fileBlob, fileName, fileMime, typeStr, extraData = {}) {
    if (!conn || !conn.open) return false;
    if (typeof isHost !== 'undefined' && isHost && !conn.isAuthenticated) {
        if (typeof failTransfer === 'function') failTransfer(fileId, 'AUTH REQUIRED');
        return false;
    }
    // Never start a transfer before the pairwise ECDH key exists. If the
    // channel never becomes secure, abort instead of sending plaintext.
    const e2eeKey = await waitForEcdhKey(conn.peer, 12000);
    if (!e2eeKey) {
        if (typeof failTransfer === 'function') failTransfer(fileId, 'E2EE KEY UNAVAILABLE');
        if (typeof showToast === 'function') showToast('Secure channel not ready — transfer cancelled.', 'error');
        return false;
    }
    let totalChunks = Math.ceil(fileBlob.size / CHUNK_SIZE);
    if (totalChunks === 0) totalChunks = 1; // Ensure at least 1 chunk for 0-byte files
    let fileSha256 = extraData.sha256 || null;
    if (!fileSha256 && typeof computeSha256Hex === 'function') {
        try { fileSha256 = await computeSha256Hex(fileBlob); } catch (e) {}
    }
    conn.send({ type: typeStr + '_START', id: fileId, name: fileName, mime: fileMime, size: fileBlob.size, totalChunks, sha256: fileSha256, ...extraData, e2ee: true });
    createTransferItem(fileId, fileName, 'upload', { totalChunks, totalSize: fileBlob.size, initialState: 'sending' });
    const transferItem = activeTransfers[fileId];
    transferItem.directSender = conn;
    const wasCanceled = () => transferItem.cancelRequested === true;

    const dc = conn.dataChannel || conn._dc;
    const HIGH_WATER_MARK = 2 * 1024 * 1024; // 2 MB pipelined buffer for maximum throughput
    const LOW_WATER_MARK = 512 * 1024;       // 512 KB resume threshold

    if (dc && typeof dc.bufferedAmount === 'number') {
        try {
            dc.bufferedAmountLowThreshold = LOW_WATER_MARK;
        } catch(e) {}
    }

    let lastBeamTime = 0;
    let lastYieldTime = performance.now();
    let success = false;

    // Helper to asynchronously read a slice as ArrayBuffer
    const readSlice = (index) => {
        const start = index * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, fileBlob.size);
        return fileBlob.slice(start, end).arrayBuffer();
    };

    // Pre-read first chunk
    let nextChunkPromise = readSlice(0);

    for (let i = 0; i < totalChunks; i++) {
        if (wasCanceled()) break;
        if (!conn.open || isServerBurned || (typeof isHost !== 'undefined' && isHost && !conn.isAuthenticated)) {
            console.warn("Connection closed or unauthorized during transfer, aborting:", fileId);
            failTransfer(fileId, 'DISCONNECTED');
            break;
        }

        // Wait for current chunk reading to complete
        const arrayBuffer = await nextChunkPromise;
        if (wasCanceled()) break;

        // Pipeline: read ahead chunk i + 1 in parallel while transmitting chunk i
        if (i + 1 < totalChunks) {
            nextChunkPromise = readSlice(i + 1);
        }

        // High-efficiency event-driven flow control:
        // If data channel buffer exceeds high water mark, wait until it drains below low water mark
        if (dc && typeof dc.bufferedAmount === 'number' && dc.bufferedAmount > HIGH_WATER_MARK) {
            await new Promise(resolve => {
                let resolved = false;
                const onBufferedAmountLow = () => {
                    if (!resolved) {
                        resolved = true;
                        if (dc.removeEventListener) {
                            dc.removeEventListener('bufferedamountlow', onBufferedAmountLow);
                        }
                        resolve();
                    }
                };
                if (dc.addEventListener) {
                    dc.addEventListener('bufferedamountlow', onBufferedAmountLow, { once: true });
                }
                setTimeout(() => {
                    if (!resolved) {
                        resolved = true;
                        if (dc.removeEventListener) {
                            dc.removeEventListener('bufferedamountlow', onBufferedAmountLow);
                        }
                        resolve();
                    }
                }, 40);
            });
            if (wasCanceled()) break;
            if (!conn.open || isServerBurned || (typeof isHost !== 'undefined' && isHost && !conn.isAuthenticated)) {
                failTransfer(fileId, 'DISCONNECTED');
                break;
            }
        }

        try {
            const encryptedChunk = await encryptE2EE(conn.peer, arrayBuffer);
            if (wasCanceled()) break;
            if (!encryptedChunk) throw new Error('AES-GCM encryption failed');
            conn.send({ type: typeStr, id: fileId, index: i, chunk: encryptedChunk.data, iv: encryptedChunk.iv, e2ee: true });
            updateTransferProgress(fileId, arrayBuffer.byteLength, fileBlob.size);

            const now = Date.now();
            if (window.triggerCyberspaceBeam && (now - lastBeamTime > 250)) {
                lastBeamTime = now;
                const isH = typeof isHost !== 'undefined' && isHost;
                const fromId = isH ? 'host' : (peer ? peer.id : 'unknown');
                const toId = isH ? conn.peer : 'host';
                window.triggerCyberspaceBeam(fromId, toId, isH ? '#39ff14' : '#00f0ff');
            }
            if (i === totalChunks - 1) { finishTransfer(fileId); success = true; }
        } catch (e) {
            console.warn("Chunk send error, retrying...", e);
            try {
                await new Promise(r => setTimeout(r, 100));
                if (wasCanceled()) break;
                if (!conn.open || isServerBurned || (typeof isHost !== 'undefined' && isHost && !conn.isAuthenticated)) { failTransfer(fileId, 'ABORTED'); break; }
                const retryChunk = await encryptE2EE(conn.peer, arrayBuffer);
                if (wasCanceled()) break;
                if (!retryChunk) throw new Error('AES-GCM encryption failed on retry');
                conn.send({ type: typeStr, id: fileId, index: i, chunk: retryChunk.data, iv: retryChunk.iv, e2ee: true });
                updateTransferProgress(fileId, arrayBuffer.byteLength, fileBlob.size);
                if (i === totalChunks - 1) { finishTransfer(fileId); success = true; }
            } catch (err) {
                if (wasCanceled()) break;
                console.error("Unrecoverable chunk error", err);
                failTransfer(fileId, 'FAILED');
                break;
            }
        }

        // Cooperatively yield event loop only when exceeding 16ms frame budget (maintains 60 FPS without timer stalling)
        if (performance.now() - lastYieldTime > 16) {
            await new Promise(r => setTimeout(r, 0));
            lastYieldTime = performance.now();
        }
    }
    transferItem.directSender = null;
    if (success && conn && fileId) {
        // Count each completed outbound delivery. The receiver may acknowledge
        // it once; replaying the same acknowledgement is rejected by
        // claimBurnDelivery().
        markBurnDelivery(conn, fileId);
    }
    return success;
}


function updateStatus(text, state) {
    if (isServerBurned || !statusText || !statusDot) return;
    window.LocalCastNetwork?.reportConnectionStage(text);
    statusText.textContent = text;
    statusDot.className = `status-dot ${state}`;
    if (statusIndicator) {
        statusIndicator.title = text;
        statusIndicator.setAttribute('aria-label', `Connection status: ${text}`);
    }
    const guestStateText = document.getElementById('guest-state-text');
    if (guestStateText) guestStateText.textContent = text;
    const hostMoreStatusText = document.getElementById('host-more-status-text');
    if (hostMoreStatusText) hostMoreStatusText.textContent = text;
    const hostMoreStateDot = document.getElementById('host-more-state-dot');
    if (hostMoreStateDot) hostMoreStateDot.className = `host-more-dot ${state}`;
}


// --- V14 LOGIC ---
btnChatToggle.addEventListener('click', () => { chatSidebar.classList.toggle('hidden'); chatBadge.classList.add('hidden'); });
btnCloseChat.addEventListener('click', () => chatSidebar.classList.add('hidden'));

function appendChatMessage(sender, text, type, color = 'var(--neon-blue)') {
    const msg = document.createElement('div');
    msg.className = `chat-msg ${type}`;
    
    const senderDiv = document.createElement('div');
    senderDiv.className = 'sender';
    senderDiv.style.color = sanitizeCssColor(color);
    senderDiv.textContent = sender || 'Guest';
    
    const textDiv = document.createElement('div');
    textDiv.textContent = text || '';
    
    msg.appendChild(senderDiv);
    msg.appendChild(textDiv);
    chatMessages.appendChild(msg);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    
    if (type !== 'self' && chatSidebar.classList.contains('hidden') && type !== 'system') {
        chatBadge.classList.remove('hidden');
        if (localStorage.getItem('localcast_sound_muted') !== 'true') {
            try {
                const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.frequency.setValueAtTime(523.25, audioCtx.currentTime); // C5
                osc.frequency.setValueAtTime(659.25, audioCtx.currentTime + 0.1); // E5
                gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.start();
                osc.stop(audioCtx.currentTime + 0.3);
                setTimeout(() => { try { audioCtx.close(); } catch (e) {} }, 400);
            } catch(e) {}
        }
    }
}

btnSendChat.addEventListener('click', () => {
    const text = chatInput.value.trim();
    if (!text) return;
    chatInput.value = '';
    appendChatMessage('You', text, 'self');
    
    if (isHost) {
        Object.values(connections).forEach(c => {
            if (c.open && c.isAuthenticated) c.send({ type: 'CHAT_MSG', sender: 'Host', text });
        });
    } else {
        if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) {
            hostConnection.send({ type: 'CHAT_MSG', sender: 'Guest', text });
        }
    }
});
chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') btnSendChat.click(); });


btnCloseEditor.addEventListener('click', () => {
    currentEditorFileId = null;
    editorModal.classList.add('hidden');
});

editorTextarea.addEventListener('input', () => {
    if (!currentEditorFileId) return; // Don't sync completely new unsaved files
    const text = editorTextarea.value;
    if (isHost) {
        const node = vfs.findNode(currentEditorFileId);
        connections.forEach(conn => {
            if (conn.open && conn.isAuthenticated && (!node || isNodeAuthorizedForConnection(node, conn))) {
                conn.send({ type: 'TEXT_EDIT_SYNC', fileId: currentEditorFileId, text: text });
            }
        });
        
        // Host live saves to its own VFS with debounced encryption & IndexedDB persistence
        if (node && !node.isLocked && !node.isNative) {
            const plainBlob = new Blob([text], { type: 'text/plain' });
            if (!node.isEncrypted) {
                node.size = plainBlob.size;
                node.fileObj = new File([plainBlob], node.name, { type: 'text/plain' });
                node.sha256 = null;
            }
            if (node._textSyncTimer) clearTimeout(node._textSyncTimer);
            const capturedText = text;
            node._textSyncTimer = setTimeout(async () => {
                node._textSyncTimer = null;
                let fileBlob = new Blob([capturedText], { type: 'text/plain' });
                if (node.isEncrypted) {
                    let vaultDir = node.parent;
                    while (vaultDir && !vaultDir.isVault && vaultDir.parent) vaultDir = vaultDir.parent;
                    const pass = (vaultDir && vaultDir.isVault) ? (unlockedVaults[vaultDir.id] || vaultDir.password) : null;
                    if (!pass) {
                        console.warn('Skipping encrypted host editor autosave: vault key unavailable');
                        return;
                    }
                    try {
                        const buffer = await fileBlob.arrayBuffer();
                        const encData = await encryptFile(buffer, pass, node.salt);
                        fileBlob = new Blob([encData.encrypted], { type: 'text/plain' });
                        node.iv = encData.iv;
                        node.salt = encData.salt;
                    } catch (encErr) {
                        console.warn('Host editor autosave encryption failed:', encErr);
                        return;
                    }
                }
                node.fileObj = new File([fileBlob], node.name, { type: 'text/plain' });
                node.size = fileBlob.size;
                node.sha256 = null;
                if (typeof purgeSwarmCacheForFileIds === 'function') purgeSwarmCacheForFileIds([node.id]);
                saveVFSToDB();
                broadcastTree();
            }, 300);
        }
    } else {
        if (hostConnection && hostConnection.open && myPermissions.edit) {
            hostConnection.send({ type: 'TEXT_EDIT_SYNC', fileId: currentEditorFileId, text: text });
        }
    }
});

btnSaveNote.addEventListener('click', async () => {
    const text = editorTextarea.value;
    let name = editorFilename.value.trim() || 'Untitled.txt';
    if (!name.endsWith('.txt') && !name.endsWith('.md')) name += '.txt';
    
    const blob = new Blob([text], { type: 'text/plain' });
    const file = new File([blob], name, { type: 'text/plain' });
    
    if (isHost) {
        const id = "file_" + Date.now();
        const node = { id, type: 'file', name, size: file.size, mime: file.type, parent: vfs.currentDir, fileObj: file, createdAt: Date.now() };
        
        // if editing existing, overwrite
        const existing = (currentEditorFileId ? vfs.findNode(currentEditorFileId) : null) || vfs.currentDir.children.find(c => c.name === name && c.type === 'file');
        if (existing && existing.type === 'file') {
            existing.name = name;
            let finalBlob = blob;
            if (existing.isEncrypted) {
                let vaultDir = existing.parent;
                while (vaultDir && !vaultDir.isVault && vaultDir.parent) vaultDir = vaultDir.parent;
                if (vaultDir && vaultDir.isVault) {
                    const pass = unlockedVaults[vaultDir.id] || vaultDir.password;
                    if (pass) {
                        const buffer = await file.arrayBuffer();
                        const encData = await encryptFile(buffer, pass, existing.salt);
                        finalBlob = new Blob([encData.encrypted], { type: file.type });
                        existing.iv = encData.iv;
                        existing.salt = encData.salt;
                    }
                }
            }
            existing.fileObj = new File([finalBlob], existing.name, { type: file.type });
            existing.size = finalBlob.size;
            existing.sha256 = null;
            if (typeof purgeSwarmCacheForFileIds === 'function') purgeSwarmCacheForFileIds([existing.id]);
        } else {
            let vaultDir = vfs.currentDir;
            while (vaultDir && !vaultDir.isVault && vaultDir.parent) vaultDir = vaultDir.parent;
            if (vaultDir && vaultDir.isVault) {
                const pass = unlockedVaults[vaultDir.id] || vaultDir.password;
                if (pass) {
                    const buffer = await file.arrayBuffer();
                    const encData = await encryptFile(buffer, pass);
                    const encryptedBlob = new Blob([encData.encrypted], { type: file.type });
                    
                    node.fileObj = new File([encryptedBlob], name, { type: file.type });
                    node.size = encryptedBlob.size;
                    node.isEncrypted = true;
                    node.salt = encData.salt;
                    node.iv = encData.iv;
                }
            }
            vfs.currentDir.children.push(node);
        }
        
        editorModal.classList.add('hidden');
        currentEditorFileId = null;
        saveVFSToDB();
        renderHostExplorer();
        broadcastTree();
        notifyFileAdded(name, vfs.currentDir);
    } else {
        // GUEST
        if (!currentEditorFileId) {
            // New file! Upload it!
            if (hostConnection && hostConnection.open && myPermissions.upload) {
                if (typeof processClientFiles === 'function') processClientFiles([file]);
            } else {
                cyberAlert("You do not have permission to upload files.", "PERMISSION RESTRICTED", true);
            }
        }
        editorModal.classList.add('hidden');
        currentEditorFileId = null;
    }
});

document.addEventListener('click', (e) => {
    if (!e.target.closest('.context-menu')) {
        // Restore the trigger when the click lands on blank space. If it lands
        // on another control/card (or inside a modal), leave focus there so we
        // don't steal it or escape a dialog's focus trap.
        const clickedInteractive = e.target.closest('.file-item, .modal, button, a[href], input, select, textarea, [contenteditable="true"], [tabindex]:not([tabindex="-1"])');
        closeContextMenu(!clickedInteractive);
        contextTargetId = null;
    }
    if (!e.target.closest('.file-item') && !e.target.closest('#batch-actions-bar') && !e.target.closest('.context-menu') && !e.target.closest('.modal') && !e.target.closest('.header-btn')) {
        if (!isSelectModeHost && !isSelectModeClient) {
            clearAllSelection();
        }
    }
});

document.addEventListener('contextmenu', (e) => {
    if (!e.target.closest('.file-item')) {
        closeContextMenu();
        contextTargetId = null;
    }
});

function findClientNode(node, id) {
    if (!node) return null;
    if (node.id === id) return node;
    if (node.children) {
        for (let child of node.children) {
            const found = findClientNode(child, id);
            if (found) return found;
        }
    }
    return null;
}

async function openHostFilePreview(node) {
    if (!node || node.type !== 'file') return;
    if (isPdfFile(node.name, node.mime)) {
        try {
            const decryptedObj = await getDecryptedFileObj(node);
            const url = await createSafePdfBlobUrl(decryptedObj);
            if (!url) {
                await cyberAlert("Blocked inline preview: file does not have a valid PDF header.", "PDF PREVIEW BLOCKED", true);
                return;
            }
            openPdfInMediaModal(url, node.name);
            if (typeof currentMediaNodeMeta !== 'undefined') {
                currentMediaNodeMeta = { id: node.id, name: node.name, mime: 'application/pdf', size: node.size };
            }
        } catch (e) {
            await cyberAlert("Failed to decrypt: " + e.message, "DECRYPTION ERROR", true);
        }
        return;
    }
    if (node.mime && (node.mime.startsWith('image/') || node.mime.startsWith('video/') || node.mime.startsWith('audio/'))) {
        try {
            const decryptedObj = await getDecryptedFileObj(node);
            revokeActiveMediaModalUrls();
            const url = URL.createObjectURL(decryptedObj);
            const isImg = node.mime.startsWith('image/');
            if (btnWatchPartyToggle) btnWatchPartyToggle.classList.toggle('hidden', isImg);
            const bufferContainer = document.getElementById('stream-buffer-container');
            if (bufferContainer) bufferContainer.classList.add('hidden');
            mediaModal.classList.remove('hidden');
            mediaTitle.innerText = node.name;
            mediaContainer.innerHTML = '';
            if (typeof currentMediaNodeMeta !== 'undefined') {
                currentMediaNodeMeta = { id: node.id, name: node.name, mime: node.mime, size: node.size };
            }
            if (btnDownloadMedia) {
                btnDownloadMedia.href = url;
                btnDownloadMedia.download = node.name;
                btnDownloadMedia.style.display = "block";
                btnDownloadMedia.textContent = 'DOWNLOAD FILE';
            }
            if (node.mime.startsWith('video/')) {
                mediaContainer.innerHTML = `<video src="${url}" controls autoplay style="width:100%; max-height:70vh; display:block;"></video>`;
            } else if (node.mime.startsWith('audio/')) {
                mediaContainer.innerHTML = `<audio src="${url}" controls autoplay style="width:100%; margin: 2rem 0;"></audio>`;
            } else {
                mediaContainer.innerHTML = `<img src="${url}" style="width:100%; max-height:70vh; display:block; object-fit: contain;">`;
            }
            const mediaEl = (typeof getActiveMediaPlayerElement === 'function') ? getActiveMediaPlayerElement() : null;
            if (mediaEl && typeof bindWatchPartyMediaEvents === 'function') bindWatchPartyMediaEvents(mediaEl);
        } catch(e) {
            await cyberAlert("Failed to decrypt: " + e.message, "DECRYPTION ERROR", true);
        }
    } else if (/\.(txt|md)$/i.test(node.name || '')) {
        if (node.fileObj || node.isNative) {
            try {
                const decryptedObj = await getDecryptedFileObj(node);
                const text = await decryptedObj.text();
                currentEditorFileId = node.id;
                editorFilename.value = node.name;
                editorTextarea.value = text;
                editorTextarea.readOnly = !isHost && !myPermissions.edit;
                editorModal.classList.remove('hidden');
            } catch(e) {
                await cyberAlert("Failed to decrypt: " + e.message, "DECRYPTION ERROR", true);
            }
        }
    } else {
        await cyberAlert("Cannot preview this file type.", "PREVIEW NOT AVAILABLE");
    }
}

if (ctxOpen) {
    ctxOpen.addEventListener('click', async () => {
        if (!contextTargetId) return;
        
        if (isHost) {
            const node = vfs.findNode(contextTargetId);
            if (!node) return;
            if (node.type === 'file') {
                await openHostFilePreview(node);
            } else if (node.type === 'folder') {
                if (node.isNuclear && !unlockedVaults[node.id] && !nuclearUnlocked.has(node.id)) {
                    openNuclearModal(node);
                } else if ((node.isVault || node.isLocked) && node.password && !unlockedVaults[node.id]) {
                    vaultPasswordModal.classList.remove('hidden');
                    vaultPasswordInput.value = '';
                    if (window._activeHostVaultUnlock) {
                        btnConfirmVaultPassword.removeEventListener('click', window._activeHostVaultUnlock);
                    }
                    if (window._activeHostVaultUnlockClose) {
                        btnCloseVaultModal.removeEventListener('click', window._activeHostVaultUnlockClose);
                    }
                    const handleCloseUnlock = () => {
                        btnConfirmVaultPassword.removeEventListener('click', handleUnlock);
                        btnCloseVaultModal.removeEventListener('click', handleCloseUnlock);
                        window._activeHostVaultUnlock = null;
                        window._activeHostVaultUnlockClose = null;
                        vaultPasswordModal.classList.add('hidden');
                    };
                    const handleUnlock = async () => {
                        const pass = vaultPasswordInput.value;
                        if (!pass) return await cyberAlert("Password required to access this folder", "FOLDER LOCKED", true);
                        if (node.password && pass !== node.password && pass.trim() !== node.password) {
                            return await cyberAlert("Incorrect password. Access denied.", "ACCESS DENIED", true);
                        }
                        handleCloseUnlock();
                        unlockedVaults[node.id] = (pass === node.password) ? pass : pass.trim();
                        navigateHostExplorer(node);
                        broadcastTree();
                    };
                    window._activeHostVaultUnlock = handleUnlock;
                    window._activeHostVaultUnlockClose = handleCloseUnlock;
                    btnConfirmVaultPassword.addEventListener('click', handleUnlock);
                    btnCloseVaultModal.addEventListener('click', handleCloseUnlock);
                } else {
                    navigateHostExplorer(node);
                }
            }
        } else {
            // Guest Logic
            const node = findClientNode(clientVFS, contextTargetId);
            if (!node) return;
            if (node.type === 'file') {
                activePreviewFileId = node.id;
                previewFilename.textContent = node.name;
                previewMeta.textContent = `${(node.size / 1024 / 1024).toFixed(2)} MB  •  ${node.mime || 'Unknown Type'}`;
                
                btnDownloadDirect.classList.add('hidden');
                btnDownloadDirect.style.display = "none";
                btnRequestFile.classList.remove("hidden");
                btnRequestFile.textContent = "DOWNLOAD FILE";

                const lowerName = node.name.toLowerCase();
                const isMedia = (node.mime && (node.mime.startsWith('video/') || node.mime.startsWith('audio/'))) || 
                                lowerName.endsWith('.mp4') || lowerName.endsWith('.webm') || lowerName.endsWith('.ogg') ||
                                lowerName.endsWith('.mp3') || lowerName.endsWith('.wav') || lowerName.endsWith('.m4a');

                if (btnStreamDirect) {
                    if (isMedia) {
                        btnStreamDirect.classList.remove('hidden');
                        btnStreamDirect.style.display = 'block';
                        btnStreamDirect.textContent = "⚡ STREAM MEDIA (TORRENT PLAYER)";
                        btnStreamDirect.onclick = () => {
                            startMediaStream(node.id, node.name, node.mime, node.size);
                        };
                    } else {
                        btnStreamDirect.classList.add('hidden');
                        btnStreamDirect.style.display = 'none';
                    }
                }

                const previewIconEl = document.getElementById("preview-icon");
                const safeThumb = sanitizeThumbnailUrl(node.thumbnail);
                if (safeThumb) {
                    previewIconEl.innerHTML = `<div style="width: 100px; height: 100px; margin: 0 auto; background-image: url('${safeThumb}'); background-size: cover; background-position: center; border-radius: 8px; border: 1px solid var(--border-color); box-shadow: 0 4px 16px rgba(0,0,0,0.5);"></div>`;
                } else {
                    previewIconEl.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 80px; height: 80px; color: var(--neon-blue);"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>`;
                }
                previewModal.classList.remove('hidden');
            } else if (node.type === 'folder') {
                if (node.isNuclear && !node.isUnlocked) {
                    openNuclearModal(node);
                } else if (node.isNativeRoot && !node.isUnlocked) {
                    openGuestNativeVaultOtpModal(node.id);
                } else if ((node.isVault || node.isLocked || node.hasPassword || node.password || node.isSecured) && !node.isUnlocked) {
                    activeAuthFolderId = node.id;
                    if (folderPasswordInput) folderPasswordInput.value = '';
                    if (folderPasswordError) folderPasswordError.classList.add('hidden');
                    if (folderPasswordModal) folderPasswordModal.classList.remove('hidden');
                    setTimeout(() => { if (folderPasswordInput) folderPasswordInput.focus(); }, 100);
                } else {
                    navigateClientExplorer(node);
                }
            }
        }
        
        contextTargetId = null;
        closeContextMenu();
    });
}

if (ctxDownload) {
    ctxDownload.addEventListener('click', async () => {
        if (!contextTargetId) return;
        
        if (isHost) {
            const node = vfs.findNode(contextTargetId);
            if (node && node.type === 'file' && (node.fileObj || node.isNative)) {
                try {
                    const decryptedObj = await getDecryptedFileObj(node);
                    triggerDownload(decryptedObj, node.name, node.mime, node.id);
                    if ((window.LocalCastVault && window.LocalCastVault.isNodeBurnProtected(node)) || node.isBurn || node.burnMaxDownloads || node.burnExpiresAt) {
                        consumeBurnNodeOnHost(node.id);
                    }
                } catch(e) {
                    await cyberAlert("Failed to decrypt: " + e.message, "DECRYPTION ERROR", true);
                }
            } else if (node && node.type === 'folder') {
                try {
                    showToast("Zipping folder: " + node.name + "...");
                    const zip = await createLocalCastArchive();
                    const isBurnNode = (n) => (window.LocalCastVault && typeof window.LocalCastVault.isNodeBurnProtected === 'function')
                        ? window.LocalCastVault.isNodeBurnProtected(n)
                        : !!(n && (n.isBurn || n.burnMaxDownloads || n.burnExpiresAt));
                    async function addNodeToZip(curNode, curZip) {
                        for (const child of (curNode.children || [])) {
                            if (isBurnNode(child) || (child.isHidden && !hostRevealDeadDrops)) continue;
                            if (child.type === 'folder') {
                                const subZip = curZip.folder(child.name);
                                await addNodeToZip(child, subZip);
                            } else if (child.type === 'file') {
                                const fileData = await getDecryptedFileObj(child);
                                if (fileData) curZip.file(child.name, fileData);
                            }
                        }
                    }
                    await addNodeToZip(node, zip);
                    const blob = await zip.generateAsync({ type: 'blob' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${node.name || 'folder'}.zip`;
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
                } catch (err) {
                    console.error("Folder zip error:", err);
                    await cyberAlert("Failed to zip folder: " + err.message, "DOWNLOAD ERROR", true);
                }
            }
        } else {
            // Guest logic
            const node = findClientNode(clientVFS, contextTargetId);
            if (node && node.type === 'file') {
                activePreviewFileId = null; // We are just downloading, not editing
                startSwarmDownload(node.id);
            }
        }
        
        contextTargetId = null;
        closeContextMenu();
    });
}


ctxLock.addEventListener('click', async () => {
    if (!contextTargetId) return;
    const node = vfs.findNode(contextTargetId);
    contextTargetId = null;
    closeContextMenu();

    if (node && node.type === 'folder') {
        targetLockFolderNode = node;
        if (setFolderPasswordModal) {
            if (node.password) {
                if (setFolderPasswordTitle) setFolderPasswordTitle.textContent = "Folder Security: " + node.name;
                if (setFolderPasswordDesc) setFolderPasswordDesc.textContent = "This folder is currently password-protected. You can update its password, link Touch ID / Face ID, or remove the lock entirely.";
                if (setFolderPasswordInput) {
                    setFolderPasswordInput.value = '';
                    setFolderPasswordInput.placeholder = "Enter new password (or leave blank)";
                }
                if (btnConfirmSetFolderPassword) btnConfirmSetFolderPassword.textContent = "UPDATE PASSWORD";
                if (setFolderRemoveContainer) setFolderRemoveContainer.classList.remove('hidden');
            } else {
                if (setFolderPasswordTitle) setFolderPasswordTitle.textContent = "Lock Folder: " + node.name;
                if (setFolderPasswordDesc) setFolderPasswordDesc.textContent = "Set a password to lock this folder. Guests will need this password or linked Biometrics to access its contents.";
                if (setFolderPasswordInput) {
                    setFolderPasswordInput.value = '';
                    setFolderPasswordInput.placeholder = "Enter Folder Password";
                }
                if (btnConfirmSetFolderPassword) btnConfirmSetFolderPassword.textContent = "LOCK FOLDER";
                if (setFolderRemoveContainer) setFolderRemoveContainer.classList.add('hidden');
            }
            updateSetFolderBiometricUI();
            setFolderPasswordModal.classList.remove('hidden');
            if (setFolderPasswordInput) setTimeout(() => setFolderPasswordInput.focus(), 60);
        }
    } else {
        await cyberAlert("You can only lock folders.", "NOTICE");
    }
});

const ctxMultisig = document.getElementById('ctx-multisig');
if (ctxMultisig) {
    ctxMultisig.addEventListener('click', async () => {
        if (!contextTargetId) return;
        const targetId = contextTargetId;
        contextTargetId = null;
        closeContextMenu();

        const node = vfs.findNode(targetId);
        if (node && node.type === 'folder') {
            // A concealed folder can never be unlocked by quorum, so arming it would
            // create a vault that cannot be opened. Refuse up front.
            if (isNodeConcealed(node)) {
                showToast("Nuclear Vaults cannot be armed on Dead Drop folders.");
                return;
            }
            if (node.isVault || node.isNativeRoot || node.isNative) {
                showToast("Nuclear Vaults cannot be combined with encrypted Secure Vaults or Native Vaults.");
                return;
            }
            if (node.isNuclear) {
                const confirmed = await cyberConfirm("Disarm this Nuclear Vault?", "NUCLEAR PROTOCOL");
                if (confirmed) {
                    delete node.isNuclear;
                    delete node.nuclearVotesRequired;
                    delete node.password;
                    node.isLocked = false;
                    delete unlockedVaults[node.id];
                    resetNuclearVaultState(node.id);
                    connections.forEach(c => {
                        if (c.open && c.isAuthenticated) {
                            safeSend(c, { type: 'NUCLEAR_VAULT_RESET', folderId: node.id });
                        }
                    });
                    showToast("Nuclear Vault Disarmed");
                    saveVFSToDB();
                    renderHostExplorer();
                    broadcastTree();
                }
            } else {
                const activeGuests = connections.filter(c => c && c.open && c.isAuthenticated).length;
                let required = 1;
                if (activeGuests > 1) {
                    const requiredStr = await cyberPrompt(`You have ${activeGuests} guests connected. How many Guest approvals are required to unlock?`, "2", "NUCLEAR PROTOCOL");
                    if (requiredStr === null) return;
                    required = Math.max(1, Math.min(parseInt(requiredStr, 10) || 1, activeGuests));
                    await new Promise(r => setTimeout(r, 80));
                }

                const promptMsg = activeGuests <= 1 
                    ? "Enter Nuclear Launch Code (1 Guest approval required):" 
                    : `Enter Nuclear Launch Code (${required} Guest approvals required):`;
                const pwd = await cyberPrompt(promptMsg, "", "ARM NUCLEAR VAULT");
                if (pwd && pwd.trim()) {
                    node.isNuclear = true;
                    node.isLocked = true;
                    node.nuclearVotesRequired = required;
                    node.password = pwd.trim();
                    delete unlockedVaults[node.id];
                    resetNuclearVaultState(node.id);
                    connections.forEach(c => {
                        if (c.open && c.isAuthenticated) {
                            safeSend(c, { type: 'NUCLEAR_VAULT_RESET', folderId: node.id });
                        }
                    });
                    showToast(`☢️ Nuclear Vault Armed! (${required} approval${required > 1 ? 's' : ''} required)`);
                    saveVFSToDB();
                    renderHostExplorer();
                    broadcastTree();
                } else if (pwd !== null) {
                    showToast("Launch code cannot be empty", "error");
                }
            }
        } else {
            await cyberAlert("Nuclear Vaults can only be applied to folders.", "NOTICE");
        }
    });
}

// =========================================================================
// SELF-DESTRUCTING / TIMED FILES & FOLDERS ("BURN AFTER DOWNLOAD")
// =========================================================================
function formatBurnRemaining(ms) {
    if (ms <= 0) return 'EXPIRED';
    const totalSec = Math.ceil(ms / 1000);
    if (totalSec >= 3600) {
        const hrs = Math.floor(totalSec / 3600);
        const mins = Math.floor((totalSec % 3600) / 60);
        const secs = totalSec % 60;
        return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
    }
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function renderBurnBadgeHtml(node) {
    if (!node) return '';
    const hasDlLimit = (Number(node.burnMaxDownloads) || 0) > 0 || (node.isBurn && !node.burnExpiresAt);
    const maxDl = (Number(node.burnMaxDownloads) || 0) > 0 ? Number(node.burnMaxDownloads) : (hasDlLimit ? 1 : 0);
    const usedDl = Number(node.burnDownloadsCount) || 0;
    const remDl = Math.max(0, maxDl - usedDl);
    const hasTimer = (Number(node.burnExpiresAt) || 0) > 0;
    if (!hasDlLimit && !hasTimer) return '';

    const parts = [];
    if (hasDlLimit) {
        parts.push(`🔥 ${remDl}/${maxDl} DL`);
    }
    if (hasTimer) {
        const remStr = formatBurnRemaining(node.burnExpiresAt - Date.now());
        parts.push(`<span class="burn-timer-val" data-burn-expires="${node.burnExpiresAt}">⏱️ ${remStr}</span>`);
    }
    return `<div class="burn-status-badge" title="Burn / Self-Destruct Policy Active">${parts.join(' • ')}</div>`;
}

function hasBurnPolicyInLineage(treeRoot, targetId) {
    if (!treeRoot || !targetId) return false;
    function searchLineage(cur, ancestorBurn) {
        if (!cur) return false;
        const curArmed = ancestorBurn || !!(cur.isBurn || cur.burnMaxDownloads || cur.burnExpiresAt);
        if (cur.id === targetId) return curArmed;
        if (Array.isArray(cur.children)) {
            for (const ch of cur.children) {
                if (searchLineage(ch, curArmed)) return true;
            }
        }
        return false;
    }
    return searchLineage(treeRoot, false);
}

function applyNodeBurnPolicy(node, { isBurn = false, maxDownloads = 0, timerMinutes = 0 } = {}) {
    if (!node) return;
    const dlLimit = Math.max(0, Math.floor(Number(maxDownloads) || 0));
    const mins = Math.max(0, Number(timerMinutes) || 0);
    if (!isBurn || (dlLimit === 0 && mins === 0)) {
        delete node.isBurn;
        delete node.burnMaxDownloads;
        delete node.burnDownloadsCount;
        delete node.burnExpiresAt;
        return;
    }
    node.isBurn = true;
    node.burnMaxDownloads = dlLimit > 0 ? dlLimit : null;
    node.burnDownloadsCount = 0;
    node.burnExpiresAt = mins > 0 ? (Date.now() + Math.round(mins * 60 * 1000)) : null;
}

function collectSubtreeFileIds(node, out = []) {
    if (!node) return out;
    if (node.type === 'file') {
        out.push({ id: node.id, size: node.size || 0 });
    } else if (Array.isArray(node.children)) {
        for (const ch of node.children) {
            collectSubtreeFileIds(ch, out);
        }
    }
    return out;
}

function purgeSwarmCacheForFileIds(fileItems) {
    if (!Array.isArray(fileItems)) return;
    for (const entry of fileItems) {
        const fid = typeof entry === 'string' ? entry : entry.id;
        const fsize = (typeof entry === 'object' && entry && entry.size) ? entry.size : 0;
        if (!fid) continue;
        try {
            if (typeof localFileBitfields !== 'undefined' && localFileBitfields) {
                if (typeof localFileBitfields.delete === 'function') {
                    localFileBitfields.delete(fid);
                } else {
                    delete localFileBitfields[fid];
                }
            }
            if (typeof seededSwarmFiles !== 'undefined' && seededSwarmFiles) {
                seededSwarmFiles.delete(fid);
            }
            if (typeof swarmBitfields !== 'undefined' && swarmBitfields && typeof swarmBitfields.keys === 'function') {
                for (const key of Array.from(swarmBitfields.keys())) {
                    if (key.endsWith(`:${fid}`)) swarmBitfields.delete(key);
                }
            }
            if (typeof clearCachedTransfer === 'function') {
                const totalChunks = fsize > 0 ? Math.max(1, Math.ceil(fsize / CHUNK_SIZE)) : 64;
                clearCachedTransfer(fid, totalChunks);
            }
        } catch (e) {}
    }
}

function deleteHostNodesByIds(ids) {
    if (!isHost || !Array.isArray(ids) || ids.length === 0) return 0;
    const nodes = [];
    const seen = new Set();
    ids.forEach(id => {
        if (!id || seen.has(id)) return;
        seen.add(id);
        const node = vfs.findNode(id);
        if (node && node.parent && node.id !== 'root') nodes.push(node);
    });
    const nodeSet = new Set(nodes);
    // Remove nodes whose ancestor is also being deleted.
    const topNodes = nodes.filter(node => {
        let cur = node.parent;
        while (cur) {
            if (nodeSet.has(cur)) return false;
            cur = cur.parent;
        }
        return true;
    });
    if (topNodes.length === 0) return 0;

    const fileItems = [];
    topNodes.forEach(node => collectSubtreeFileIds(node, fileItems));
    const fileIds = fileItems.map(f => f.id);
    if (fileItems.length) purgeSwarmCacheForFileIds(fileItems);

    if (fileIds.includes(currentEditorFileId)) {
        currentEditorFileId = null;
        if (editorModal) editorModal.classList.add('hidden');
    }
    if (typeof activeBurnModalTargetId !== 'undefined' && activeBurnModalTargetId && fileIds.includes(activeBurnModalTargetId)) {
        if (typeof closeBurnProtocolModal === 'function') closeBurnProtocolModal();
    }
    if (typeof currentMediaNodeMeta !== 'undefined' && currentMediaNodeMeta && fileIds.includes(currentMediaNodeMeta.id)) {
        if (typeof activeMediaStreamDownloader !== 'undefined' && activeMediaStreamDownloader) {
            try { activeMediaStreamDownloader.abort(); } catch (e) {}
            activeMediaStreamDownloader = null;
        }
        if (typeof mediaModal !== 'undefined' && mediaModal) mediaModal.classList.add('hidden');
        currentMediaNodeMeta = null;
    }
    if (typeof activePreviewFileId !== 'undefined' && activePreviewFileId && fileIds.includes(activePreviewFileId) && previewModal) {
        if (typeof btnDownloadDirect !== 'undefined' && btnDownloadDirect && btnDownloadDirect.href && btnDownloadDirect.href.startsWith('blob:')) {
            try { URL.revokeObjectURL(btnDownloadDirect.href); } catch (e) {}
            btnDownloadDirect.removeAttribute('href');
        }
        activePreviewFileId = null;
        previewModal.classList.add('hidden');
    }
    if (typeof currentJukeboxFileId !== 'undefined' && currentJukeboxFileId && fileIds.includes(currentJukeboxFileId) && typeof jukeboxPlayer !== 'undefined' && jukeboxPlayer) {
        try { jukeboxPlayer.pause(); jukeboxPlayer.removeAttribute('src'); } catch (e) {}
    }

    topNodes.forEach(node => {
        node.parent.children = (node.parent.children || []).filter(c => c.id !== node.id);
        selectedNodes.delete(node.id);
    });
    fileIds.forEach(fid => selectedNodes.delete(fid));

    // If the Host is viewing inside a deleted folder, return to root.
    const deletedSet = new Set(topNodes.map(n => n.id));
    let curDir = vfs.currentDir;
    while (curDir) {
        if (deletedSet.has(curDir.id)) {
            vfs.currentDir = vfs.root;
            break;
        }
        curDir = curDir.parent;
    }

    if (fileIds.length && Array.isArray(connections)) {
        const nodeFileEntries = topNodes.map(node => ({
            node,
            fileIds: collectSubtreeFileIds(node).map(f => f.id)
        }));
        connections.forEach(c => {
            if (!c || !c.open || !c.isAuthenticated) return;
            const allowedIds = [];
            nodeFileEntries.forEach(entry => {
                if (isNodeAuthorizedForConnection(entry.node, c)) {
                    entry.fileIds.forEach(fid => allowedIds.push(fid));
                }
            });
            if (allowedIds.length) {
                safeSend(c, { type: 'SWARM_PURGE_FILE', fileIds: allowedIds, reason: 'Deleted by host' });
            }
        });
    }
    return topNodes.length;
}

function executeNodeSelfDestruct(node, reason = 'Burn policy triggered', opts = {}) {
    if (!isHost || !node || !node.parent || node.id === 'root') return false;
    const { suppressSaveAndRender = false } = opts;
    const fileItems = collectSubtreeFileIds(node);
    const fileIds = fileItems.map(f => f.id);
    purgeSwarmCacheForFileIds(fileItems);

    if (activeBurnModalTargetId === node.id || fileIds.includes(activeBurnModalTargetId)) {
        closeBurnProtocolModal();
    }
    if (currentEditorFileId === node.id || fileIds.includes(currentEditorFileId)) {
        currentEditorFileId = null;
        if (editorModal) editorModal.classList.add('hidden');
    }

    const purgePayload = { type: 'SWARM_PURGE_FILE', fileIds, nodeName: node.name, reason };
    if (Array.isArray(connections)) {
        connections.forEach(c => {
            if (c && c.open && c.isAuthenticated && isNodeAuthorizedForConnection(node, c)) {
                safeSend(c, purgePayload);
            }
        });
    }

    node.parent.children = (node.parent.children || []).filter(c => c.id !== node.id);
    selectedNodes.delete(node.id);
    fileIds.forEach(fid => selectedNodes.delete(fid));

    // If Host was viewing inside a self-destructed folder, return to parent or root
    let curDir = vfs.currentDir;
    while (curDir) {
        if (curDir.id === node.id) {
            vfs.currentDir = node.parent || vfs.root;
            break;
        }
        curDir = curDir.parent;
    }

    if (!suppressSaveAndRender) {
        saveVFSToDB(true);
        renderHostExplorer();
        broadcastTree();
    }

    showToast(`🔥 Burn Protocol Activated: "${node.name}" self-destructed (${reason}).`);
    logRoomActivity(`Burned "${node.name}" (${reason})`, 'danger');
    try {
        document.body.style.transition = 'none';
        document.body.style.backgroundColor = 'rgba(255, 42, 109, 0.32)';
        setTimeout(() => {
            document.body.style.transition = 'background-color 1.5s ease-out';
            document.body.style.backgroundColor = '';
        }, 50);
    } catch (e) {}
    return true;
}

function markBurnDelivery(conn, fileId, onlyOnce = false) {
    if (!conn || !fileId) return;
    conn._sentFileCounts = conn._sentFileCounts || new Map();
    if (onlyOnce && conn._sentFileCounts.has(fileId)) return;
    conn._sentFileCounts.set(fileId, (conn._sentFileCounts.get(fileId) || 0) + 1);
}

function claimBurnDelivery(conn, fileId) {
    if (!conn || !fileId) return false;
    const sent = (conn._sentFileCounts && conn._sentFileCounts.get(fileId)) || 0;
    conn._burnAckCounts = conn._burnAckCounts || new Map();
    const acked = conn._burnAckCounts.get(fileId) || 0;
    if (sent <= acked) return false;
    conn._burnAckCounts.set(fileId, acked + 1);
    return true;
}

function consumeBurnNodeOnHost(fileId) {
    if (!isHost || !fileId) return;
    const node = vfs.findNode(fileId);
    if (!node) return;

    // Collect lineage from node up to root (excluding root)
    const lineage = [];
    let cur = node;
    while (cur && cur.id !== 'root') {
        lineage.push(cur);
        cur = cur.parent;
    }

    let stateChanged = false;
    let destructedAny = false;
    let remainingToastMsg = null;
    const toDestruct = [];

    for (const target of lineage) {
        const hasDlLimit = (Number(target.burnMaxDownloads) || 0) > 0 || (target.isBurn && !target.burnExpiresAt);
        if (!hasDlLimit) continue;
        const maxDl = (Number(target.burnMaxDownloads) || 0) > 0 ? Number(target.burnMaxDownloads) : 1;
        target.burnDownloadsCount = (Number(target.burnDownloadsCount) || 0) + 1;
        stateChanged = true;
        if (target.burnDownloadsCount >= maxDl) {
            toDestruct.push({ target, maxDl });
        } else {
            const rem = maxDl - target.burnDownloadsCount;
            remainingToastMsg = `🔥 Burn Counter: "${target.name}" (${rem}/${maxDl} download${rem === 1 ? '' : 's'} remaining)`;
        }
    }

    // Destruct highest ancestor first (last entry in bottom-up lineage) so sibling
    // files are also purged when both a child file and its parent folder hit their limits.
    if (toDestruct.length > 0) {
        const highest = toDestruct[toDestruct.length - 1];
        if (executeNodeSelfDestruct(highest.target, `Download limit (${highest.maxDl}) reached`, { suppressSaveAndRender: true })) {
            destructedAny = true;
        }
    }

    if (stateChanged || destructedAny) {
        saveVFSToDB(true);
        renderHostExplorer();
        broadcastTree();
        if (!destructedAny && remainingToastMsg) showToast(remainingToastMsg);
    }
}

// 1-second ticker for live countdown badges & automatic timed expiration
setInterval(() => {
    const now = Date.now();
    // 1. Update live countdown badges in DOM (both Host and Guest)
    const timerBadges = document.querySelectorAll('.burn-timer-val[data-burn-expires]');
    timerBadges.forEach(el => {
        const exp = Number(el.getAttribute('data-burn-expires')) || 0;
        if (exp > 0) {
            el.textContent = `⏱️ ${formatBurnRemaining(exp - now)}`;
        }
    });

    // 2. Host checks VFS tree for expired timed files/folders
    if (isHost && vfs && vfs.root) {
        const expiredNodes = [];
        function findExpired(dir) {
            if (!dir || !Array.isArray(dir.children)) return;
            for (const ch of dir.children) {
                if (ch.burnExpiresAt && now >= ch.burnExpiresAt) {
                    expiredNodes.push(ch);
                } else if (ch.type === 'folder') {
                    findExpired(ch);
                }
            }
        }
        findExpired(vfs.root);
        for (const expNode of expiredNodes) {
            executeNodeSelfDestruct(expNode, 'Self-destruct timer expired');
        }
    }
}, 1000);

let activeBurnModalTargetId = null;
const burnProtocolModal = document.getElementById('burn-protocol-modal');
const burnProtocolTargetName = document.getElementById('burn-protocol-target-name');
const burnMaxDownloadsInput = document.getElementById('burn-max-downloads-input');
const burnTimerMinutesInput = document.getElementById('burn-timer-minutes-input');
const btnArmBurnProtocol = document.getElementById('btn-arm-burn-protocol');
const btnDisarmBurnProtocol = document.getElementById('btn-disarm-burn-protocol');
const btnCancelBurnProtocol = document.getElementById('btn-cancel-burn-protocol');
const btnCloseBurnProtocol = document.getElementById('btn-close-burn-protocol');

function syncBurnModalPresets() {
    const dlRaw = parseFloat(burnMaxDownloadsInput ? burnMaxDownloadsInput.value : '0');
    const dlVal = (!isNaN(dlRaw) && dlRaw >= 0 && Number.isInteger(dlRaw)) ? String(dlRaw) : '';
    document.querySelectorAll('.burn-dl-preset').forEach(btn => {
        btn.classList.toggle('active', dlVal !== '' && btn.getAttribute('data-dl') === dlVal);
    });
    const minsRaw = parseFloat(burnTimerMinutesInput ? burnTimerMinutesInput.value : '0');
    const minsVal = (!isNaN(minsRaw) && minsRaw >= 0 && Number.isInteger(minsRaw)) ? String(minsRaw) : '';
    document.querySelectorAll('.burn-timer-preset').forEach(btn => {
        btn.classList.toggle('active', minsVal !== '' && btn.getAttribute('data-mins') === minsVal);
    });
}

function openBurnProtocolModal(targetId) {
    const isClientMode = typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open && !isHost;
    const node = isClientMode ? findClientNode(clientVFS, targetId) : vfs.findNode(targetId);
    if (!node || node.id === 'root') return;

    activeBurnModalTargetId = targetId;
    if (burnProtocolTargetName) {
        burnProtocolTargetName.textContent = `${node.type === 'folder' ? '📁 ' : '📄 '}${node.name}`;
    }

    const isArmed = !!(node.isBurn || node.burnMaxDownloads || node.burnExpiresAt);
    const currentMaxDl = (Number(node.burnMaxDownloads) || 0) > 0
        ? Math.max(1, Number(node.burnMaxDownloads) - (Number(node.burnDownloadsCount) || 0))
        : (isArmed && !node.burnExpiresAt ? 1 : (isArmed ? 0 : 1));
    const currentRemMins = (node.burnExpiresAt && node.burnExpiresAt > Date.now())
        ? Math.max(1, Math.ceil((node.burnExpiresAt - Date.now()) / 60000))
        : 0;

    if (burnMaxDownloadsInput) burnMaxDownloadsInput.value = String(currentMaxDl);
    if (burnTimerMinutesInput) burnTimerMinutesInput.value = String(currentRemMins);
    if (btnDisarmBurnProtocol) {
        btnDisarmBurnProtocol.classList.toggle('hidden', !isArmed);
    }
    syncBurnModalPresets();

    if (burnProtocolModal) {
        burnProtocolModal.classList.remove('hidden');
    }
}

function closeBurnProtocolModal() {
    activeBurnModalTargetId = null;
    if (burnProtocolModal) burnProtocolModal.classList.add('hidden');
}

document.querySelectorAll('.burn-dl-preset').forEach(btn => {
    btn.addEventListener('click', () => {
        if (burnMaxDownloadsInput) {
            burnMaxDownloadsInput.value = btn.getAttribute('data-dl') || '0';
            syncBurnModalPresets();
        }
    });
});

document.querySelectorAll('.burn-timer-preset').forEach(btn => {
    btn.addEventListener('click', () => {
        if (burnTimerMinutesInput) {
            burnTimerMinutesInput.value = btn.getAttribute('data-mins') || '0';
            syncBurnModalPresets();
        }
    });
});

if (burnMaxDownloadsInput) burnMaxDownloadsInput.addEventListener('input', syncBurnModalPresets);
if (burnTimerMinutesInput) burnTimerMinutesInput.addEventListener('input', syncBurnModalPresets);
if (btnCloseBurnProtocol) btnCloseBurnProtocol.addEventListener('click', closeBurnProtocolModal);
if (btnCancelBurnProtocol) btnCancelBurnProtocol.addEventListener('click', closeBurnProtocolModal);

if (btnArmBurnProtocol) {
    btnArmBurnProtocol.addEventListener('click', () => {
        if (!activeBurnModalTargetId) return;
        const maxDownloads = Math.max(0, parseInt(burnMaxDownloadsInput ? burnMaxDownloadsInput.value : '0', 10) || 0);
        const timerMinutes = Math.max(0, parseFloat(burnTimerMinutesInput ? burnTimerMinutesInput.value : '0') || 0);
        if (maxDownloads === 0 && timerMinutes === 0) {
            showToast("Select a download limit or expiration timer (or click Disarm).");
            return;
        }
        const targetId = activeBurnModalTargetId;
        closeBurnProtocolModal();

        if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open && !isHost) {
            if (!myPermissions || (!myPermissions.upload && !myPermissions.edit)) {
                showToast('Permission required: Host upload/edit permission needed.');
                return;
            }
            hostConnection.send({
                type: 'CLIENT_SET_BURN_POLICY',
                id: targetId,
                isBurn: true,
                maxDownloads,
                timerMinutes
            });
            showToast("🔥 Burn / Self-Destruct Protocol Armed!");
            return;
        }

        const node = vfs.findNode(targetId);
        if (node) {
            applyNodeBurnPolicy(node, { isBurn: true, maxDownloads, timerMinutes });
            saveVFSToDB(true);
            renderHostExplorer();
            broadcastTree();
            const summary = [
                maxDownloads > 0 ? `${maxDownloads} download${maxDownloads === 1 ? '' : 's'}` : null,
                timerMinutes > 0 ? `${timerMinutes}m timer` : null
            ].filter(Boolean).join(' + ');
            showToast(`🔥 Burn Protocol Armed on "${node.name}" (${summary})`);
        }
    });
}

if (btnDisarmBurnProtocol) {
    btnDisarmBurnProtocol.addEventListener('click', () => {
        if (!activeBurnModalTargetId) return;
        const targetId = activeBurnModalTargetId;
        closeBurnProtocolModal();

        if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open && !isHost) {
            hostConnection.send({
                type: 'CLIENT_SET_BURN_POLICY',
                id: targetId,
                isBurn: false,
                maxDownloads: 0,
                timerMinutes: 0
            });
            showToast("Burn Protocol Disarmed");
            return;
        }

        const node = vfs.findNode(targetId);
        if (node) {
            applyNodeBurnPolicy(node, { isBurn: false });
            saveVFSToDB();
            renderHostExplorer();
            broadcastTree();
            showToast(`Burn Protocol Disarmed on "${node.name}"`);
        }
    });
}

const ctxBurn = document.getElementById('ctx-burn');
if (ctxBurn) {
    ctxBurn.addEventListener('click', () => {
        if (!contextTargetId) return;
        const targetId = contextTargetId;
        contextTargetId = null;
        closeContextMenu();
        openBurnProtocolModal(targetId);
    });
}

ctxDelete.addEventListener('click', async () => {
    if (!contextTargetId) return;
    
    const isTargetSelected = isHost ? selectedNodes.has(contextTargetId) : clientSelectedNodes.has(contextTargetId);
    const targetIds = (isTargetSelected && (isHost ? selectedNodes.size : clientSelectedNodes.size) > 1)
        ? Array.from(isHost ? selectedNodes : clientSelectedNodes)
        : [contextTargetId];
    const count = targetIds.length;
    
    if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) {
        if (!myPermissions || !myPermissions.delete) return showToast("Host delete permission required.", "warning");
        const promptMsg = count > 1 ? `Permanently delete ${count} selected items?` : "Are you sure you want to delete this?";
        if (await cyberConfirm(promptMsg, "CONFIRM DELETION", true)) {
            targetIds.forEach(id => hostConnection.send({ type: 'CLIENT_DELETE_NODE', id }));
            clientSelectedNodes.clear();
            contextTargetId = null;
            closeContextMenu();
            updateBatchBar();
            showToast(`Deletion request sent for ${count} item${count > 1 ? 's' : ''}`);
        }
        return;
    }
    
    const node = vfs.findNode(contextTargetId);
    const promptMsg = count > 1 ? `Permanently delete ${count} selected items?` : `Delete "${node ? node.name : 'item'}" permanently?`;
    if (await cyberConfirm(promptMsg, "CONFIRM DELETION", true)) {
        deleteHostNodesByIds(targetIds);
        selectedNodes.clear();
        contextTargetId = null;
        closeContextMenu();
        saveVFSToDB();
        renderHostExplorer();
        broadcastTree();
        updateBatchBar();
        showToast(`Deleted ${count} item${count > 1 ? 's' : ''}`);
    }
});


const ctxDeaddrop = document.getElementById('ctx-deaddrop');
if (ctxDeaddrop) {
    ctxDeaddrop.addEventListener('click', () => {
        if (!contextTargetId) return;
        const targetId = contextTargetId;
        contextTargetId = null;
        const node = vfs.findNode(targetId);
        if (node) {
            if (!node.isHidden && node.isNuclear) {
                showToast("Disarm the Nuclear Vault before concealing as a Dead Drop.");
                closeContextMenu();
                return;
            }
            node.isHidden = !node.isHidden;
            saveVFSToDB();
            renderHostExplorer();
            broadcastTree();
        }
        closeContextMenu();
    });
}

// --- MULTI-SELECTION & BATCH ACTIONS SYSTEM ---
function updateBatchBar() {
    const bar = document.getElementById('batch-actions-bar');
    const countText = document.getElementById('batch-count-text');
    if (!bar || !countText) return;
    
    const count = isHost ? selectedNodes.size : (typeof clientSelectedNodes !== 'undefined' ? clientSelectedNodes.size : 0);
    if (count > 0) {
        countText.textContent = `${count} SELECTED`;
        bar.classList.remove('hidden');
    } else {
        bar.classList.add('hidden');
    }
}

function clearAllSelection() {
    selectedNodes.clear();
    if (typeof clientSelectedNodes !== 'undefined') clientSelectedNodes.clear();
    document.querySelectorAll('.file-item.selected').forEach(el => el.classList.remove('selected'));
    updateBatchBar();
}

function openBatchMoveModal() {
    const list = document.getElementById('batch-move-folder-list');
    const modal = document.getElementById('batch-move-modal');
    const countText = document.getElementById('batch-move-count-text');
    if (!list || !modal) return;
    
    const count = isHost ? selectedNodes.size : (typeof clientSelectedNodes !== 'undefined' ? clientSelectedNodes.size : 0);
    if (count === 0) return;
    if (countText) countText.textContent = `${count} item${count > 1 ? 's' : ''}`;
    
    list.innerHTML = '';
    
    const rootNode = isHost ? vfs.root : clientVFS;
    const currentSelected = isHost ? selectedNodes : clientSelectedNodes;
    const folders = [];
    
    function collectFolders(node, path = '') {
        if (!node || node.type !== 'folder') return;
        if (currentSelected.has(node.id)) return;
        
        folders.push({ node, path: path + (node.id === 'root' ? '/ Home' : node.name) });
        if (node.children) {
            node.children.forEach(c => {
                if (c.type === 'folder') collectFolders(c, path + (node.id === 'root' ? '/' : node.name + '/'));
            });
        }
    }
    
    collectFolders(rootNode);
    
    if (folders.length === 0) {
        list.innerHTML = '<div style="color: var(--text-muted); padding: 12px; text-align: center;">No eligible destination folders found.</div>';
    } else {
        folders.forEach(f => {
            const btn = document.createElement('button');
            btn.className = 'custom-btn';
            btn.style.cssText = 'text-align: left; padding: 8px 12px; font-size: 0.82rem; border-color: rgba(255,255,255,0.15); display: flex; align-items: center; gap: 8px; width: 100%; cursor: pointer;';
            btn.innerHTML = `<span style="color: var(--neon-blue);">📁</span> <span style="font-family: var(--font-mono); color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(f.path)}</span>`;
            
            btn.addEventListener('click', async () => {
                modal.classList.add('hidden');
                const targetFolderId = f.node.id;
                
                if (isHost) {
                    let moved = 0;
                    const idsToMove = Array.from(selectedNodes);
                    for (const id of idsToMove) {
                        if (id !== targetFolderId && await moveNode(id, targetFolderId, false)) moved++;
                    }
                    if (moved > 0) {
                        selectedNodes.clear();
                        await saveVFSToDB();
                        renderHostExplorer();
                        broadcastTree();
                        updateBatchBar();
                        showToast(`Moved ${moved} item${moved > 1 ? 's' : ''} to ${f.node.name || 'folder'}`, "success");
                    }
                } else {
                    if (!myPermissions || !myPermissions.delete) {
                        return showToast("Host delete permission required to move files.", "warning");
                    }
                    let countSent = 0;
                    clientSelectedNodes.forEach(id => {
                        if (id !== targetFolderId && hostConnection && hostConnection.open) {
                            hostConnection.send({ type: 'CLIENT_MOVE_NODE', id, targetFolderId });
                            countSent++;
                        }
                    });
                    clientSelectedNodes.clear();
                    updateBatchBar();
                    showToast(`Move request sent for ${countSent} item${countSent > 1 ? 's' : ''}`, "success");
                }
            });
            
            list.appendChild(btn);
        });
    }
    
    modal.classList.remove('hidden');
}

// Batch Actions Buttons wiring
const btnBatchSelectAll = document.getElementById('btn-batch-select-all');
const btnBatchClear = document.getElementById('btn-batch-clear');
const btnBatchDelete = document.getElementById('btn-batch-delete');
const btnBatchMove = document.getElementById('btn-batch-move');
const btnBatchDownload = document.getElementById('btn-batch-download');
const btnCloseBatchMove = document.getElementById('btn-close-batch-move');
const btnCancelBatchMove = document.getElementById('btn-cancel-batch-move');
const batchMoveModal = document.getElementById('batch-move-modal');

if (btnBatchClear) btnBatchClear.addEventListener('click', clearAllSelection);
if (btnBatchMove) btnBatchMove.addEventListener('click', openBatchMoveModal);
if (btnCloseBatchMove && batchMoveModal) btnCloseBatchMove.addEventListener('click', () => batchMoveModal.classList.add('hidden'));
if (btnCancelBatchMove && batchMoveModal) btnCancelBatchMove.addEventListener('click', () => batchMoveModal.classList.add('hidden'));

if (btnBatchSelectAll) {
    btnBatchSelectAll.addEventListener('click', () => {
        if (isHost) {
            document.querySelectorAll('#host-file-grid .file-item').forEach(el => {
                if (el.dataset.id) {
                    selectedNodes.add(el.dataset.id);
                    el.classList.add('selected');
                }
            });
            updateBatchBar();
        } else {
            document.querySelectorAll('#client-file-grid .file-item').forEach(el => {
                if (el.dataset.id) {
                    clientSelectedNodes.add(el.dataset.id);
                    el.classList.add('selected');
                }
            });
            updateBatchBar();
        }
    });
}

if (btnBatchDelete) {
    btnBatchDelete.addEventListener('click', async () => {
        const count = isHost ? selectedNodes.size : (typeof clientSelectedNodes !== 'undefined' ? clientSelectedNodes.size : 0);
        if (count === 0) return;
        
        if (isHost) {
            if (await cyberConfirm(`Permanently delete ${count} selected item${count > 1 ? 's' : ''}?`, "CONFIRM BATCH DELETE", true)) {
                deleteHostNodesByIds(Array.from(selectedNodes));
                selectedNodes.clear();
                saveVFSToDB();
                renderHostExplorer();
                broadcastTree();
                updateBatchBar();
                showToast(`Deleted ${count} item${count > 1 ? 's' : ''}`, "info");
            }
        } else {
            if (!myPermissions || !myPermissions.delete) {
                return showToast("Host delete permission required.", "warning");
            }
            if (await cyberConfirm(`Request Host to permanently delete ${count} selected item${count > 1 ? 's' : ''}?`, "CONFIRM BATCH DELETE", true)) {
                clientSelectedNodes.forEach(id => {
                    if (hostConnection && hostConnection.open) {
                        hostConnection.send({ type: 'CLIENT_DELETE_NODE', id });
                    }
                });
                clientSelectedNodes.clear();
                renderClientExplorer();
                updateBatchBar();
                showToast(`Deletion request sent for ${count} items`, "info");
            }
        }
    });
}

if (btnBatchDownload) {
    btnBatchDownload.addEventListener('click', async () => {
        if (isHost) {
            const isBurnNode = (n) => (window.LocalCastVault && typeof window.LocalCastVault.isNodeBurnProtected === 'function')
                ? window.LocalCastVault.isNodeBurnProtected(n)
                : !!(n && (n.isBurn || n.burnMaxDownloads || n.burnExpiresAt));
            const filesToZip = [];
            let skippedBurnCount = 0;
            selectedNodes.forEach(id => {
                const node = vfs.findNode(id);
                if (node && node.type === 'file' && (node.fileObj || node.isNative)) {
                    if (isBurnNode(node)) {
                        skippedBurnCount++;
                    } else {
                        filesToZip.push(node);
                    }
                }
            });
            if (filesToZip.length === 0) {
                return showToast(skippedBurnCount > 0 ? "Burn-protected files are excluded from bulk ZIPs. Download them individually." : "No downloadable files selected.", "warning");
            }
            
            showToast(`Preparing download for ${filesToZip.length} file${filesToZip.length === 1 ? '' : 's'}...`, "info");
            try {
                const zip = await createLocalCastArchive();
                for (const f of filesToZip) {
                    const decryptedObj = await getDecryptedFileObj(f);
                    if (decryptedObj) zip.file(f.name, decryptedObj);
                }
                const blob = await zip.generateAsync({ type: 'blob' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `localcast-selected-${Date.now()}.zip`;
                document.body.appendChild(a);
                a.click();
                setTimeout(() => {
                    if (a.parentNode) document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                }, 10000);
                showToast("Download started!", "success");
            } catch(e) {
                console.error("Batch zip error:", e);
                showToast("Download compression failed", "error");
            }
        } else {
            const fileIds = Array.from(clientSelectedNodes).filter(id => {
                const n = findClientNode(clientVFS, id);
                return n && n.type === 'file';
            });
            if (fileIds.length === 0) return showToast("No downloadable files selected.", "warning");
            showToast(`Requesting ${fileIds.length} file${fileIds.length > 1 ? 's' : ''}...`, "info");
            fileIds.forEach((id, i) => {
                setTimeout(() => {
                    if (hostConnection && hostConnection.open) {
                        hostConnection.send({ type: 'REQUEST_FILE', id });
                    }
                }, i * 350);
            });
        }
    });
}

if (btnSelectModeHost) {
    btnSelectModeHost.addEventListener('click', () => {
        isSelectModeHost = !isSelectModeHost;
        btnSelectModeHost.classList.toggle('active', isSelectModeHost);
        syncExplorerChromeA11y();
        if (hostExplorerGrid) hostExplorerGrid.classList.toggle('select-mode-active', isSelectModeHost);
        if (!isSelectModeHost) {
            selectedNodes.clear();
            document.querySelectorAll('#host-file-grid .file-item.selected').forEach(el => el.classList.remove('selected'));
            updateBatchBar();
        } else {
            showToast("Multi-Select Mode ON: Click items to select", "info");
        }
    });
}

if (btnSelectModeClient) {
    btnSelectModeClient.addEventListener('click', () => {
        isSelectModeClient = !isSelectModeClient;
        btnSelectModeClient.classList.toggle('active', isSelectModeClient);
        syncExplorerChromeA11y();
        if (clientExplorerGrid) clientExplorerGrid.classList.toggle('select-mode-active', isSelectModeClient);
        if (!isSelectModeClient) {
            clientSelectedNodes.clear();
            document.querySelectorAll('#client-file-grid .file-item.selected').forEach(el => el.classList.remove('selected'));
            updateBatchBar();
        } else {
            showToast("Multi-Select Mode ON: Click items to select", "info");
        }
    });
}

if (hostExplorerGrid) {
    hostExplorerGrid.addEventListener('click', (e) => {
        if (e.target === hostExplorerGrid) {
            if (!isSelectModeHost) clearAllSelection();
        }
    });
}

if (clientExplorerGrid) {
    clientExplorerGrid.addEventListener('click', (e) => {
        if (e.target === clientExplorerGrid) {
            if (!isSelectModeClient) clearAllSelection();
        }
    });
}

// Global Drop Zone
document.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
});
document.addEventListener('drop', async (e) => {
    e.preventDefault();
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) {
        return;
    }
    
    const files = [];
    const emptyFolders = [];
    async function traverseFileTree(item, path = '') {
        if (item.isFile) {
            const file = await new Promise((resolve) => {
                item.file(resolve, (err) => { console.warn("File err:", err); resolve(null); });
            });
            if (file) {
                Object.defineProperty(file, 'webkitRelativePath', { value: path + file.name });
                files.push(file);
            }
        } else if (item.isDirectory) {
            const dirReader = item.createReader();
            const readEntriesBatch = () => new Promise((resolve) => {
                dirReader.readEntries((entries) => resolve(entries || []), (err) => { console.warn("Dir err:", err); resolve([]); });
            });
            let allEntries = [];
            let batch = await readEntriesBatch();
            while (batch && batch.length > 0) {
                allEntries = allEntries.concat(batch);
                batch = await readEntriesBatch();
            }
            if (allEntries.length === 0) {
                emptyFolders.push(path + item.name);
            } else {
                for (let i = 0; i < allEntries.length; i++) {
                    await traverseFileTree(allEntries[i], path + item.name + '/');
                }
            }
        }
    }
    
    const dtFiles = [];
    if (e.dataTransfer.files) {
        for (let i = 0; i < e.dataTransfer.files.length; i++) {
            dtFiles.push(e.dataTransfer.files[i]);
        }
    }
    
    if (e.dataTransfer.items) {
        const entries = [];
        for (let i = 0; i < e.dataTransfer.items.length; i++) {
            try {
                if (typeof e.dataTransfer.items[i].webkitGetAsEntry === 'function') {
                    const item = e.dataTransfer.items[i].webkitGetAsEntry();
                    if (item) entries.push(item);
                }
            } catch(err) { console.warn("Drop item extraction error:", err); }
        }
        for (const entry of entries) {
            try {
                await traverseFileTree(entry);
            } catch(err) { console.warn("Tree traversal error:", err); }
        }
    }
    
    if (files.length === 0 && dtFiles.length > 0) {
        for (let i = 0; i < dtFiles.length; i++) {
            files.push(dtFiles[i]);
        }
    }
    
    if (emptyFolders.length > 0) {
        if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) {
            const parentId = clientCurrentDir ? clientCurrentDir.id : 'root';
            for (const folderPath of emptyFolders) {
                const cleanPath = folderPath.split('/').map(p => p.trim()).filter(p => p && p !== '.' && p !== '..').join('/');
                if (cleanPath) {
                    hostConnection.send({ type: 'CLIENT_CREATE_FOLDER', name: cleanPath, targetFolderId: parentId });
                }
            }
        } else if (typeof vfs !== 'undefined' && vfs.currentDir) {
            for (const folderPath of emptyFolders) {
                const parts = folderPath.split('/').map(p => p.trim()).filter(p => p && p !== '.' && p !== '..');
                let current = vfs.currentDir;
                for (const part of parts) {
                    let existing = current.children.find(c => c.type === 'folder' && c.name === part);
                    if (!existing) {
                        existing = { id: 'folder_' + Math.random().toString(36).substr(2, 9), name: part, type: 'folder', children: [], parent: current, createdAt: Date.now() };
                        vfs.addNode(current, existing);
                    }
                    current = existing;
                }
            }
            saveVFSToDB();
            renderHostExplorer();
            broadcastTree();
        }
    }

    if (files.length === 0 && emptyFolders.length > 0) {
        if (typeof showToast === 'function') showToast(`Created ${emptyFolders.length} folder(s)`);
        return;
    }

    if (files.length === 0) {
        if (typeof showToast === 'function') showToast("Drop received, but no valid files found. (If dragging from Mac Photos, drag to Desktop first!)");
        return;
    }
    
    if (typeof showToast === 'function') showToast(`Processing ${files.length} dragged items...`);
    
    if (files.length > 0) {
        if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) {
            // Guest drop
            if (typeof processClientFiles === 'function') processClientFiles(files);
        } else {
            // Host drop
            processFiles(files);
        }
    }
});

ctxRename.addEventListener('click', async () => {
    if (!contextTargetId) return;
    const targetId = contextTargetId;
    contextTargetId = null;
    closeContextMenu();
    
    if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) {
        const node = findClientNode(clientVFS, targetId);
        const newName = await cyberPrompt("Enter new name:", node ? node.name : "", "RENAME ITEM");
        if (newName && newName.trim()) {
            hostConnection.send({ type: 'CLIENT_RENAME_NODE', id: targetId, newName: newName.trim() });
        }
        return;
    }
    
    const node = vfs.findNode(targetId);
    if (node) {
        const newName = await cyberPrompt("Enter new name:", node.name, "RENAME ITEM");
        if (newName && newName.trim()) {
            node.name = newName.trim();
            saveVFSToDB();
            renderHostExplorer();
            broadcastTree();
            showToast("Item renamed");
        }
    }
});

// --- END V14 LOGIC ---


async function initDB() {
    if (!isHost) return;
    if (typeof localforage !== 'undefined') {
        try {
            if (!vfs.root.children || vfs.root.children.length === 0) {
                const savedRoot = await localforage.getItem("vfs_root");
                if (savedRoot) {
                    vfs.root = savedRoot;
                    vfs.currentDir = vfs.root;
                    function reattachParents(node, parent) {
                        node.parent = parent;
                        if (node.children) {
                            node.children.forEach(child => reattachParents(child, node));
                        }
                    }
                    reattachParents(vfs.root, null);
                    // Prune any burn timers that expired while offline before broadcasting TREE
                    const nowBoot = Date.now();
                    function pruneExpiredOnBoot(dir) {
                        if (!dir || !Array.isArray(dir.children)) return false;
                        let modified = false;
                        dir.children = dir.children.filter(ch => {
                            if (ch) {
                                const hasDlLimit = (Number(ch.burnMaxDownloads) || 0) > 0 || (ch.isBurn && !ch.burnExpiresAt);
                                const maxDl = (Number(ch.burnMaxDownloads) || 0) > 0 ? Number(ch.burnMaxDownloads) : (hasDlLimit ? 1 : 0);
                                const expiredByDl = hasDlLimit && (Number(ch.burnDownloadsCount) || 0) >= maxDl;
                                if ((ch.burnExpiresAt && nowBoot >= ch.burnExpiresAt) || expiredByDl) {
                                    modified = true;
                                    return false;
                                }
                            }
                            if (ch && ch.type === 'folder' && pruneExpiredOnBoot(ch)) modified = true;
                            return true;
                        });
                        return modified;
                    }
                    const timestampsBackfilled = ensureMissingNodeTimestamps(vfs.root);
                    if (pruneExpiredOnBoot(vfs.root) || timestampsBackfilled) {
                        await saveVFSToDB(true);
                    }
                }
            }
        } catch (e) {
            console.error("Failed to init DB", e);
        }
    }
}

async function initLogic() {
    // START DYNAMIC CYBER BOOT SEQUENCE
    const bootElement = document.getElementById('boot-sequence');
    const bootTerminal = document.getElementById('boot-terminal');
    const btnSkipBoot = document.getElementById('btn-skip-boot');
    const btnBootMute = document.getElementById('btn-boot-mute');
    
    let bootCompleted = false;

    // Check sound mute state
    let isSoundMuted = localStorage.getItem('localcast_sound_muted') === 'true';
    if (btnBootMute) {
        btnBootMute.addEventListener('click', (e) => {
            e.stopPropagation();
            isSoundMuted = !isSoundMuted;
            localStorage.setItem('localcast_sound_muted', isSoundMuted);
            showToast(isSoundMuted ? "Audio feedback muted" : "Audio feedback enabled");
            btnBootMute.style.color = isSoundMuted ? 'var(--text-muted)' : 'var(--neon-blue)';
        });
        if (isSoundMuted) btnBootMute.style.color = 'var(--text-muted)';
    }

    const flyingFilesContainer = document.querySelector('.flying-files-container');
    if (flyingFilesContainer) {
        for (let i = 0; i < 40; i++) {
            const file = document.createElement('div');
            file.className = 'flying-file';
            file.style.setProperty('--startX', (Math.random() * 200 - 100) + 'vw');
            file.style.setProperty('--startY', (Math.random() * 200 - 100) + 'vh');
            file.style.setProperty('--endX', (Math.random() * 200 - 100) + 'vw');
            file.style.setProperty('--endY', (Math.random() * 200 - 100) + 'vh');
            file.style.setProperty('--rotX', (Math.random() * 720 - 360) + 'deg');
            file.style.setProperty('--rotY', (Math.random() * 720 - 360) + 'deg');
            file.style.animationDuration = (2 + Math.random() * 3) + 's';
            file.style.animationDelay = (Math.random() * 2) + 's';
            flyingFilesContainer.appendChild(file);
        }
    }

    const logSteps = [
        { text: '> [SYS_INIT] Initializing Zero-Knowledge Cryptographic Engine...', class: 'boot-line' },
        { text: '> [KEY_GEN] AES-GCM 256-bit ephemeral keys derived via PBKDF2.', class: 'boot-line accent' },
        { text: '> [ICE_MESH] Calibrating WebRTC DataMesh & Swarm Router...', class: 'boot-line' },
        { text: '> [VFS_MOUNT] Mounting IndexedDB Virtual Encrypted Storage...', class: 'boot-line' },
        { text: '> [RADAR_CAL] Aligning Proximity Radar & Peer Discovery Protocol...', class: 'boot-line' },
        { text: '> [READY] Mesh Active. Zero-Knowledge Handshake Established.', class: 'boot-line success' }
    ];

    const finishBoot = (instant = false) => {
        if (bootCompleted) return;
        bootCompleted = true;
        if (window.LocalCastSettings) window.LocalCastSettings.markVisited();
        if (bootElement) {
            bootElement.classList.add('inactive');
            if (!instant) playCyberChime(1046.5, 'triangle', 0.25);
            setTimeout(() => {
                if (bootElement.parentNode) bootElement.remove();
            }, instant ? 10 : 320);
        }
    };

    if (btnSkipBoot) {
        btnSkipBoot.addEventListener('click', () => finishBoot(false));
    }
    window.addEventListener('keydown', (e) => {
        if (!bootCompleted && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) finishBoot(false);
    }, { once: true });

    const shouldAnimateBoot = window.LocalCastSettings ? window.LocalCastSettings.shouldShowBootSequence() : true;
    if (!shouldAnimateBoot) {
        finishBoot(true);
    } else if (bootTerminal) {
        (async () => {
            try {
                const shortSteps = [
                    { text: '> [LOCAL-CAST] Initializing encrypted P2P WebRTC engine...', class: 'boot-line' },
                    { text: '> [CRYPTO] ECDH P-256 + AES-GCM-256 + SHA-256 integrity active.', class: 'boot-line accent' },
                    { text: '> [READY] Workspace ready. Checking room connection…', class: 'boot-line success' }
                ];
                for (let i = 0; i < shortSteps.length; i++) {
                    if (bootCompleted) break;
                    const step = shortSteps[i];
                    const line = document.createElement('div');
                    line.className = step.class;
                    line.textContent = step.text;
                    bootTerminal.appendChild(line);
                    bootTerminal.scrollTop = bootTerminal.scrollHeight;
                    await new Promise(r => setTimeout(r, 140));
                }
                await new Promise(r => setTimeout(r, 180));
            } catch(e) {}
            finishBoot(false);
        })();
    } else {
        finishBoot(true);
    }

    try {
        await initDB();
    } catch(e) {
        console.warn("DB init warning:", e);
    }
    
    if (urlParams && urlParams.get('share_error') === '1') {
        showToast('Shared files could not be saved locally (storage full or blocked). Try uploading manually.', 'warning');
    }

    if (magicPeerId && magicFileId) {
        if (!localStorage.getItem('localcast_alias')) {
            showGuestOnboardingModal();
        } else {
            initApp();
        }
    } else if (roomCode) {
        if (!localStorage.getItem('localcast_alias')) {
            showGuestOnboardingModal();
        } else {
            initApp();
        }
    } else {
        initApp();
    }
}
let logicInitialized = false;
function triggerInitLogic() {
    if (logicInitialized) return;
    logicInitialized = true;
    initLogic();
}

if (document.readyState === 'complete' || document.readyState === 'interactive') {
    triggerInitLogic();
} else {
    document.addEventListener('DOMContentLoaded', triggerInitLogic);
    window.addEventListener('load', triggerInitLogic);
}


// --- GUEST PROFILE LOGIC (1-CLICK ONBOARDING) ---
const profileModal = document.getElementById('profile-modal');
const profileNameInput = document.getElementById('profile-name-input');
const avatarInput = document.getElementById('profile-avatar-input');
let guestAvatar = sanitizeAvatarUrl(localStorage.getItem('localcast_avatar')) || '';
let guestAlias = localStorage.getItem('localcast_alias') || '';
let guestColor = localStorage.getItem('localcast_color') || '#00f0ff';

const RANDOM_CYBER_IDENTITIES = [
    { name: 'Neon Fox', emoji: '🦊', color: '#00f0ff' },
    { name: 'Cyber Otter', emoji: '🦦', color: '#39ff14' },
    { name: 'Cosmic Hawk', emoji: '🦅', color: '#b026ff' },
    { name: 'Solar Wolf', emoji: '🐺', color: '#fcee0a' },
    { name: 'Quantum Panda', emoji: '🐼', color: '#00f0ff' },
    { name: 'Hyper Lynx', emoji: '🐱', color: '#ff003c' },
    { name: 'Astral Falcon', emoji: '🦅', color: '#00f0ff' },
    { name: 'Velvet Tiger', emoji: '🐯', color: '#fcee0a' },
    { name: 'Turbo Cheetah', emoji: '🐆', color: '#39ff14' },
    { name: 'Shadow Viper', emoji: '🐍', color: '#ff003c' },
    { name: 'Echo Dolphin', emoji: '🐬', color: '#00f0ff' },
    { name: 'Crypto Owl', emoji: '🦉', color: '#b026ff' }
];

let currentSuggestedIdentity = null;

function generateSuggestedIdentity() {
    const pick = RANDOM_CYBER_IDENTITIES[Math.floor(Math.random() * RANDOM_CYBER_IDENTITIES.length)];
    const num = Math.floor(10 + Math.random() * 89);
    return {
        name: `${pick.name} ${num}`,
        emoji: pick.emoji,
        color: pick.color
    };
}

function createEmojiAvatarDataUrl(emoji, bgColor = '#0b0f19', borderColor = '#00f0ff') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="64" fill="${bgColor}"/><circle cx="64" cy="64" r="60" fill="none" stroke="${borderColor}" stroke-width="4"/><text x="50%" y="54%" font-size="64" text-anchor="middle" dominant-baseline="central">${emoji}</text></svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function updateSuggestedIdentityUI(identity) {
    currentSuggestedIdentity = identity;
    const suggestedNameEl = document.getElementById('profile-suggested-name');
    const quickJoinLabel = document.getElementById('btn-quick-join-label');
    const previewEl = document.getElementById('profile-avatar-preview');
    if (suggestedNameEl) suggestedNameEl.textContent = `${identity.name} ${identity.emoji}`;
    if (quickJoinLabel) quickJoinLabel.textContent = `JOIN AS ${identity.name.toUpperCase()}`;
    if (profileNameInput) profileNameInput.value = `${identity.name} ${identity.emoji}`;
    if (previewEl && !guestAvatar) {
        previewEl.textContent = identity.emoji;
        previewEl.style.borderColor = identity.color;
        previewEl.style.boxShadow = `0 0 20px ${identity.color}55`;
    }
}

function showGuestOnboardingModal(isEditing = false) {
    if (!profileModal) return;
    if (!currentSuggestedIdentity) {
        updateSuggestedIdentityUI(generateSuggestedIdentity());
    }
    if (isEditing && guestAlias && profileNameInput) {
        profileNameInput.value = guestAlias;
    }
    const btnCloseProfile = document.getElementById('btn-close-profile');
    if (btnCloseProfile) {
        btnCloseProfile.classList.toggle('hidden', !isEditing && !(hostConnection && hostConnection.open));
    }
    profileModal.classList.remove('hidden');
}

const avatarPreview = document.getElementById('profile-avatar-preview');
if (avatarPreview) {
    if (guestAvatar) {
        avatarPreview.style.backgroundImage = `url('${guestAvatar}')`;
        avatarPreview.innerHTML = '';
        avatarPreview.style.borderColor = 'var(--neon-green)';
    }
    avatarPreview.addEventListener('click', () => avatarInput.click());
    avatarInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const MAX_SIZE = 128;
                let width = img.width; let height = img.height;
                if (width > height) { if (width > MAX_SIZE) { height *= MAX_SIZE / width; width = MAX_SIZE; } }
                else { if (height > MAX_SIZE) { width *= MAX_SIZE / height; height = MAX_SIZE; } }
                canvas.width = width; canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                guestAvatar = canvas.toDataURL('image/jpeg', 0.8);
                avatarPreview.style.backgroundImage = `url('${guestAvatar}')`;
                avatarPreview.innerHTML = '';
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    });
}

const btnQuickJoin = document.getElementById('btn-quick-join');
const btnRerollAlias = document.getElementById('btn-reroll-alias');
const btnToggleProfileCustom = document.getElementById('btn-toggle-profile-custom');
const profileCustomFields = document.getElementById('profile-custom-fields');
const btnSaveProfile = document.getElementById('btn-save-profile');
const btnEditProfile = document.getElementById('btn-edit-profile');

if (profileModal) {
    // 1-Click Join Button
    if (btnQuickJoin) {
        btnQuickJoin.addEventListener('click', () => {
            if (!currentSuggestedIdentity) {
                currentSuggestedIdentity = generateSuggestedIdentity();
            }
            guestAlias = (profileNameInput && profileNameInput.value.trim()) || `${currentSuggestedIdentity.name} ${currentSuggestedIdentity.emoji}`;
            guestColor = currentSuggestedIdentity.color || '#00f0ff';
            if (!guestAvatar) {
                guestAvatar = createEmojiAvatarDataUrl(currentSuggestedIdentity.emoji, '#0b0f19', guestColor);
            }
            localStorage.setItem('localcast_alias', guestAlias);
            window.LocalCastSettings?.set({ deviceName: guestAlias });
            localStorage.setItem('localcast_color', guestColor);
            localStorage.setItem('localcast_avatar', guestAvatar);
            profileModal.classList.add('hidden');
            if (hostConnection && hostConnection.open) {
                hostConnection.send({ type: 'PROFILE_UPDATE', name: guestAlias, color: guestColor, avatar: guestAvatar });
            } else if (!isHost) {
                initApp();
            }
        });
    }

    // Dice Re-roll Identity
    if (btnRerollAlias) {
        btnRerollAlias.addEventListener('click', (e) => {
            e.stopPropagation();
            const newIdent = generateSuggestedIdentity();
            guestAvatar = '';
            if (avatarPreview) {
                avatarPreview.style.backgroundImage = 'none';
            }
            updateSuggestedIdentityUI(newIdent);
        });
    }

    // Toggle Custom Fields
    if (btnToggleProfileCustom && profileCustomFields) {
        btnToggleProfileCustom.addEventListener('click', () => {
            const isHidden = profileCustomFields.classList.toggle('hidden');
            btnToggleProfileCustom.textContent = isHidden ? 'Customize Name & Colors ▾' : 'Hide Customization ▴';
        });
    }

    document.querySelectorAll('.color-swatch').forEach(swatch => {
        swatch.addEventListener('click', () => {
            document.querySelectorAll('.color-swatch').forEach(s => {
                s.classList.remove('selected');
                s.style.borderColor = 'transparent';
            });
            swatch.classList.add('selected');
            swatch.style.borderColor = '#fff';
            guestColor = swatch.dataset.color;
            if (avatarPreview && !avatarPreview.style.backgroundImage) {
                avatarPreview.style.borderColor = guestColor;
            }
        });
    });

    btnSaveProfile.addEventListener('click', () => {
        let val = profileNameInput.value.trim();
        if (!val) {
            val = (currentSuggestedIdentity ? `${currentSuggestedIdentity.name} ${currentSuggestedIdentity.emoji}` : ('Guest_' + Math.floor(Math.random() * 10000)));
        }
        
        guestAlias = val;
        if (!guestAvatar && currentSuggestedIdentity) {
            guestAvatar = createEmojiAvatarDataUrl(currentSuggestedIdentity.emoji, '#0b0f19', guestColor);
        }
        localStorage.setItem('localcast_alias', guestAlias);
        window.LocalCastSettings?.set({ deviceName: guestAlias });
        localStorage.setItem('localcast_color', guestColor);
        localStorage.setItem('localcast_avatar', guestAvatar);
        profileModal.classList.add('hidden');
        if (hostConnection && hostConnection.open) {
            hostConnection.send({ type: 'PROFILE_UPDATE', name: guestAlias, color: guestColor, avatar: guestAvatar });
        } else if (!isHost) {
            initApp();
        }
    });
    
    const btnCloseProfile = document.getElementById('btn-close-profile');
    if (btnCloseProfile) {
        btnCloseProfile.addEventListener('click', () => {
            profileModal.classList.add('hidden');
        });
    }

    if (btnEditProfile) {
        btnEditProfile.addEventListener('click', () => {
            if (profileNameInput) profileNameInput.value = guestAlias;
            if (profileCustomFields) profileCustomFields.classList.remove('hidden');
            document.querySelectorAll('.color-swatch').forEach(s => {
                if (s.dataset.color === guestColor) {
                    s.classList.add('selected');
                    s.style.borderColor = '#fff';
                } else {
                    s.classList.remove('selected');
                    s.style.borderColor = 'transparent';
                }
            });
            showGuestOnboardingModal(true);
        });
    }
}


// --- NATIVE COLLABORATIVE QUICKPAD (P2P E2EE ZERO-KNOWLEDGE SUITE) ---
const scratchpadModal = document.getElementById('scratchpad-modal');
const btnCloseScratchpad = document.getElementById('btn-close-scratchpad');
const btnLiveScratchpad = document.getElementById('btn-live-scratchpad');
const btnScratchpadClient = document.getElementById('btn-scratchpad-client');
const btnScratchpadHeader = document.getElementById('btn-scratchpad-header');
const btnSpPermissions = document.getElementById('btn-sp-permissions');
const spPermissionsPopover = document.getElementById('sp-permissions-popover');
const spGuestList = document.getElementById('sp-guest-list');
const btnSpAllowAll = document.getElementById('btn-sp-allow-all');
const btnSpRevokeAll = document.getElementById('btn-sp-revoke-all');
const spPermCount = document.getElementById('sp-perm-count');
const spHostControls = document.getElementById('sp-host-controls');

// Native Pad DOM Elements
const padTabsList = document.getElementById('pad-tabs-list');
const btnPadAddTab = document.getElementById('btn-pad-add-tab');
const padWorkspace = document.getElementById('pad-workspace');
const padGutter = document.getElementById('pad-gutter');
const padEditor = document.getElementById('pad-editor');
const padEditorWrapper = document.getElementById('pad-editor-wrapper');
const padEditorMirror = document.getElementById('pad-editor-mirror');
const padCursorsContainer = document.getElementById('pad-cursors-container');
const padPreviewPane = document.getElementById('pad-preview-pane');
const btnPadPreview = document.getElementById('btn-pad-preview');
const padPreviewBtnText = document.getElementById('pad-preview-btn-text');
const btnPadCopy = document.getElementById('btn-pad-copy');
const btnPadDownload = document.getElementById('btn-pad-download');
const btnPadLock = document.getElementById('btn-pad-lock');
const padLockBtnText = document.getElementById('pad-lock-btn-text');
const btnPadClear = document.getElementById('btn-pad-clear');
const btnPadNew = document.getElementById('btn-pad-new');
const padPresencePill = document.getElementById('pad-presence-pill');
const padOnlineCount = document.getElementById('pad-online-count');
const padPresencePopover = document.getElementById('pad-presence-popover');
const padParticipantsList = document.getElementById('pad-participants-list');
const padLockBadge = document.getElementById('pad-lock-badge');
const padCursorCoords = document.getElementById('pad-cursor-coords');
const padFileStats = document.getElementById('pad-file-stats');

// Native Pad State
let nativePadState = {
    files: [
        { id: 'f_main', name: 'main.txt', content: '', rev: 0 }
    ],
    activeFileId: 'f_main',
    isLocked: false,
    version: 1
};
let padPeerPresence = {}; // { [peerId]: { name, color, activeFileId, inPad: boolean, lastSeen: timestamp } }
let padPeerCursors = {};  // { [peerId]: { pos, selEnd, fileId, name, color } }
let padPreviewMode = false;
let padSaveDebounce = null;
let padCursorDebounce = null;
let padHeartbeatTimer = null;

// Backwards compatibility variables
let globalScratchpadContent = '';
let globalQuickPadUrl = '';
function generateQuickPadToken() { return ''; }
function getOrCreateQuickPadUrl() { return ''; }
function loadQuickPadUrl() {}
function broadcastQuickPadSession() {}
function closeQuickPadSession() { closeScratchpadModal(); }

// --- Persistence ---
function saveNativePadState() {
    if (!isHost) return;
    if (padSaveDebounce) clearTimeout(padSaveDebounce);
    padSaveDebounce = setTimeout(() => {
        try {
            localStorage.setItem('localcast_native_pad', JSON.stringify({
                files: nativePadState.files,
                activeFileId: nativePadState.activeFileId,
                isLocked: nativePadState.isLocked
            }));
        } catch(e) {}
    }, 350);
}

function loadNativePadState() {
    try {
        const saved = localStorage.getItem('localcast_native_pad');
        if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed && Array.isArray(parsed.files) && parsed.files.length > 0) {
                nativePadState.files = parsed.files;
                nativePadState.activeFileId = parsed.activeFileId || parsed.files[0].id;
                nativePadState.isLocked = !!parsed.isLocked;
            }
        }
    } catch(e) {}
}

// --- Active File & Content Helpers ---
function getActivePadFile() {
    if (!nativePadState.files || nativePadState.files.length === 0) {
        nativePadState.files = [{ id: 'f_main', name: 'main.txt', content: '', rev: 0 }];
        nativePadState.activeFileId = 'f_main';
    }
    let f = nativePadState.files.find(item => item.id === nativePadState.activeFileId);
    if (!f) {
        f = nativePadState.files[0];
        nativePadState.activeFileId = f.id;
    }
    return f;
}

// Minimal fast diff & splice
function computeTextDiff(oldText, newText) {
    if (oldText === newText) return null;
    let start = 0;
    const oldLen = oldText.length;
    const newLen = newText.length;
    while (start < oldLen && start < newLen && oldText[start] === newText[start]) {
        start++;
    }
    let oldEnd = oldLen;
    let newEnd = newLen;
    while (oldEnd > start && newEnd > start && oldText[oldEnd - 1] === newText[newEnd - 1]) {
        oldEnd--;
        newEnd--;
    }
    return {
        start: start,
        length: oldEnd - start,
        text: newText.substring(start, newEnd)
    };
}

function applyTextDiff(currentText, diff) {
    if (!diff) return currentText;
    const start = Math.max(0, Math.min(diff.start, currentText.length));
    const deleteLength = Math.max(0, Math.min(diff.length, currentText.length - start));
    const before = currentText.substring(0, start);
    const after = currentText.substring(start + deleteLength);
    return before + (diff.text || '') + after;
}

// --- Line Numbers & Stats ---
function updatePadLineNumbers() {
    if (!padGutter || !padEditor) return;
    const lines = (padEditor.value.match(/\n/g) || []).length + 1;
    let gutterText = '';
    for (let i = 1; i <= lines; i++) {
        gutterText += i + '\n';
    }
    padGutter.textContent = gutterText;
    padGutter.scrollTop = padEditor.scrollTop;
}

function updatePadStats() {
    if (!padEditor) return;
    const val = padEditor.value;
    const pos = padEditor.selectionStart || 0;
    
    // Ln & Col
    const textUpToCursor = val.substring(0, pos);
    const lines = textUpToCursor.split('\n');
    const lineNum = lines.length;
    const colNum = lines[lines.length - 1].length + 1;
    if (padCursorCoords) padCursorCoords.textContent = `Ln ${lineNum}, Col ${colNum}`;

    // Word and Char counts
    const words = (val.trim().length > 0) ? (val.trim().match(/\S+/g) || []).length : 0;
    const chars = val.length;
    if (padFileStats) padFileStats.textContent = `${words} word${words === 1 ? '' : 's'}, ${chars} char${chars === 1 ? '' : 's'}`;
}

// --- Caret Coordinates & Peer Cursors ---
let _cachedPadCharWidth = 0;
let _cachedPadLineHeight = 22;

function getPadMetrics() {
    if (!padEditor) return { charWidth: 8.43, lineHeight: 22 };
    if (_cachedPadCharWidth > 0) {
        return { charWidth: _cachedPadCharWidth, lineHeight: _cachedPadLineHeight };
    }
    const test = document.createElement('span');
    test.style.fontFamily = "'SF Mono', Menlo, Monaco, Consolas, 'Roboto Mono', 'JetBrains Mono', 'Liberation Mono', 'Courier New', monospace";
    test.style.fontSize = "14px";
    test.style.lineHeight = "22px";
    test.style.letterSpacing = "0px";
    test.style.wordSpacing = "0px";
    test.style.fontVariantLigatures = "none";
    test.style.fontFeatureSettings = '"liga" 0, "calt" 0';
    test.style.visibility = "hidden";
    test.style.position = "absolute";
    test.style.whiteSpace = "pre";
    test.textContent = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789".repeat(5); // 310 chars
    (document.body || document.documentElement).appendChild(test);
    const rect = test.getBoundingClientRect();
    const w = rect.width / 310;
    test.remove();
    _cachedPadCharWidth = (w > 0) ? w : 8.43;
    _cachedPadLineHeight = 22;
    return { charWidth: _cachedPadCharWidth, lineHeight: _cachedPadLineHeight };
}

function getCaretCoordinates(pos) {
    if (!padEditor) return { top: 12, left: 14, height: 22 };
    if (typeof pos !== 'number' || isNaN(pos)) pos = 0;
    const val = padEditor.value || '';
    pos = Math.max(0, Math.min(pos, val.length));

    const { charWidth, lineHeight } = getPadMetrics();
    const padLeft = 14;
    const padTop = 12;

    const textBefore = val.substring(0, pos);
    const linesBefore = textBefore.split('\n');
    const lineIndex = linesBefore.length - 1;
    const colIndex = linesBefore[lineIndex].length;

    const allLines = val.split('\n');
    const currentLine = allLines[lineIndex] || '';

    // Available width for text in padEditor (clientWidth minus 14px left and 14px right padding)
    const availWidth = Math.max(100, padEditor.clientWidth - 28);

    // Check if any line up to the caret position wrapped, or if the current line contains tabs/emojis
    let hasWrapOrSpecial = false;
    if (currentLine.includes('\t') || /[^\x20-\x7E\s]/.test(currentLine)) {
        hasWrapOrSpecial = true;
    } else {
        for (let i = 0; i <= lineIndex; i++) {
            const lText = allLines[i] || '';
            if (lText.length * charWidth > (availWidth - (charWidth * 1.5))) {
                hasWrapOrSpecial = true;
                break;
            }
        }
    }

    if (!hasWrapOrSpecial) {
        // Monospace grid coordinates: mathematically exact, 0 drift
        const left = padLeft + (colIndex * charWidth) - padEditor.scrollLeft;
        const top = padTop + (lineIndex * lineHeight) - padEditor.scrollTop;
        return { top, left, height: lineHeight };
    }

    // Mirror div fallback with identical metrics for wrapped or special lines
    if (padEditorMirror) {
        padEditorMirror.style.width = padEditor.clientWidth + 'px';
        padEditorMirror.textContent = textBefore;

        const marker = document.createElement('span');
        marker.textContent = val.substring(pos, pos + 200) || '.';
        padEditorMirror.appendChild(marker);

        const left = marker.offsetLeft - padEditor.scrollLeft;
        const top = marker.offsetTop - padEditor.scrollTop;
        return { top, left, height: lineHeight };
    }

    const left = padLeft + (colIndex * charWidth) - padEditor.scrollLeft;
    const top = padTop + (lineIndex * lineHeight) - padEditor.scrollTop;
    return { top, left, height: lineHeight };
}

function renderPeerCursor(peerId, pos, name, color) {
    if (!padCursorsContainer || !padEditor) return;
    let cursor = document.getElementById('peer-cursor-' + peerId);
    if (!cursor) {
        cursor = document.createElement('div');
        cursor.id = 'peer-cursor-' + peerId;
        cursor.className = 'peer-cursor';
        padCursorsContainer.appendChild(cursor);
    }
    const safeName = String(name || 'Collaborator').slice(0, 60);
    const safeColor = sanitizeCssColor(color || 'var(--neon-purple)');
    cursor.setAttribute('data-name', safeName);
    cursor.style.setProperty('--cursor-color', safeColor);

    const coords = getCaretCoordinates(pos);
    cursor.style.top = `${coords.top}px`;
    cursor.style.left = `${coords.left}px`;
    cursor.style.height = `${coords.height}px`;

    // Position badge below caret if near top of editor to prevent clipping
    if (coords.top < 22) {
        cursor.classList.add('top-edge');
    } else {
        cursor.classList.remove('top-edge');
    }

    const isVisible = (coords.top >= -20 && coords.top <= padEditor.clientHeight + 20);
    cursor.style.display = isVisible ? 'block' : 'none';
}

function removePeerCursor(peerId) {
    const cursor = document.getElementById('peer-cursor-' + peerId);
    if (cursor) cursor.remove();
    delete padPeerCursors[peerId];
}

function updateAllPeerCursors() {
    if (!padCursorsContainer || !padEditor) return;
    const activeFile = getActivePadFile();
    Object.keys(padPeerCursors).forEach(pid => {
        const c = padPeerCursors[pid];
        if (c && c.fileId === activeFile.id) {
            renderPeerCursor(pid, c.pos, c.name, c.color);
        } else {
            const el = document.getElementById('peer-cursor-' + pid);
            if (el) el.style.display = 'none';
        }
    });
}

function onPeerDisconnectedFromPad(peerId) {
    if (!peerId) return;
    delete padPeerPresence[peerId];
    removePeerCursor(peerId);
    updatePadPresenceUI();
    if (isHost && typeof broadcastPadNetwork === 'function') {
        broadcastPadNetwork({
            type: 'PAD_PEERS_UPDATE',
            presenceMap: padPeerPresence
        });
    }
}

// --- Tabs Management ---
function renderPadTabs() {
    if (!padTabsList) return;
    padTabsList.innerHTML = '';
    const activeFile = getActivePadFile();

    nativePadState.files.forEach(f => {
        const tab = document.createElement('div');
        tab.className = `pad-tab ${f.id === activeFile.id ? 'active' : ''}`;
        tab.dataset.fileId = f.id;
        
        // Find peers currently viewing this tab
        const peersOnThisTab = Object.keys(padPeerPresence).filter(pid => {
            const p = padPeerPresence[pid];
            return p && p.inPad && p.activeFileId === f.id;
        });

        let dotsHtml = '';
        if (peersOnThisTab.length > 0) {
            dotsHtml = `<div class="pad-tab-peers">${peersOnThisTab.map(pid => {
                const p = padPeerPresence[pid];
                const col = sanitizeCssColor((p && p.color) || 'var(--neon-purple)');
                const nm = escapeHtml((p && p.name) || 'User');
                return `<span class="pad-tab-peer-dot" style="background:${col};" title="${nm}"></span>`;
            }).join('')}</div>`;
        }

        const isOnlyTab = (nativePadState.files.length <= 1);
        const closeBtnHtml = isOnlyTab ? '' : `<span class="pad-tab-close" data-close-id="${escapeHtml(f.id)}" title="Close Tab">✕</span>`;

        tab.innerHTML = `
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" style="opacity: 0.7; flex-shrink: 0;"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>
            <span class="pad-tab-name" title="Double click to rename">${escapeHtml(f.name)}</span>
            ${dotsHtml}
            ${closeBtnHtml}
        `;

        // Click to switch
        tab.addEventListener('click', (e) => {
            if (e.target.classList.contains('pad-tab-close')) return;
            switchPadTab(f.id);
        });

        // Double click to rename
        tab.addEventListener('dblclick', async (e) => {
            e.stopPropagation();
            if (!isHost && nativePadState.isLocked) {
                showToast("Pad is locked by the host.", "warning");
                return;
            }
            const newName = await cyberPrompt("Rename file:", f.name);
            if (newName && newName.trim() && newName.trim() !== f.name) {
                renamePadTab(f.id, newName.trim(), true);
            }
        });

        // Close button
        const closeBtn = tab.querySelector('.pad-tab-close');
        if (closeBtn) {
            closeBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (!isHost && nativePadState.isLocked) {
                    showToast("Pad is locked by the host.", "warning");
                    return;
                }
                const confirmed = await cyberConfirm(`Close and delete "${f.name}"?`, "DELETE FILE");
                if (confirmed) {
                    deletePadTab(f.id, true);
                }
            });
        }

        padTabsList.appendChild(tab);
    });
}

function switchPadTab(fileId) {
    const cur = getActivePadFile();
    if (padEditor && cur) {
        cur.content = padEditor.value;
    }
    nativePadState.activeFileId = fileId;
    const next = getActivePadFile();
    if (padEditor) {
        padEditor.value = next.content || '';
        padEditor.readOnly = (!isHost && nativePadState.isLocked);
    }
    updatePadLineNumbers();
    updatePadStats();
    if (padPreviewMode) renderPadPreview();
    renderPadTabs();
    updateAllPeerCursors();
    saveNativePadState();
    broadcastPadPresence();
    broadcastPadCursor();
}

function createPadTab(filename, initialContent = '', broadcast = true) {
    let cleanName = (filename || '').trim();
    if (!cleanName) {
        const count = nativePadState.files.length + 1;
        cleanName = `notes-${count}.txt`;
    }
    const newFile = {
        id: 'f_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        name: cleanName,
        content: initialContent || '',
        rev: 0
    };
    nativePadState.files.push(newFile);
    switchPadTab(newFile.id);
    if (broadcast) {
        broadcastPadNetwork({
            type: 'PAD_TAB_CREATE',
            file: newFile
        });
    }
}

function renamePadTab(fileId, newName, broadcast = true) {
    const file = nativePadState.files.find(f => f.id === fileId);
    if (!file || typeof newName !== 'string') return;
    const cleanName = sanitizeFilename(newName);
    if (!cleanName) return;
    file.name = cleanName;
    renderPadTabs();
    saveNativePadState();
    if (broadcast) {
        broadcastPadNetwork({
            type: 'PAD_TAB_RENAME',
            fileId: fileId,
            name: cleanName
        });
    }
}

function deletePadTab(fileId, broadcast = true) {
    if (nativePadState.files.length <= 1) return;
    const idx = nativePadState.files.findIndex(f => f.id === fileId);
    if (idx === -1) return;
    const wasActive = (nativePadState.activeFileId === fileId);
    nativePadState.files.splice(idx, 1);
    if (wasActive) {
        const nextFile = nativePadState.files[Math.max(0, idx - 1)];
        nativePadState.activeFileId = nextFile.id;
        if (padEditor) {
            padEditor.value = nextFile.content || '';
            padEditor.readOnly = (!isHost && nativePadState.isLocked);
        }
        updatePadLineNumbers();
        updatePadStats();
        if (padPreviewMode) renderPadPreview();
        renderPadTabs();
        updateAllPeerCursors();
        saveNativePadState();
        broadcastPadPresence();
        broadcastPadCursor();
    } else {
        renderPadTabs();
        saveNativePadState();
    }
    if (broadcast) {
        broadcastPadNetwork({
            type: 'PAD_TAB_DELETE',
            fileId: fileId
        });
    }
}

// --- Editor Input & Network Broadcasts ---
function handlePadEditorInput() {
    if (!padEditor) return;
    if (!isHost && nativePadState.isLocked) {
        padEditor.value = getActivePadFile().content || '';
        showToast("QuickPad is locked by the Host (read-only).", "warning");
        return;
    }

    const cur = getActivePadFile();
    const oldContent = cur.content || '';
    const newContent = padEditor.value;

    if (oldContent === newContent) {
        updatePadStats();
        return;
    }

    const diff = computeTextDiff(oldContent, newContent);
    cur.content = newContent;
    cur.rev = (cur.rev || 0) + 1;

    updatePadLineNumbers();
    updatePadStats();
    if (padPreviewMode) renderPadPreview();
    updateAllPeerCursors();
    saveNativePadState();

    if (diff) {
        const delta = (diff.text ? diff.text.length : 0) - (diff.length || 0);
        if (typeof padPeerCursors !== 'undefined') {
            Object.keys(padPeerCursors).forEach(pid => {
                const c = padPeerCursors[pid];
                if (c && c.fileId === cur.id) {
                    if (c.pos > diff.start) c.pos = Math.max(diff.start, c.pos + delta);
                    if (c.selEnd > diff.start) c.selEnd = Math.max(diff.start, c.selEnd + delta);
                }
            });
        }
        const payload = {
            type: 'PAD_EDIT',
            fileId: cur.id,
            diff: diff,
            rev: cur.rev,
            pos: padEditor.selectionStart || 0,
            selEnd: padEditor.selectionEnd || 0,
            peerId: (peer && peer.id) || (isHost ? 'host' : 'guest'),
            name: typeof getMyAlias === 'function' ? getMyAlias() : (isHost ? 'Host' : 'Guest'),
            color: sanitizeCssColor(guestColor || (isHost ? 'var(--neon-purple)' : 'var(--neon-blue)'))
        };
        broadcastPadNetwork(payload);
    }
}

function broadcastPadCursor() {
    if (!padEditor) return;
    if (padCursorDebounce) clearTimeout(padCursorDebounce);
    padCursorDebounce = setTimeout(() => {
        const activeFile = getActivePadFile();
        const payload = {
            type: 'PAD_CURSOR',
            fileId: activeFile.id,
            pos: padEditor.selectionStart || 0,
            selEnd: padEditor.selectionEnd || 0,
            peerId: (peer && peer.id) || (isHost ? 'host' : 'guest'),
            name: typeof getMyAlias === 'function' ? getMyAlias() : (isHost ? 'Host' : 'Guest'),
            color: sanitizeCssColor(guestColor || (isHost ? 'var(--neon-purple)' : 'var(--neon-blue)'))
        };
        broadcastPadNetwork(payload);
    }, 60);
}

function broadcastPadNetwork(payload) {
    if (isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                try { c.send(payload); } catch(e) {}
            }
        });
    } else {
        if (hostConnection && hostConnection.open) {
            try { hostConnection.send(payload); } catch(e) {}
        }
    }
}

function applyRemotePadEdit(data) {
    if (!data || !data.fileId || !data.diff) return;
    const file = nativePadState.files.find(f => f.id === data.fileId);
    if (!file) {
        requestPadFullSync();
        return;
    }

    const oldText = file.content || '';
    const updated = applyTextDiff(oldText, data.diff);
    file.content = updated;
    file.rev = Math.max(file.rev || 0, data.rev || 0);

    const activeFile = getActivePadFile();
    if (activeFile.id === data.fileId && padEditor) {
        const myStart = padEditor.selectionStart || 0;
        const myEnd = padEditor.selectionEnd || 0;
        const diffStart = data.diff.start;
        const delta = (data.diff.text ? data.diff.text.length : 0) - (data.diff.length || 0);

        let newStart = myStart;
        let newEnd = myEnd;
        if (myStart > diffStart) {
            newStart = Math.max(diffStart, myStart + delta);
        }
        if (myEnd > diffStart) {
            newEnd = Math.max(diffStart, myEnd + delta);
        }

        if (typeof padPeerCursors !== 'undefined') {
            Object.keys(padPeerCursors).forEach(pid => {
                if (pid !== data.peerId) {
                    const c = padPeerCursors[pid];
                    if (c && c.fileId === data.fileId) {
                        if (c.pos > diffStart) c.pos = Math.max(diffStart, c.pos + delta);
                        if (c.selEnd > diffStart) c.selEnd = Math.max(diffStart, c.selEnd + delta);
                    }
                }
            });
        }

        padEditor.value = updated;
        try { padEditor.setSelectionRange(newStart, newEnd); } catch(e) {}
        updatePadLineNumbers();
        updatePadStats();
        if (padPreviewMode) renderPadPreview();
    }

    if (data.peerId) {
        padPeerCursors[data.peerId] = {
            pos: data.pos || 0,
            selEnd: data.selEnd || 0,
            fileId: data.fileId,
            name: data.name,
            color: data.color
        };
        if (activeFile.id === data.fileId) {
            renderPeerCursor(data.peerId, data.pos || 0, data.name, data.color);
        }
    }
    saveNativePadState();
}

function sendPadFullSync(targetConn) {
    if (!targetConn || !targetConn.open) return;
    try {
        const cleanPresence = {};
        const now = Date.now();
        Object.keys(padPeerPresence).forEach(pid => {
            const p = padPeerPresence[pid];
            if (!p || !p.inPad) return;
            if (now - (p.lastSeen || 0) >= 16000) return;
            if (isHost && pid !== (peer ? peer.id : 'host') && !connections.some(c => c.peer === pid && c.open && c.isAuthenticated)) {
                return;
            }
            cleanPresence[pid] = p;
        });
        targetConn.send({
            type: 'PAD_FULL_SYNC',
            files: nativePadState.files,
            activeFileId: nativePadState.activeFileId,
            isLocked: nativePadState.isLocked,
            presenceMap: cleanPresence
        });
    } catch(e) {}
}

function requestPadFullSync() {
    if (isHost) return;
    if (hostConnection && hostConnection.open) {
        try { hostConnection.send({ type: 'PAD_REQUEST_SYNC' }); } catch(e) {}
    }
}

// --- Lock & Permissions UI ---
function updatePadLockUI() {
    if (padLockBadge) {
        if (nativePadState.isLocked) {
            padLockBadge.className = 'pad-badge pad-badge-locked';
            padLockBadge.textContent = '🔒 LOCKED (VIEW-ONLY)';
        } else {
            padLockBadge.className = 'pad-badge pad-badge-editable';
            padLockBadge.textContent = '🔓 EDITABLE';
        }
    }
    if (padLockBtnText) {
        padLockBtnText.textContent = nativePadState.isLocked ? 'UNLOCK' : 'LOCK';
    }
    if (btnPadLock) {
        btnPadLock.style.borderColor = nativePadState.isLocked ? 'var(--neon-green)' : '#fcee0a';
        btnPadLock.style.color = nativePadState.isLocked ? 'var(--neon-green)' : '#fcee0a';
    }
    if (padEditor) {
        padEditor.readOnly = (!isHost && nativePadState.isLocked);
    }
}

// --- Online Presence Tracking ---
function broadcastPadPresence() {
    const isModalOpen = (scratchpadModal && !scratchpadModal.classList.contains('hidden'));
    const myId = (peer && peer.id) || (isHost ? 'host' : 'guest');
    const myName = (typeof getMyAlias === 'function' ? getMyAlias() : (isHost ? 'Host' : 'Guest'));
    const myColor = sanitizeCssColor(guestColor || (isHost ? 'var(--neon-purple)' : 'var(--neon-blue)'));
    const activeFile = getActivePadFile();

    if (peer && peer.id) {
        delete padPeerPresence['host'];
        delete padPeerPresence['guest'];
    }

    if (isModalOpen) {
        padPeerPresence[myId] = {
            name: myName,
            color: myColor,
            activeFileId: activeFile.id,
            inPad: true,
            isHost: isHost,
            lastSeen: Date.now()
        };
    } else {
        delete padPeerPresence[myId];
        if (peer && peer.id) delete padPeerPresence[peer.id];
    }

    broadcastPadNetwork({
        type: 'PAD_PRESENCE',
        peerId: myId,
        name: myName,
        color: myColor,
        activeFileId: activeFile.id,
        inPad: isModalOpen
    });

    updatePadPresenceUI();
}

function updatePadPresenceUI() {
    const isModalOpen = (scratchpadModal && !scratchpadModal.classList.contains('hidden'));
    const myId = (peer && peer.id) || (isHost ? 'host' : 'guest');
    const myName = (typeof getMyAlias === 'function' ? getMyAlias() : (isHost ? 'Host' : 'Guest'));
    let onlineUsers = [];
    const seenIds = new Set();

    // Local user
    if (isModalOpen) {
        onlineUsers.push({
            id: myId,
            name: myName + ' (You)',
            color: sanitizeCssColor(guestColor || (isHost ? 'var(--neon-purple)' : 'var(--neon-blue)')),
            role: isHost ? 'Host' : 'Guest',
            activeFileId: nativePadState.activeFileId
        });
        seenIds.add(myId);
        if (peer && peer.id) seenIds.add(peer.id);
        seenIds.add(isHost ? 'host' : 'guest');
    }

    // Remote peers
    const now = Date.now();
    Object.keys(padPeerPresence).forEach(pid => {
        if (seenIds.has(pid) || pid === myId || (peer && pid === peer.id) || pid === (isHost ? 'host' : 'guest')) {
            return;
        }

        const p = padPeerPresence[pid];
        if (isHost && !connections.some(c => c.peer === pid && c.open && c.isAuthenticated)) {
            delete padPeerPresence[pid];
            return;
        }

        if (p && p.inPad && (now - (p.lastSeen || 0) < 16000)) {
            seenIds.add(pid);
            onlineUsers.push({
                id: pid,
                name: p.name || ('Peer ' + pid.substring(0, 5)),
                color: sanitizeCssColor(p.color || 'var(--neon-blue)'),
                role: p.isHost ? 'Host' : 'Guest',
                activeFileId: p.activeFileId
            });
        } else if (p && (!p.inPad || (now - (p.lastSeen || 0) >= 16000))) {
            delete padPeerPresence[pid];
        }
    });

    const count = onlineUsers.length;
    if (padOnlineCount) {
        padOnlineCount.textContent = `${count} Online`;
    }

    if (padParticipantsList) {
        if (onlineUsers.length === 0) {
            padParticipantsList.innerHTML = `<div style="color: var(--text-muted); font-size: 0.75rem;">No active collaborators</div>`;
        } else {
            padParticipantsList.innerHTML = onlineUsers.map(u => {
                const targetFile = nativePadState.files.find(f => f.id === u.activeFileId);
                const fileLabel = targetFile ? targetFile.name : 'main.txt';
                const safeUserColor = sanitizeCssColor(u.color || 'var(--neon-blue)');
                return `
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.78rem;">
                        <div style="display: flex; align-items: center; gap: 6px; overflow: hidden;">
                            <span style="width: 8px; height: 8px; border-radius: 50%; background: ${safeUserColor}; flex-shrink: 0; box-shadow: 0 0 6px ${safeUserColor};"></span>
                            <span style="color: #fff; font-weight: 500; text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">${escapeHtml(u.name)}</span>
                        </div>
                        <span style="color: var(--neon-purple); font-size: 0.7rem; font-family: var(--font-mono);">${escapeHtml(fileLabel)}</span>
                    </div>
                `;
            }).join('');
        }
    }

    renderPadTabs();
}


// --- Host Guest Permissions Table ---
function renderSpGuestList() {
    if (!isHost) {
        if (spHostControls) spHostControls.style.display = 'none';
        return;
    }
    if (spHostControls) spHostControls.style.display = 'inline-block';
    if (!spGuestList) return;
    
    const activeConns = connections.filter(c => c.open && c.isAuthenticated);
    const allowedConns = activeConns.filter(c => c.permissions && c.permissions.scratchpad);
    if (spPermCount) spPermCount.textContent = `${allowedConns.length}/${activeConns.length}`;
    
    if (activeConns.length === 0) {
        spGuestList.innerHTML = `<div style="color: var(--text-muted); text-align: center; padding: 12px 0;">No guests currently connected</div>`;
        return;
    }
    
    spGuestList.innerHTML = '';
    activeConns.forEach(c => {
        const alias = (c.profile && c.profile.name) || c.guestAlias || ('Peer ' + c.peer.substring(0, 6));
        const safeAlias = escapeHtml(alias);
        const safeColor = sanitizeCssColor((c.profile && c.profile.color) || c.guestColor || 'var(--neon-purple)');
        const isAllowed = !!(c.permissions && c.permissions.scratchpad);
        
        const row = document.createElement('div');
        row.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 6px 8px; background: rgba(255,255,255,0.04); border-radius: 6px;';
        row.innerHTML = `
            <div style="display: flex; align-items: center; gap: 8px; overflow: hidden; max-width: 170px;">
                <span style="width: 8px; height: 8px; border-radius: 50%; background: ${safeColor}; flex-shrink: 0;"></span>
                <span style="color: #fff; font-weight: 500; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; font-size: 0.82rem;">${safeAlias}</span>
            </div>
            <label class="switch" style="transform: scale(0.85); margin-right: -4px;">
                <input type="checkbox" class="sp-peer-toggle" data-peer="${escapeHtml(c.peer)}" ${isAllowed ? 'checked' : ''}>
                <span class="slider"></span>
            </label>
        `;
        spGuestList.appendChild(row);
    });
    
    spGuestList.querySelectorAll('.sp-peer-toggle').forEach(input => {
        input.addEventListener('change', (e) => {
            const peerId = e.target.dataset.peer;
            const checked = e.target.checked;
            const conn = connections.find(c => c.peer === peerId);
            if (conn) {
                if (!conn.permissions) conn.permissions = {
    upload: false, chat: true, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false
};
                conn.permissions.scratchpad = checked;
                conn.send({ type: 'GUEST_PERMISSIONS', permissions: conn.permissions });
                if (checked) {
                    conn.send({ type: 'SCRATCHPAD_INVITE', hostName: (typeof getMyAlias === 'function' ? getMyAlias() : 'Host') });
                    sendPadFullSync(conn);
                } else {
                    conn.send({ type: 'SCRATCHPAD_REVOKED' });
                    delete padPeerPresence[conn.peer];
                    removePeerCursor(conn.peer);
                    updatePadPresenceUI();
                }
                renderSpGuestList();
                if (currentRadarGuestId === peerId) {
                    const rSp = document.getElementById('radar-perm-scratchpad');
                    if (rSp) rSp.checked = checked;
                }
            }
        });
    });
}

// --- Modal Open / Close Logic ---
function openScratchpadModal() {
    if (!isHost && (!myPermissions || !myPermissions.scratchpad)) {
        cyberAlert("You do not have permission to access QuickPad. Ask the host for access.", "PERMISSION DENIED");
        return;
    }
    if (scratchpadModal) {
        scratchpadModal.classList.remove('hidden');
        if (spHostControls) spHostControls.style.display = isHost ? 'inline-block' : 'none';
        const qpHostBtns = document.getElementById('qp-host-action-btns');
        if (qpHostBtns) qpHostBtns.style.display = isHost ? 'flex' : 'none';

        if (isHost) {
            if (!nativePadState.files || !nativePadState.files.some(f => f.content && f.content.length > 0)) {
                loadNativePadState();
            }
            renderSpGuestList();
        } else {
            requestPadFullSync();
        }

        const active = getActivePadFile();
        if (padEditor) {
            padEditor.value = active.content || '';
            padEditor.readOnly = (!isHost && nativePadState.isLocked);
        }
        updatePadLockUI();
        renderPadTabs();
        updatePadLineNumbers();
        updatePadStats();
        if (padPreviewMode) renderPadPreview();
        broadcastPadPresence();

        if (padHeartbeatTimer) clearInterval(padHeartbeatTimer);
        padHeartbeatTimer = setInterval(() => {
            if (scratchpadModal && !scratchpadModal.classList.contains('hidden')) {
                const myId = (peer && peer.id) ? peer.id : (isHost ? 'host' : 'guest');
                if (padPeerPresence[myId]) {
                    padPeerPresence[myId].lastSeen = Date.now();
                    padPeerPresence[myId].activeFileId = getActivePadFile().id;
                    updatePadPresenceUI();
                }
                broadcastPadNetwork({
                    type: 'PAD_HEARTBEAT',
                    peerId: myId,
                    inPad: true,
                    activeFileId: getActivePadFile().id
                });
            } else {
                clearInterval(padHeartbeatTimer);
                padHeartbeatTimer = null;
            }
        }, 8000);
    }
}
window.openQuickPadModal = openScratchpadModal;

function closeScratchpadModal() {
    if (scratchpadModal) scratchpadModal.classList.add('hidden');
    if (spPermissionsPopover) spPermissionsPopover.classList.add('hidden');
    if (padPresencePopover) padPresencePopover.classList.add('hidden');
    if (padHeartbeatTimer) {
        clearInterval(padHeartbeatTimer);
        padHeartbeatTimer = null;
    }
    if (typeof isHost !== 'undefined' && isHost && Array.isArray(connections)) {
        connections.forEach(c => {
            if (c && c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                safeSend(c, { type: 'SCRATCHPAD_CLOSED' });
            }
        });
    }
    broadcastPadPresence();
}

// --- Wire Up Buttons & Listeners ---
if (btnLiveScratchpad) btnLiveScratchpad.addEventListener('click', openScratchpadModal);
if (btnScratchpadClient) btnScratchpadClient.addEventListener('click', openScratchpadModal);
const btnScratchpadHeaderEl = document.getElementById('btn-scratchpad-header');
if (btnScratchpadHeaderEl) btnScratchpadHeaderEl.addEventListener('click', openScratchpadModal);

if (btnCloseScratchpad) btnCloseScratchpad.addEventListener('click', closeScratchpadModal);

// Add Tab Button
if (btnPadAddTab) {
    btnPadAddTab.addEventListener('click', async () => {
        if (!isHost && nativePadState.isLocked) {
            showToast("Pad is locked by the host.", "warning");
            return;
        }
        const name = await cyberPrompt("Enter new file name (e.g. notes.md, snippet.js):", `notes-${nativePadState.files.length + 1}.txt`);
        if (name && name.trim()) {
            createPadTab(name.trim(), '', true);
        }
    });
}

// Markdown Preview Toggle
if (btnPadPreview) {
    btnPadPreview.addEventListener('click', () => {
        padPreviewMode = !padPreviewMode;
        if (padPreviewPane) {
            padPreviewPane.classList.toggle('hidden', !padPreviewMode);
            if (padPreviewMode) {
                renderPadPreview();
                if (padPreviewBtnText) padPreviewBtnText.textContent = 'EDITOR';
                btnPadPreview.style.borderColor = 'var(--neon-green)';
                btnPadPreview.style.color = 'var(--neon-green)';
            } else {
                if (padPreviewBtnText) padPreviewBtnText.textContent = 'PREVIEW';
                btnPadPreview.style.borderColor = 'var(--neon-blue)';
                btnPadPreview.style.color = 'var(--neon-blue)';
                btnPadPreview.style.background = '';
                btnPadPreview.style.boxShadow = '';
            }
        }
    });
}

// Copy File Content
if (btnPadCopy) {
    btnPadCopy.addEventListener('click', () => {
        const cur = getActivePadFile();
        const text = cur.content || '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => {
                showToast(`📋 Copied "${cur.name}" to clipboard!`, "success");
            }).catch(() => {
                prompt("Copy file text:", text);
            });
        } else {
            prompt("Copy file text:", text);
        }
    });
}

// Download Active File
if (btnPadDownload) {
    btnPadDownload.addEventListener('click', () => {
        const cur = getActivePadFile();
        const text = cur.content || '';
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = cur.name || 'quickpad.txt';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
        showToast(`💾 Downloaded "${cur.name}"`, "success");
    });
}

// Host Only: Lock Pad
if (btnPadLock) {
    btnPadLock.addEventListener('click', () => {
        if (!isHost) return;
        nativePadState.isLocked = !nativePadState.isLocked;
        updatePadLockUI();
        saveNativePadState();
        broadcastPadNetwork({
            type: 'PAD_LOCK_TOGGLE',
            isLocked: nativePadState.isLocked
        });
        showToast(nativePadState.isLocked ? "🔒 Pad locked for guests (read-only)." : "🔓 Pad unlocked for all guests.", "info");
    });
}

// Host Only: Clear Active File
if (btnPadClear) {
    btnPadClear.addEventListener('click', async () => {
        if (!isHost && nativePadState.isLocked) return;
        const cur = getActivePadFile();
        const confirmed = await cyberConfirm(`Clear all text in "${cur.name}"?`, "CLEAR FILE");
        if (confirmed) {
            if (padEditor) padEditor.value = '';
            handlePadEditorInput();
            showToast(`🗑️ Cleared "${cur.name}"`, "info");
        }
    });
}

// Host Only: Reset Entire Workspace
if (btnPadNew) {
    btnPadNew.addEventListener('click', async () => {
        if (!isHost) return;
        const confirmed = await cyberConfirm("Reset entire QuickPad workspace? This will clear all files and reset to a clean main.txt for all participants.", "RESET QUICKPAD");
        if (confirmed) {
            nativePadState.files = [{ id: 'f_main', name: 'main.txt', content: '', rev: 0 }];
            nativePadState.activeFileId = 'f_main';
            if (padEditor) padEditor.value = '';
            renderPadTabs();
            updatePadLineNumbers();
            updatePadStats();
            if (padPreviewMode) renderPadPreview();
            saveNativePadState();
            broadcastPadNetwork({ type: 'PAD_RESET' });
            showToast("✨ QuickPad workspace reset & synced!", "success");
        }
    });
}

// Online Presence Pill Click Popover
if (padPresencePill) {
    padPresencePill.addEventListener('click', (e) => {
        e.stopPropagation();
        if (padPresencePopover) padPresencePopover.classList.toggle('hidden');
    });
}

// Editor Keydown (Tab & Enter indentation)
if (padEditor) {
    padEditor.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') {
            e.preventDefault();
            const start = padEditor.selectionStart;
            const end = padEditor.selectionEnd;
            if (!e.shiftKey) {
                padEditor.setRangeText('    ', start, end, 'end');
                handlePadEditorInput();
            } else {
                const val = padEditor.value;
                const lineStart = val.lastIndexOf('\n', start - 1) + 1;
                const prefix = val.substring(lineStart, lineStart + 4);
                if (prefix === '    ') {
                    padEditor.setRangeText('', lineStart, lineStart + 4, 'end');
                    handlePadEditorInput();
                }
            }
        } else if (e.key === 'Enter') {
            const start = padEditor.selectionStart;
            const lineStart = padEditor.value.lastIndexOf('\n', start - 1) + 1;
            const line = padEditor.value.substring(lineStart, start);
            const match = line.match(/^(\s+)/);
            if (match) {
                e.preventDefault();
                const indent = match[1];
                padEditor.setRangeText('\n' + indent, start, padEditor.selectionEnd, 'end');
                handlePadEditorInput();
            }
        }
    });

    padEditor.addEventListener('input', handlePadEditorInput);
    padEditor.addEventListener('scroll', () => {
        if (padGutter) padGutter.scrollTop = padEditor.scrollTop;
        updateAllPeerCursors();
    });
    padEditor.addEventListener('keyup', () => {
        updatePadStats();
        broadcastPadCursor();
    });
    padEditor.addEventListener('click', () => {
        updatePadStats();
        broadcastPadCursor();
    });
    window.addEventListener('resize', () => {
        _cachedPadCharWidth = 0;
        updateAllPeerCursors();
    });
}

// Host Guest Permissions Popover
if (btnSpPermissions && spPermissionsPopover) {
    btnSpPermissions.addEventListener('click', (e) => {
        e.stopPropagation();
        spPermissionsPopover.classList.toggle('hidden');
        if (!spPermissionsPopover.classList.contains('hidden')) {
            renderSpGuestList();
        }
    });
    spPermissionsPopover.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', (e) => {
        if (spPermissionsPopover && !spPermissionsPopover.classList.contains('hidden') && spHostControls && !spHostControls.contains(e.target)) {
            spPermissionsPopover.classList.add('hidden');
        }
        if (padPresencePopover && !padPresencePopover.classList.contains('hidden') && padPresencePill && !padPresencePill.contains(e.target)) {
            padPresencePopover.classList.add('hidden');
        }
    });
}

if (btnSpAllowAll) {
    btnSpAllowAll.addEventListener('click', () => {
        const activeConns = connections.filter(c => c.open && c.isAuthenticated);
        activeConns.forEach(c => {
            if (!c.permissions) c.permissions = {
    upload: false, chat: true, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false
};
            c.permissions.scratchpad = true;
            c.send({ type: 'GUEST_PERMISSIONS', permissions: c.permissions });
            c.send({ type: 'SCRATCHPAD_INVITE', hostName: (typeof getMyAlias === 'function' ? getMyAlias() : 'Host') });
            sendPadFullSync(c);
        });
        renderSpGuestList();
        if (currentRadarGuestId) {
            const rSp = document.getElementById('radar-perm-scratchpad');
            if (rSp) rSp.checked = true;
        }
        showToast("QuickPad access granted to all guests", "success");
    });
}

if (btnSpRevokeAll) {
    btnSpRevokeAll.addEventListener('click', () => {
        const activeConns = connections.filter(c => c.open && c.isAuthenticated);
        activeConns.forEach(c => {
            if (!c.permissions) c.permissions = {
    upload: false, chat: true, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false
};
            c.permissions.scratchpad = false;
            c.send({ type: 'GUEST_PERMISSIONS', permissions: c.permissions });
            c.send({ type: 'SCRATCHPAD_REVOKED' });
            delete padPeerPresence[c.peer];
            removePeerCursor(c.peer);
        });
        updatePadPresenceUI();
        renderSpGuestList();
        if (currentRadarGuestId) {
            const rSp = document.getElementById('radar-perm-scratchpad');
            if (rSp) rSp.checked = false;
        }
        showToast("QuickPad access revoked for all guests", "info");
    });
}


if (ctxMagicLink) {
    ctxMagicLink.addEventListener('click', async () => {
        if (!contextTargetId || !peer || !peer.id) return;
        if (hostPassword) {
            hideContextMenu();
            await cyberAlert('Magic links are unavailable while the host session is locked. Share the room code and password instead.', 'SESSION LOCKED', true);
            return;
        }
        const baseUrl = window.location.origin + window.location.pathname;
        const magicUrl = `${baseUrl}?peer=${peer.id}&file=${contextTargetId}`;
        try {
            await navigator.clipboard.writeText(magicUrl);
            showToast("Magic Link copied to clipboard!");
        } catch (err) {
            await cyberPrompt("Copy this Magic Link:", magicUrl, "MAGIC LINK READY");
        }
        hideContextMenu();
    });
}

const ctxHoneypot = document.getElementById('ctx-honeypot');
if (ctxHoneypot) {
    ctxHoneypot.addEventListener('click', async () => {
        if (!contextTargetId) return;
        const node = vfs.findNode(contextTargetId);
        if (node && node.type === 'folder') {
            if (!node.isHoneyPot && (node.isVault || node.isNuclear || node.isNativeRoot)) {
                showToast("Honey-Pot cannot be enabled on encrypted Vaults or Nuclear Vaults.", "warning");
                hideContextMenu();
                return;
            }
            node.isHoneyPot = !node.isHoneyPot;
            if (node.isHoneyPot && !node.password) {
                const trapPwd = await cyberPrompt("Enter the bait password for this Honey-Pot:", "", "HONEY-POT CONFIG");
                if (trapPwd) {
                    node.password = trapPwd;
                } else {
                    node.isHoneyPot = false; // Cancel if no password provided
                }
            } else if (!node.isHoneyPot && !node.isVault && !node.isNuclear && !node.isLocked) {
                node.password = null; // Clear bait password only when not a locked folder/vault
            }
            saveVFSToDB();
            renderHostExplorer();
            broadcastTree(); // We must broadcast tree so the password icon updates!
        }
        hideContextMenu();
    });
}

// --- COMM-LINK UI LISTENERS ---
if (btnStartCall) {
    btnStartCall.addEventListener('click', () => {
        if (!whisperTarget) {
            showToast("Select a peer first to start Comm-Link.");
            return;
        }
        const targetAlias = (activePeers[whisperTarget] && activePeers[whisperTarget].alias) || (isHost ? 'Guest' : 'Host');
        openCallSetupModal(whisperTarget, targetAlias, 'var(--neon-green)');
    });
}
if (btnEndCall) {
    btnEndCall.addEventListener('click', endCommLink);
}

// Voice Mask Card Selection
document.querySelectorAll('.voice-mask-card').forEach(card => {
    card.addEventListener('click', () => {
        const mode = card.getAttribute('data-mode');
        if (!mode) return;
        currentVoiceMask = mode;
        document.querySelectorAll('.voice-mask-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
    });
});

// Live Test Preview Button
const btnTestVoiceMask = document.getElementById('btn-test-voice-mask');
if (btnTestVoiceMask) {
    btnTestVoiceMask.addEventListener('click', () => {
        if (isVoiceTestActive) {
            stopVoiceTestPreview();
        } else {
            startVoiceTestPreview();
        }
    });
}

// Call Setup Modal Actions
const btnCloseCallSetup = document.getElementById('btn-close-call-setup');
if (btnCloseCallSetup) {
    btnCloseCallSetup.addEventListener('click', closeCallSetupModal);
}
const btnCancelCallSetup = document.getElementById('btn-cancel-call-setup');
if (btnCancelCallSetup) {
    btnCancelCallSetup.addEventListener('click', closeCallSetupModal);
}
const btnConfirmCallSetup = document.getElementById('btn-confirm-call-setup');
if (btnConfirmCallSetup) {
    btnConfirmCallSetup.addEventListener('click', confirmCallSetup);
}

const callSetupModal = document.getElementById('call-setup-modal');
if (callSetupModal) {
    callSetupModal.addEventListener('click', (e) => {
        if (e.target === callSetupModal) {
            closeCallSetupModal();
        }
    });
}

// Live Call Banner Controls
const callLiveVoiceSelect = document.getElementById('call-live-voice-select');
if (callLiveVoiceSelect) {
    callLiveVoiceSelect.addEventListener('change', (e) => {
        currentVoiceMask = e.target.value;
        showToast(`Voice Mask switched to: ${getVoiceMaskLabel(currentVoiceMask)}`);
    });
}

const btnCallMute = document.getElementById('btn-call-mute');
if (btnCallMute) {
    btnCallMute.addEventListener('click', () => {
        isCallMuted = !isCallMuted;
        if (voiceRawStream) {
            voiceRawStream.getAudioTracks().forEach(t => t.enabled = !isCallMuted);
        }
        if (voiceProcessedStream) {
            voiceProcessedStream.getAudioTracks().forEach(t => t.enabled = !isCallMuted);
        }
        const callMuteLabel = document.getElementById('call-mute-label');
        if (callMuteLabel) callMuteLabel.textContent = isCallMuted ? 'UNMUTE' : 'MUTE';
        btnCallMute.style.borderColor = isCallMuted ? 'var(--neon-red)' : 'rgba(255,255,255,0.25)';
        btnCallMute.style.color = isCallMuted ? 'var(--neon-red)' : 'var(--text-main)';
        showToast(isCallMuted ? 'Microphone muted.' : 'Microphone unmuted.');
    });
}


setInterval(() => {
    document.querySelectorAll('.glitch-title').forEach(title => {
        title.style.animationPlayState = 'running';
        setTimeout(() => {
            title.style.animationPlayState = 'paused';
        }, 300); // Glitch for just 300ms
    });
}, 3500); // Every 3.5 seconds

if (btnRadar) {
    btnRadar.addEventListener('click', () => {
        radarModal.classList.remove('hidden');
        drawRadar();
    });
}

if (btnCloseRadar) {
    btnCloseRadar.addEventListener('click', () => {
        radarModal.classList.add('hidden');
    });
}


const radarGuestModal = document.getElementById('radar-guest-modal');
const btnCloseRadarModal = document.getElementById('btn-close-radar-modal');
const radarGuestName = document.getElementById('radar-guest-name');
const radarGuestDot = document.getElementById('radar-guest-dot');
const radarPermUpload = document.getElementById('radar-perm-upload');
const radarPermDelete = document.getElementById('radar-perm-delete');
const radarPermEdit = document.getElementById('radar-perm-edit');
const radarPermWhiteboard = document.getElementById('radar-perm-whiteboard');
const radarPermScratchpad = document.getElementById('radar-perm-scratchpad');
const radarPermCyberboard = document.getElementById('radar-perm-cyberboard');

let activeNuclearFolderId = null;

function updateNuclearModalUI(folderId, current, required) {
    if (activeNuclearFolderId === folderId) {
        document.getElementById('nuclear-current-votes').innerText = current;
        document.getElementById('nuclear-required-votes').innerText = required;
    }
}

function handleNuclearUnlockSuccess(folderId) {
    // Marker only: the PIN never arrives over the wire, so it cannot be cached.
    if (typeof clientNuclearUnlocked !== 'undefined') clientNuclearUnlocked.add(folderId);
    if (activeNuclearFolderId === folderId) {
        document.getElementById('nuclear-vote-modal').classList.add('hidden');
        showToast("Nuclear Vault Unlocked!", "success");
        activeNuclearFolderId = null;
    }
    if (typeof isHost !== 'undefined' && !isHost && clientCurrentDir && clientCurrentDir.id === folderId) {
        renderClientExplorer();
    }
}

function openNuclearModal(child) {
    activeNuclearFolderId = child.id;
    const modal = document.getElementById('nuclear-vote-modal');
    modal.classList.remove('hidden');
    
    // Reset UI
    const currentCount = (typeof activeNuclearVotes !== 'undefined' && activeNuclearVotes[child.id]) ? activeNuclearVotes[child.id].size : 0;
    document.getElementById('nuclear-current-votes').innerText = currentCount;
    document.getElementById('nuclear-required-votes').innerText = child.nuclearVotesRequired || 1;
    const pwdInput = document.getElementById('nuclear-password-input');
    pwdInput.value = '';
    pwdInput.placeholder = "Enter Launch Code";
    setTimeout(() => pwdInput.focus(), 60);
    
    const btnSubmit = document.getElementById('btn-submit-nuclear');
    const btnCancel = document.getElementById('btn-cancel-nuclear');
    
    // Remove old listeners to avoid multiple fires
    const newSubmit = btnSubmit.cloneNode(true);
    const newCancel = btnCancel.cloneNode(true);
    btnSubmit.parentNode.replaceChild(newSubmit, btnSubmit);
    btnCancel.parentNode.replaceChild(newCancel, btnCancel);
    
    newCancel.addEventListener('click', () => {
        modal.classList.add('hidden');
        activeNuclearFolderId = null;
    });

    pwdInput.onkeydown = (e) => {
        if (e.key === 'Enter') newSubmit.click();
    };
    
    newSubmit.addEventListener('click', () => {
        const pin = pwdInput.value;
        if (!pin || !pin.trim()) return;
        
        if (typeof isHost !== 'undefined' && isHost) {
            handleNuclearVote(child.id, 'host', pin.trim());
        } else {
            if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) {
                hostConnection.send({ type: 'NUCLEAR_VOTE', folderId: child.id, pin: pin.trim() });
            }
        }
        
        pwdInput.value = '';
        pwdInput.placeholder = "VOTE CAST... WAITING...";
    });
}

let currentRadarGuestId = null;
let currentRadarGuestAlias = null;
let currentRadarGuestColor = null;

function openRadarGuestModal(id, alias, color, avatar) {
    const radarGuestAvatar = document.getElementById('radar-guest-avatar');
    const safeAvatar = sanitizeAvatarUrl(avatar);
    const safeColor = sanitizeCssColor(color || '#00f0ff');
    if (safeAvatar) {
        radarGuestAvatar.style.backgroundImage = `url("${safeAvatar}")`;
        radarGuestAvatar.style.display = 'block';
        radarGuestDot.style.display = 'none';
    } else {
        radarGuestAvatar.style.backgroundImage = '';
        radarGuestAvatar.style.display = 'none';
        radarGuestDot.style.display = 'block';
    }

    currentRadarGuestId = id;
    currentRadarGuestAlias = alias;
    currentRadarGuestColor = safeColor;
    
    radarGuestName.textContent = alias;
    radarGuestDot.style.backgroundColor = safeColor;
    
    const radarPermSection = document.getElementById('radar-permissions-section');
    if (radarPermSection) {
        radarPermSection.style.display = (typeof isHost !== 'undefined' && isHost) ? 'block' : 'none';
    }

    const conn = connections.find(c => c.peer === id);
    if (conn) {
        if (!conn.permissions) conn.permissions = { upload: false, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false, chat: true };
        if (radarPermUpload) radarPermUpload.checked = !!conn.permissions.upload;
        if (radarPermDelete) radarPermDelete.checked = !!conn.permissions.delete;
        if (radarPermEdit) radarPermEdit.checked = !!conn.permissions.edit;
        if (radarPermWhiteboard) radarPermWhiteboard.checked = !!conn.permissions.whiteboard;
        if (radarPermScratchpad) radarPermScratchpad.checked = !!conn.permissions.scratchpad;
        if (radarPermCyberboard) radarPermCyberboard.checked = !!conn.permissions.cyberboard;
    }
    
    radarGuestModal.classList.remove('hidden');
}

if (btnCloseRadarModal) {
    btnCloseRadarModal.addEventListener('click', () => radarGuestModal.classList.add('hidden'));
}

[radarPermUpload, radarPermDelete, radarPermEdit, radarPermWhiteboard, radarPermScratchpad, radarPermCyberboard].forEach(checkbox => {
    if (checkbox) {
        checkbox.addEventListener('change', () => {
            if (!currentRadarGuestId) return;
            const conn = connections.find(c => c.peer === currentRadarGuestId);
            if (conn) {
                const prevWb = conn.permissions ? !!conn.permissions.whiteboard : false;
                const prevSp = conn.permissions ? !!conn.permissions.scratchpad : false;
                const prevCb = conn.permissions ? !!conn.permissions.cyberboard : false;
                const newWb = radarPermWhiteboard ? radarPermWhiteboard.checked : false;
                const newSp = radarPermScratchpad ? radarPermScratchpad.checked : false;
                const newCb = radarPermCyberboard ? radarPermCyberboard.checked : false;

                conn.permissions = {
                    upload: radarPermUpload ? radarPermUpload.checked : false,
                    delete: radarPermDelete ? radarPermDelete.checked : false,
                    edit: radarPermEdit ? radarPermEdit.checked : false,
                    whiteboard: newWb,
                    scratchpad: newSp,
                    cyberboard: newCb,
                    chat: conn.permissions ? conn.permissions.chat !== false : true
                };
                safeSend(conn, { type: 'GUEST_PERMISSIONS', permissions: conn.permissions });

                if (newWb && !prevWb) {
                    safeSend(conn, { type: 'WHITEBOARD_INVITE', hostName: (typeof getMyAlias === 'function' ? getMyAlias() : 'Host') });
                    if (wbCanvas && wbCanvas.width > 0) {
                        safeSend(conn, { type: 'WHITEBOARD_SYNC', image: wbCanvas.toDataURL() });
                    }
                } else if (!newWb && prevWb) {
                    safeSend(conn, { type: 'WHITEBOARD_REVOKED' });
                }

                if (newSp && !prevSp) {
                    safeSend(conn, { type: 'SCRATCHPAD_INVITE', hostName: (typeof getMyAlias === 'function' ? getMyAlias() : 'Host') });
                    if (typeof sendPadFullSync === 'function') sendPadFullSync(conn);
                } else if (!newSp && prevSp) {
                    safeSend(conn, { type: 'SCRATCHPAD_REVOKED' });
                    if (typeof onPeerDisconnectedFromPad === 'function') onPeerDisconnectedFromPad(conn.peer);
                }

                if (newCb && !prevCb) {
                    safeSend(conn, { type: 'CYBERBOARD_INVITE', hostName: (typeof getMyAlias === 'function' ? getMyAlias() : 'Host') });
                    if (typeof sendCyberboardFullSync === 'function') sendCyberboardFullSync(conn);
                } else if (!newCb && prevCb) {
                    safeSend(conn, { type: 'CYBERBOARD_REVOKED' });
                }

                if (typeof renderWbGuestList === 'function') renderWbGuestList();
                if (typeof renderSpGuestList === 'function') renderSpGuestList();
                if (typeof renderCbGuestList === 'function') renderCbGuestList();
            }
        });
    }
});

let radarAnimId = null;
function drawRadar() {
    if (radarAnimId) {
        cancelAnimationFrame(radarAnimId);
        radarAnimId = null;
    }
    if (radarModal && radarModal.classList.contains('hidden')) return;
    radarAnimId = requestAnimationFrame(drawRadar);
    try {
        const canvas = radarCanvas;
        if (!canvas || !canvas.parentElement) return;
        const pw = canvas.parentElement.clientWidth;
        const ph = canvas.parentElement.clientHeight;
        if (canvas.width !== pw || canvas.height !== ph) {
            canvas.width = pw;
            canvas.height = ph;
        }
        const ctx = canvas.getContext('2d');
        
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const cx = canvas.width / 2;
        const cy = canvas.height / 2;
        const radius = Math.max(40, Math.min(cx, cy) - 20);

        ctx.strokeStyle = 'rgba(57,255,20,0.2)';
        ctx.lineWidth = 1;
        for(let i=1; i<=3; i++) {
            ctx.beginPath(); ctx.arc(cx, cy, (radius/3)*i, 0, Math.PI*2); ctx.stroke();
        }
        ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, canvas.height); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(canvas.width, cy); ctx.stroke();

        ctx.fillStyle = guestColor || '#39ff14';
        ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '10px monospace';
        ctx.fillText("YOU", cx + 10, cy + 4);

        function hashStr(str) {
            let hash = 0;
            for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
            return Math.abs(hash);
        }
        
        const combinedPeers = Object.assign({}, activePeers);
        if (!isHost && hostConnection && hostConnection.open && hostConnection.peer && !combinedPeers[hostConnection.peer]) {
            const hInfo = window.hostPeerInfo || {};
            combinedPeers[hostConnection.peer] = {
                alias: hInfo.alias || hInfo.name || 'Host',
                color: sanitizeCssColor(hInfo.color || '#39ff14'),
                avatar: sanitizeAvatarUrl(hInfo.avatar)
            };
        }

        radarBlips = [];
        for (const [id, data] of Object.entries(combinedPeers)) {
            if (id === (peer ? peer.id : null)) continue;
            const h = hashStr(id);
            const angle = (h % 360) * (Math.PI / 180);
            const dist = 30 + (h % Math.max(1, radius - 50));
            const x = cx + Math.cos(angle) * dist;
            const y = cy + Math.sin(angle) * dist;
            const safeAvatar = sanitizeAvatarUrl(data.avatar);
            const safeColor = sanitizeCssColor(data.color || '#00f0ff');
            
            radarBlips.push({ id, x, y, alias: data.alias, color: safeColor, avatar: safeAvatar });
            
            if (safeAvatar) {
                if (!window.avatarCache) window.avatarCache = {};
                if (!window.avatarCache[id] || window.avatarCache[id]._src !== safeAvatar) {
                    const img = new Image();
                    img._src = safeAvatar;
                    img.src = safeAvatar;
                    window.avatarCache[id] = img;
                }
                const img = window.avatarCache[id];
                if (img.complete && img.naturalWidth > 0) {
                    ctx.save();
                    ctx.beginPath();
                    ctx.arc(x, y, 12, 0, Math.PI*2);
                    ctx.clip();
                    ctx.drawImage(img, x - 12, y - 12, 24, 24);
                    ctx.restore();
                    
                    ctx.strokeStyle = data.color || '#00f0ff';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(x, y, 12, 0, Math.PI*2);
                    ctx.stroke();
                } else {
                    ctx.fillStyle = data.color || '#00f0ff';
                    ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI*2); ctx.fill();
                }
            } else {
                ctx.fillStyle = data.color || '#00f0ff';
                ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI*2); ctx.fill();
            }
            
            ctx.fillStyle = '#fff';
            ctx.fillText(data.alias, x + 18, y + 4);
        }
    } catch (e) {}
}

if (radarCanvas) {
    radarCanvas.addEventListener('click', (e) => {
        const rect = radarCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        for (const blip of radarBlips) {
            const dx = x - blip.x;
            const dy = y - blip.y;
            if (dx*dx + dy*dy <= 100) {
                openRadarGuestModal(blip.id, blip.alias, blip.color, blip.avatar);
                break;
            }
        }
    });
}

// Start radar
drawRadar();


// --- RESTORED WHISPER & CALL LOGIC ---
function appendWhisper(name, text, color) {
    if (!whisperMessages) return;
    const el = document.createElement('div');
    el.style.marginBottom = '4px';
    const strong = document.createElement('strong');
    strong.style.color = sanitizeCssColor(color);
    strong.textContent = (name || 'Guest') + ': ';
    const span = document.createElement('span');
    span.style.color = '#fff';
    span.textContent = text || '';
    el.appendChild(strong);
    el.appendChild(span);
    whisperMessages.appendChild(el);
    whisperMessages.scrollTop = whisperMessages.scrollHeight;
}

function handleWhisper(data) {
    if (!data) return;
    if (whisperModal && whisperModal.classList.contains('hidden')) {
        openWhisper(data.fromId, data.fromAlias, data.fromColor);
        appendWhisper(data.fromAlias, data.msg, data.fromColor);
        return;
    }
    // Never mix messages from another peer into an active 1-on-1 thread
    if (whisperTarget && data.fromId && whisperTarget !== data.fromId) {
        showToast(`🔒 New whisper from ${data.fromAlias || 'Peer'}: "${String(data.msg || '').slice(0, 60)}"`, 'info');
        return;
    }
    appendWhisper(data.fromAlias, data.msg, data.fromColor);
}

function openWhisper(targetId, alias, color) {
    whisperTarget = targetId;
    const targetNameEl = document.getElementById('whisper-target-name');
    if (targetNameEl) {
        targetNameEl.textContent = 'Whispering: ' + (alias || 'Guest');
        targetNameEl.style.color = sanitizeCssColor(color);
    }
    whisperMessages.innerHTML = '';
    
    const radarGuestModal = document.getElementById('radar-guest-modal');
    if (radarGuestModal) radarGuestModal.classList.add('hidden');
    if (radarModal) radarModal.classList.add('hidden');
    
    whisperModal.classList.remove('hidden');
}

const btnRadarWhisper = document.getElementById('btn-radar-whisper');
const btnRadarCall = document.getElementById('btn-radar-call');

if (btnRadarWhisper) {
    btnRadarWhisper.addEventListener('click', () => {
        if (!currentRadarGuestId) return;
        openWhisper(currentRadarGuestId, currentRadarGuestAlias, currentRadarGuestColor);
    });
}

if (btnRadarCall) {
    btnRadarCall.addEventListener('click', () => {
        if (!currentRadarGuestId) return;
        const radarGuestModal = document.getElementById('radar-guest-modal');
        if (radarGuestModal) radarGuestModal.classList.add('hidden');
        openCallSetupModal(currentRadarGuestId, currentRadarGuestAlias || 'Guest', currentRadarGuestColor || 'var(--neon-green)');
    });
}

if (btnCloseWhisper) {
    btnCloseWhisper.addEventListener('click', () => {
        whisperModal.classList.add('hidden');
        whisperTarget = null;
        const callBanner = document.getElementById('active-call-banner');
        if (!callBanner || callBanner.classList.contains('hidden')) {
            endCommLink();
        }
    });
}

if (whisperForm) {
    whisperForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!whisperInput.value.trim() || !whisperTarget) return;
        
        const msg = whisperInput.value.trim();
        
        const myName = typeof profile !== 'undefined' && profile.name ? profile.name : (typeof guestAlias !== 'undefined' ? guestAlias : 'Me');
        const myColor = typeof profile !== 'undefined' && profile.color ? profile.color : (typeof guestColor !== 'undefined' ? guestColor : '#39ff14');
        
        // Whispers are AES-GCM encrypted to the immediate recipient (the host
        // for guest-origin whispers); the host re-encrypts for the final peer.
        const securePeerId = isHost ? whisperTarget : (hostConnection && hostConnection.peer);
        const securePayload = securePeerId ? await encryptE2EE(securePeerId, msg) : null;
        if (!securePayload) {
            showToast('Secure channel not ready — whisper not sent. Try again in a moment.', 'error');
            return;
        }
        whisperInput.value = '';
        appendWhisper(myName, msg, myColor);
        
        if (isHost) {
            const targetConn = connections.find(c => c.peer === whisperTarget);
            if (targetConn && targetConn.open) {
                targetConn.send({ type: 'WHISPER', fromId: peer.id, fromAlias: myName, fromColor: myColor, msg: '', enc: securePayload });
            }
        } else {
            if (hostConnection && hostConnection.open) {
                hostConnection.send({ type: 'WHISPER_RELAY', targetId: whisperTarget, fromId: peer.id, fromAlias: myName, fromColor: myColor, msg: '', enc: securePayload });
            }
        }
    });
}


// =========================================================================
// MODULE 1: END-TO-END EPHEMERAL ENCRYPTION (ECDH P-256 + AES-GCM-256)
// =========================================================================

let ecdhInitPromise = null;
let myEcdhPublicKeyRaw = null;
async function initEcdh() {
    try {
        if (!window.crypto || !window.crypto.subtle) return null;
        if (myEcdhKeyPair) return myEcdhKeyPair;
        if (!ecdhInitPromise) {
            ecdhInitPromise = window.crypto.subtle.generateKey(
                { name: "ECDH", namedCurve: "P-256" },
                true,
                ["deriveKey", "deriveBits"]
            ).then(kp => {
                myEcdhKeyPair = kp;
                return kp;
            }).catch(err => {
                ecdhInitPromise = null;
                throw err;
            });
        }
        return await ecdhInitPromise;
    } catch (err) {
        console.warn("ECDH initialization failed:", err);
        return null;
    }
}

async function getExportedPublicKey() {
    const kp = await initEcdh();
    if (!kp) return null;
    if (!myEcdhPublicKeyRaw) {
        const raw = await window.crypto.subtle.exportKey("raw", kp.publicKey);
        myEcdhPublicKeyRaw = new Uint8Array(raw);
    }
    return Array.from(myEcdhPublicKeyRaw);
}

async function handlePeerEcdhKey(peerId, rawPublicKeyArray) {
    try {
        // Uncompressed P-256 points are exactly 65 bytes; reject anything else
        // before handing it to WebCrypto.
        if (!peerId || !Array.isArray(rawPublicKeyArray) || rawPublicKeyArray.length !== 65) return null;
        const kp = await initEcdh();
        if (!kp) return null;
        const peerKey = await window.crypto.subtle.importKey(
            "raw",
            new Uint8Array(rawPublicKeyArray),
            { name: "ECDH", namedCurve: "P-256" },
            true,
            []
        );
        const sharedKey = await window.crypto.subtle.deriveKey(
            { name: "ECDH", public: peerKey },
            kp.privateKey,
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt", "decrypt"]
        );
        peerEcdhSharedKeys.set(peerId, sharedKey);
        peerEcdhPublicKeys.set(peerId, Uint8Array.from(rawPublicKeyArray));
        e2eeCapablePeers.add(peerId);
        refreshE2eeBadge();
        if (typeof printCli === 'function') {
            printCli(`[E2EE] Zero-knowledge session key established with ${peerId}`, 'var(--neon-green)');
        }
        return sharedKey;
    } catch (err) {
        console.warn(`ECDH key derivation failed for ${peerId}:`, err);
        return null;
    }
}

async function sendEcdhHandshake(conn) {
    if (!conn || !conn.open) return;
    try {
        const pubKey = await getExportedPublicKey();
        if (pubKey) {
            conn.send({ type: 'ECDH_KEY_EXCHANGE', publicKey: pubKey, sender: peer ? peer.id : null });
        }
    } catch(err) {
        console.warn("sendEcdhHandshake failed:", err);
    }
}

async function encryptE2EE(peerId, dataBufferOrObject) {
    const key = peerEcdhSharedKeys.get(peerId);
    if (!key) return null;
    try {
        let buffer;
        if (dataBufferOrObject instanceof ArrayBuffer) {
            buffer = dataBufferOrObject;
        } else if (ArrayBuffer.isView(dataBufferOrObject)) {
            buffer = dataBufferOrObject.buffer.slice(dataBufferOrObject.byteOffset, dataBufferOrObject.byteOffset + dataBufferOrObject.byteLength);
        } else if (typeof dataBufferOrObject === 'string') {
            buffer = new TextEncoder().encode(dataBufferOrObject);
        } else {
            const str = JSON.stringify(dataBufferOrObject);
            buffer = new TextEncoder().encode(str);
        }
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const encrypted = await window.crypto.subtle.encrypt(
            { name: "AES-GCM", iv },
            key,
            buffer
        );
        return {
            e2ee: true,
            iv: Array.from(iv),
            data: encrypted
        };
    } catch (e) {
        console.warn("encryptE2EE error:", e);
        return null;
    }
}

async function decryptE2EE(peerId, encObj) {
    const key = peerEcdhSharedKeys.get(peerId);
    if (!key) throw new Error("No shared key for peer");
    if (!encObj || !encObj.iv || !encObj.data) throw new Error("Malformed encrypted payload");
    const iv = new Uint8Array(encObj.iv);
    let cipher = encObj.data;
    if (!(cipher instanceof ArrayBuffer)) {
        if (ArrayBuffer.isView(cipher)) {
            cipher = cipher.buffer.slice(cipher.byteOffset, cipher.byteOffset + cipher.byteLength);
        } else if (cipher.buffer) {
            cipher = cipher.buffer.slice(cipher.byteOffset || 0, (cipher.byteOffset || 0) + (cipher.byteLength || cipher.buffer.byteLength));
        }
    }
    const decrypted = await window.crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        key,
        cipher
    );
    return decrypted;
}

// Resolve once the peer's ECDH shared key exists, so a transfer never starts
// before the secure channel is ready (and never silently downgrades).
const ecdhKeyWaiters = new Map();
async function waitForEcdhKey(peerId, timeoutMs = 10000) {
    const existing = peerEcdhSharedKeys.get(peerId);
    if (existing) return existing;
    const pending = ecdhKeyWaiters.get(peerId);
    if (pending) return pending;
    const waiter = (async () => {
        const started = Date.now();
        while (Date.now() - started < timeoutMs) {
            await new Promise(resolve => setTimeout(resolve, 100));
            const key = peerEcdhSharedKeys.get(peerId);
            if (key) return key;
        }
        return null;
    })().finally(() => { ecdhKeyWaiters.delete(peerId); });
    ecdhKeyWaiters.set(peerId, waiter);
    return waiter;
}

// Decrypt only after the handshake has produced this peer's key. DataChannel
// messages can arrive in the same tick as ECDH_KEY_EXCHANGE, so a receiver
// must not drop a valid encrypted chunk just because the key is still landing.
async function decryptE2EEWhenReady(peerId, encObj, timeoutMs = 12000) {
    const key = await waitForEcdhKey(peerId, timeoutMs);
    if (!key) throw new Error('No shared key for peer');
    return decryptE2EE(peerId, encObj);
}

async function encryptE2EEWhenReady(peerId, data, timeoutMs = 12000) {
    const key = await waitForEcdhKey(peerId, timeoutMs);
    if (!key) return null;
    return encryptE2EE(peerId, data);
}

// Pairwise safety fingerprint from the two ECDH public keys (sorted so both
// sides derive the same phrase). Public peer IDs are never used as key material.
function compareByteArrays(a, b) {
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i++) {
        if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
}

// The header lock reflects live peers only; clearing all keys or losing the
// last peer must not leave an "E2EE ACTIVE" claim on screen.
function refreshE2eeBadge() {
    const badge = document.getElementById('e2ee-badge');
    if (!badge) return;
    const activePeers = new Set();
    try {
        if (typeof isHost !== 'undefined' && isHost && Array.isArray(connections)) {
            connections.filter(c => c && c.open).forEach(c => activePeers.add(c.peer));
        }
        if (typeof hostConnection !== 'undefined' && hostConnection && hostConnection.open) {
            activePeers.add(hostConnection.peer);
        }
        if (typeof swarmConnections !== 'undefined' && Array.isArray(swarmConnections)) {
            swarmConnections.filter(c => c && c.open).forEach(c => activePeers.add(c.peer));
        }
    } catch (e) {}
    const activeKeys = Array.from(peerEcdhSharedKeys.keys()).filter(id => activePeers.has(id));
    const badgeLabel = badge.querySelector('span');
    if (activeKeys.length > 0) {
        const total = activePeers.size;
        const allKeyed = total <= activeKeys.length;
        badge.classList.remove('hidden');
        badge.classList.add('active');
        if (badgeLabel) badgeLabel.textContent = allKeyed ? 'E2EE LOCKED' : `E2EE ${activeKeys.length}/${total}`;
        badge.title = allKeyed
            ? `E2EE Active: AES-GCM-256 (ECDH P-256) for direct file chunks + whispers with ${activeKeys.length} peer${activeKeys.length === 1 ? '' : 's'}. Guest↔guest whispers relayed through the host are visible to the host.`
            : `E2EE with ${activeKeys.length} of ${total} active peers. ${total - activeKeys.length} legacy peer(s) use WebRTC transport encryption only. Guest↔guest whispers relayed through the host are visible to the host.`;
    } else {
        badge.classList.add('hidden');
        badge.classList.remove('active');
        if (badgeLabel) badgeLabel.textContent = 'E2EE LOCKED';
    }
}

// A peer that has sent ECDH must never be allowed to fall back to plaintext,
// even if its key derivation is still in flight. Legacy peers (no handshake at
// all) remain readable for rolling compatibility.
function peerRequiresE2EE(peerId) {
    return !!(peerId && (peerEcdhSharedKeys.has(peerId) || e2eeCapablePeers.has(peerId)));
}

async function computePeerSafetyFingerprint(peerId) {
    try {
        const peerPub = peerEcdhPublicKeys.get(peerId);
        if (!peerPub) return null;
        const myPubArr = await getExportedPublicKey();
        if (!myPubArr) return null;
        const myPub = new Uint8Array(myPubArr);
        const ordered = compareByteArrays(myPub, peerPub) <= 0 ? [myPub, peerPub] : [peerPub, myPub];
        const combined = new Uint8Array(ordered[0].length + ordered[1].length);
        combined.set(ordered[0], 0);
        combined.set(ordered[1], ordered[0].length);
        const digest = await window.crypto.subtle.digest('SHA-256', combined);
        const digestHex = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
        return await generateSafetyFingerprint('ECDH-P256|' + digestHex);
    } catch (err) {
        console.warn('Safety fingerprint error:', err);
        return null;
    }
}

// Auto-initialize ECDH keypair in background
initEcdh();


// =========================================================================
// MODULE 2: RESUMABLE TRANSFERS (INDEXEDDB CHUNK CACHE)
// =========================================================================

const activeTransferMetaCache = new Map();
const transferClearVersions = new Map();
let metaCacheSaveTimer = null;

async function flushTransferMetaCache() {
    metaCacheSaveTimer = null;
    for (const [metaKey, meta] of Array.from(activeTransferMetaCache.entries())) {
        const fid = meta && meta.fileId ? meta.fileId : metaKey.replace(/^transfer_meta_/, '');
        const versionBefore = transferClearVersions.get(fid) || 0;
        try {
            if ((transferClearVersions.get(fid) || 0) !== versionBefore || !activeTransferMetaCache.has(metaKey)) continue;
            await localforage.setItem(metaKey, meta);
            // If clearCachedTransfer ran while setItem was in flight, delete the resurrected key
            if ((transferClearVersions.get(fid) || 0) !== versionBefore) {
                await localforage.removeItem(metaKey).catch(() => {});
            }
        } catch(e) {}
    }
}

async function saveChunkToCache(fileId, chunkIndex, chunkData, meta = {}) {
    if (typeof localforage === 'undefined') return;
    const versionAtStart = transferClearVersions.get(fileId) || 0;
    const metaKey = `transfer_meta_${fileId}`;
    // Synchronously reserve or update the in-memory metadata object BEFORE any await
    // so concurrent first-wave chunk writes never overwrite each other's receivedIndices.
    let transferMeta = activeTransferMetaCache.get(metaKey);
    if (!transferMeta) {
        transferMeta = {
            fileId,
            name: meta.name || 'file',
            mime: meta.mime || 'application/octet-stream',
            size: meta.size || 0,
            totalChunks: meta.totalChunks || 1,
            receivedIndices: [],
            sha256: meta.sha256 || null,
            isEncrypted: meta.isEncrypted || false,
            salt: meta.salt || null,
            iv: meta.iv || null,
            updatedAt: Date.now(),
            _hydratedFromDb: false
        };
        activeTransferMetaCache.set(metaKey, transferMeta);
    }
    try {
        if (!transferMeta._hydratedFromDb) {
            transferMeta._hydratedFromDb = true;
            const existing = await localforage.getItem(metaKey);
            if ((transferClearVersions.get(fileId) || 0) !== versionAtStart) return;
            if (existing && Array.isArray(existing.receivedIndices)) {
                existing.receivedIndices.forEach(idx => {
                    if (!transferMeta.receivedIndices.includes(idx)) {
                        transferMeta.receivedIndices.push(idx);
                    }
                });
            }
        }
        if ((transferClearVersions.get(fileId) || 0) !== versionAtStart) return;
        await localforage.setItem(`chunk_${fileId}_${chunkIndex}`, chunkData);
        if ((transferClearVersions.get(fileId) || 0) !== versionAtStart) {
            // Transfer was cleared/burned while chunk write was in flight; scrub the stale chunk
            await localforage.removeItem(`chunk_${fileId}_${chunkIndex}`).catch(() => {});
            return;
        }
        const liveMeta = activeTransferMetaCache.get(metaKey) || transferMeta;
        activeTransferMetaCache.set(metaKey, liveMeta);
        if (!liveMeta.receivedIndices.includes(chunkIndex)) {
            liveMeta.receivedIndices.push(chunkIndex);
        }
        liveMeta.updatedAt = Date.now();
        if (!metaCacheSaveTimer) {
            metaCacheSaveTimer = setTimeout(flushTransferMetaCache, 500);
        }
        return liveMeta;
    } catch (e) {
        console.warn("saveChunkToCache failed:", e);
    }
}

async function getCachedTransferMeta(fileId) {
    if (typeof localforage === 'undefined') return null;
    try {
        const metaKey = `transfer_meta_${fileId}`;
        if (activeTransferMetaCache.has(metaKey)) {
            return activeTransferMetaCache.get(metaKey);
        }
        return await localforage.getItem(metaKey);
    } catch (e) {
        return null;
    }
}

async function getCachedChunk(fileId, chunkIndex) {
    if (typeof localforage === 'undefined') return null;
    try {
        return await localforage.getItem(`chunk_${fileId}_${chunkIndex}`);
    } catch (e) {
        return null;
    }
}

async function assembleFileFromCache(fileId) {
    if (typeof localforage === 'undefined') return null;
    try {
        const meta = await getCachedTransferMeta(fileId);
        if (!meta) return null;
        const chunks = [];
        for (let i = 0; i < meta.totalChunks; i++) {
            const ch = await localforage.getItem(`chunk_${fileId}_${i}`);
            if (!ch) return null;
            chunks.push(ch);
        }
        const blob = new Blob(chunks, { type: meta.mime });
        return { blob, meta };
    } catch (e) {
        console.error("assembleFileFromCache error:", e);
        return null;
    }
}

async function clearCachedTransfer(fileId, totalChunks = 0) {
    if (typeof localforage === 'undefined') return;
    try {
        transferClearVersions.set(fileId, (transferClearVersions.get(fileId) || 0) + 1);
        const metaKey = `transfer_meta_${fileId}`;
        const cachedMeta = activeTransferMetaCache.get(metaKey);
        activeTransferMetaCache.delete(metaKey);
        if (metaCacheSaveTimer && activeTransferMetaCache.size === 0) {
            clearTimeout(metaCacheSaveTimer);
            metaCacheSaveTimer = null;
        }
        const meta = cachedMeta || await localforage.getItem(metaKey);
        const count = Math.max(meta ? (Number(meta.totalChunks) || 0) : 0, Number(totalChunks) || 0);
        for (let i = 0; i < count; i++) {
            await localforage.removeItem(`chunk_${fileId}_${i}`);
        }
        await localforage.removeItem(metaKey);
    } catch (e) {
        console.warn("clearCachedTransfer error:", e);
    }
}

async function getMissingChunkIndices(fileId, totalChunks) {
    const meta = await getCachedTransferMeta(fileId);
    if (!meta || !meta.receivedIndices) {
        return Array.from({ length: totalChunks }, (_, i) => i);
    }
    const receivedSet = new Set(meta.receivedIndices);
    const missing = [];
    for (let i = 0; i < totalChunks; i++) {
        if (!receivedSet.has(i)) missing.push(i);
    }
    return missing;
}


// =========================================================================
// MODULE 3: MULTI-SOURCE SWARM TORRENTING (BITTORRENT IN BROWSER)
// =========================================================================

function broadcastNetworkMap() {
    if (!isHost) return;
    const map = connections.filter(c => c.open && c.isAuthenticated).map(c => c.peer);
    connections.forEach(c => {
        if (c.open && c.isAuthenticated) {
            try {
                c.send({ type: 'NETWORK_MAP', peers: map });
            } catch(e) {}
        }
    });
}

function registerSwarmAnnounce(peerId, fileId, totalChunks, name, mime, size) {
    const safeTotal = Math.min(Math.max(0, Math.floor(Number(totalChunks) || 0)), 100000);
    if (!peerId || !fileId || safeTotal <= 0) return;
    const key = `${peerId}:${fileId}`;
    if (!swarmBitfields.has(key)) {
        swarmBitfields.set(key, new Set());
    }
    const bitfield = swarmBitfields.get(key);
    for (let i = 0; i < safeTotal; i++) {
        bitfield.add(i);
    }
}

function registerSwarmHaves(peerId, fileId, chunkIndices) {
    const key = `${peerId}:${fileId}`;
    if (!swarmBitfields.has(key)) {
        swarmBitfields.set(key, new Set());
    }
    const bitfield = swarmBitfields.get(key);
    chunkIndices.forEach(idx => bitfield.add(idx));

    // If an active downloader is running for this file, wake up its pump!
    if (activeSwarmDownloads.has(fileId)) {
        activeSwarmDownloads.get(fileId).pump();
    }
    if (activeMediaStreamDownloader && activeMediaStreamDownloader.fileId === fileId) {
        activeMediaStreamDownloader.pump();
    }
}

function registerSwarmHave(peerId, fileId, chunkIndex) {
    const key = `${peerId}:${fileId}`;
    if (!swarmBitfields.has(key)) {
        swarmBitfields.set(key, new Set());
    }
    swarmBitfields.get(key).add(chunkIndex);

    // If an active downloader is running for this file, wake up its pump!
    if (activeSwarmDownloads.has(fileId)) {
        activeSwarmDownloads.get(fileId).pump();
    }
    if (activeMediaStreamDownloader && activeMediaStreamDownloader.fileId === fileId) {
        activeMediaStreamDownloader.pump();
    }
}

let pendingSwarmHaves = {};
let swarmHaveTimer = null;

function flushSwarmHaves() {
    swarmHaveTimer = null;
    const entries = Object.entries(pendingSwarmHaves);
    pendingSwarmHaves = {};

    entries.forEach(([fileId, info]) => {
        const indices = Array.from(info.indices);
        if (indices.length === 0) return;
        const msg = {
            type: 'SWARM_HAVES',
            fileId,
            chunkIndices: indices,
            totalChunks: info.totalChunks,
            fromPeer: (typeof peer !== 'undefined' && peer) ? peer.id : null
        };
        if (!isHost && hostConnection && hostConnection.open) {
            try { hostConnection.send(msg); } catch(e) {}
        }
        if (Array.isArray(swarmConnections) && isGuestSwarmFileSafeForDirectPeers(fileId)) {
            swarmConnections.forEach(c => {
                if (c.open && c._swarmAuthorized && isSwarmPeerAuthorized(c.peer)) {
                    try { c.send(msg); } catch(e) {}
                }
            });
        }
        if (typeof isHost !== 'undefined' && isHost && Array.isArray(connections)) {
            const node = vfs.findNode(fileId);
            if (node) {
                connections.forEach(c => {
                    if (c.open && c.isAuthenticated && isNodeAuthorizedForConnection(node, c)) {
                        try { c.send(msg); } catch(e) {}
                    }
                });
            }
        }
    });
}

function broadcastSwarmHave(fileId, chunkIndex, totalChunks) {
    if (!pendingSwarmHaves[fileId]) {
        pendingSwarmHaves[fileId] = { totalChunks, indices: new Set() };
    }
    pendingSwarmHaves[fileId].indices.add(chunkIndex);
    if (!swarmHaveTimer) {
        swarmHaveTimer = setTimeout(flushSwarmHaves, 100);
    }
}

async function handleHostSwarmChunkRequest(conn, fileId, chunkIndex) {
    if (!conn || !conn.isAuthenticated) return;
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0) return;
    const node = vfs.findNode(fileId);
    if (!node || node.type !== 'file' || !isNodeAuthorizedForConnection(node, conn)) return;
    try {
        let blob = node.fileObj;
        if (node.isNative) blob = await getCachedNativeDecryptedBlob(node);
        if (!blob) return;

        const start = chunkIndex * CHUNK_SIZE;
        if (blob.size === 0 ? chunkIndex !== 0 : start >= blob.size) return;
        const end = Math.min(start + CHUNK_SIZE, blob.size);
        const slice = blob.slice(start, end);
        const arrayBuffer = await slice.arrayBuffer();

        if (!node.sha256 && chunkIndex === 0 && typeof computeSha256Hex === 'function') {
            try { node.sha256 = await computeSha256Hex(blob); } catch (e) {}
        }

        if (conn && conn.open) {
            const encryptedChunk = await encryptE2EEWhenReady(conn.peer, arrayBuffer);
            if (!encryptedChunk) return;
            conn.send({
                type: 'SWARM_CHUNK_DATA',
                fileId: fileId,
                chunkIndex: chunkIndex,
                chunk: encryptedChunk.data,
                iv: encryptedChunk.iv,
                sha256: chunkIndex === 0 ? (node.sha256 || null) : undefined,
                e2ee: true
            });
            // Count a streamed file once per channel for burn acknowledgement.
            markBurnDelivery(conn, fileId, true);
            const now = Date.now();
            if (window.triggerCyberspaceBeam && (!conn._lastBeamTime || now - conn._lastBeamTime > 250)) {
                conn._lastBeamTime = now;
                window.triggerCyberspaceBeam('host', conn.peer, '#ff00ff');
            }
        }
    } catch (err) {
        console.warn(`Host error serving swarm chunk ${chunkIndex} for ${fileId}:`, err);
    }
}

// In-memory LRU RAM Seeder Cache for completed guest downloads & streams (configurable limit)
const seededSwarmFiles = new Map();
function getMaxSeededSwarmBytes() {
    if (window.LocalCastSettings && typeof window.LocalCastSettings.getMaxSeederBytes === 'function') {
        return window.LocalCastSettings.getMaxSeederBytes();
    }
    return 150 * 1024 * 1024;
}

function cacheSeededSwarmFile(fileId, blob, meta = {}) {
    if (!fileId || !blob) return;
    const maxBytes = getMaxSeededSwarmBytes();
    if (blob.size > maxBytes) return;
    if (seededSwarmFiles.has(fileId)) {
        seededSwarmFiles.delete(fileId);
    }
    let currentBytes = 0;
    seededSwarmFiles.forEach(entry => { currentBytes += (entry.size || 0); });
    while (currentBytes + blob.size > maxBytes && seededSwarmFiles.size > 0) {
        const oldestKey = seededSwarmFiles.keys().next().value;
        const removed = seededSwarmFiles.get(oldestKey);
        currentBytes -= (removed ? removed.size : 0);
        seededSwarmFiles.delete(oldestKey);
        localFileBitfields.delete(oldestKey);
    }
    const totalChunks = meta.totalChunks || Math.max(1, Math.ceil(blob.size / CHUNK_SIZE));
    seededSwarmFiles.set(fileId, {
        blob,
        name: meta.name || 'file',
        mime: meta.mime || blob.type || 'application/octet-stream',
        size: blob.size,
        totalChunks,
        sha256: meta.sha256 || null,
        timestamp: Date.now()
    });
    if (!localFileBitfields.has(fileId)) {
        localFileBitfields.set(fileId, new Set());
    }
    const bf = localFileBitfields.get(fileId);
    const allIndices = [];
    for (let i = 0; i < totalChunks; i++) {
        bf.add(i);
        allIndices.push(i);
    }
    // Announce full bitfield to Host and connected swarm peers
    const msg = {
        type: 'SWARM_HAVES',
        fileId,
        chunkIndices: allIndices,
        totalChunks,
        fromPeer: (typeof peer !== 'undefined' && peer) ? peer.id : null
    };
    if (!isHost && hostConnection && hostConnection.open) {
        try { hostConnection.send(msg); } catch (e) {}
    }
    if (Array.isArray(swarmConnections) && isGuestSwarmFileSafeForDirectPeers(fileId)) {
        swarmConnections.forEach(c => {
            if (c.open && c._swarmAuthorized && isSwarmPeerAuthorized(c.peer)) {
                try { c.send(msg); } catch (e) {}
            }
        });
    }
}

function sendExistingSwarmBitfieldsToConn(conn) {
    if (!conn || !conn.open || !conn.isAuthenticated || typeof swarmBitfields === 'undefined') return;
    swarmBitfields.forEach((bitfield, key) => {
        const sepIdx = key.indexOf(':');
        if (sepIdx === -1) return;
        const peerId = key.slice(0, sepIdx);
        const fileId = key.slice(sepIdx + 1);
        if (peerId === conn.peer) return;
        const node = vfs.findNode(fileId);
        if (!node || !isNodeAuthorizedForConnection(node, conn)) return;
        // Verify peer is still connected
        const peerStillActive = connections.some(c => c.peer === peerId && c.open && c.isAuthenticated);
        if (!peerStillActive) return;
        const indices = Array.from(bitfield);
        if (indices.length > 0) {
            try {
                conn.send({
                    type: 'SWARM_HAVES',
                    fileId,
                    chunkIndices: indices,
                    fromPeer: peerId
                });
            } catch (e) {}
        }
    });
}

// Guest-to-guest swarm is only for files outside secured trees. Vault,
// password-folder, nuclear, native, and Dead Drop content stays host-only so a
// peer that cached a chunk cannot bypass the host's per-connection checks.
function isGuestSwarmFileSafeForDirectPeers(fileId) {
    if (typeof isHost !== 'undefined' && isHost) return true;
    if (typeof clientVFS === 'undefined' || !clientVFS) return false;
    const node = findClientNode(clientVFS, fileId);
    if (!node || node.type !== 'file') return false;
    let current = node;
    while (current) {
        if (current.isVault || current.isLocked || current.isSecured || current.isNuclear ||
            current.isNative || current.isNativeRoot || current.isHidden || current.isHoneyPot ||
            current.hasPassword || current.password ||
            current.isBurn || current.burnMaxDownloads || current.burnExpiresAt) return false;
        current = current.parent;
    }
    return true;
}

async function handleGuestSwarmChunkRequest(conn, fileId, chunkIndex, requesterPeer = null) {
    try {
        // Host requests (including relayed guest requests) are already authorized
        // against vfs. Direct guest peers are not, so never serve them protected
        // content that may be cached from an unlocked vault.
        if (conn !== hostConnection && (!conn._swarmAuthorized || !isSwarmPeerAuthorized(conn.peer) || !isGuestSwarmFileSafeForDirectPeers(fileId))) return;
        let chunkData = null;
        // 1. Check active SwarmDownloader in-memory chunks
        if (activeSwarmDownloads.has(fileId)) {
            const dl = activeSwarmDownloads.get(fileId);
            if (dl && dl.chunks && dl.chunks[chunkIndex]) {
                chunkData = dl.chunks[chunkIndex];
            }
        }
        // 2. Check active Media Stream downloader in-memory chunks
        if (!chunkData && activeMediaStreamDownloader && activeMediaStreamDownloader.fileId === fileId) {
            if (activeMediaStreamDownloader.chunks && activeMediaStreamDownloader.chunks[chunkIndex]) {
                chunkData = activeMediaStreamDownloader.chunks[chunkIndex];
            }
        }
        // 3. Check completed RAM Seeder Cache (seededSwarmFiles)
        if (!chunkData && seededSwarmFiles.has(fileId)) {
            const seeded = seededSwarmFiles.get(fileId);
            if (seeded && seeded.blob) {
                const start = chunkIndex * CHUNK_SIZE;
                const end = Math.min(start + CHUNK_SIZE, seeded.blob.size);
                if (seeded.blob.size === 0 ? start === 0 : start < seeded.blob.size) {
                    chunkData = await seeded.blob.slice(start, end).arrayBuffer();
                }
            }
        }
        // 4. Check legacy incomingTransfers or IndexedDB chunk cache
        if (!chunkData && incomingTransfers[fileId] && incomingTransfers[fileId].chunks && incomingTransfers[fileId].chunks[chunkIndex]) {
            chunkData = incomingTransfers[fileId].chunks[chunkIndex];
        }
        if (!chunkData) {
            chunkData = await getCachedChunk(fileId, chunkIndex);
        }

        if (chunkData && conn && conn.open) {
            const encryptedChunk = await encryptE2EEWhenReady(conn.peer, chunkData);
            if (!encryptedChunk) return;
            if (requesterPeer && conn === hostConnection) {
                conn.send({
                    type: 'SWARM_RELAY_CHUNK',
                    targetPeer: requesterPeer,
                    fileId: fileId,
                    chunkIndex: chunkIndex,
                    chunk: encryptedChunk.data,
                    iv: encryptedChunk.iv,
                    e2ee: true
                });
            } else {
                conn.send({
                    type: 'SWARM_CHUNK_DATA',
                    fileId: fileId,
                    chunkIndex: chunkIndex,
                    chunk: encryptedChunk.data,
                    iv: encryptedChunk.iv,
                    e2ee: true,
                    fromPeer: (typeof peer !== 'undefined' && peer) ? peer.id : null
                });
            }
            const now = Date.now();
            if (window.triggerCyberspaceBeam && (!conn._lastBeamTime || now - conn._lastBeamTime > 250)) {
                conn._lastBeamTime = now;
                const to = requesterPeer || ((conn.peer === hostConnection?.peer) ? 'host' : conn.peer);
                window.triggerCyberspaceBeam(peer.id, to, '#fcee0a');
            }
        }
    } catch (err) {
        console.warn(`Guest error serving swarm chunk ${chunkIndex} for ${fileId}:`, err);
    }
}

function handleIncomingSwarmChunk(fileId, chunkIndex, chunkData, fromPeerId, extraMeta = null) {
    const now = Date.now();
    if (window.triggerCyberspaceBeam && (!window._lastSwarmChunkBeamTime || now - window._lastSwarmChunkBeamTime > 250)) {
        window._lastSwarmChunkBeamTime = now;
        const to = (typeof isHost !== 'undefined' && isHost) ? 'host' : (peer ? peer.id : 'unknown');
        const from = fromPeerId === (hostConnection && hostConnection.peer) ? 'host' : fromPeerId;
        window.triggerCyberspaceBeam(from, to, '#fcee0a');
    }
    if (activeSwarmDownloads.has(fileId)) {
        activeSwarmDownloads.get(fileId).receiveChunk(chunkIndex, chunkData, fromPeerId, extraMeta);
    }
    if (activeMediaStreamDownloader && activeMediaStreamDownloader.fileId === fileId) {
        activeMediaStreamDownloader.receiveChunk(chunkIndex, chunkData, fromPeerId, extraMeta);
    }
}

// SwarmDownloader class is provided by js/swarm.js (VerifiedSwarmDownloader -> window.SwarmDownloader)

function startSwarmDownload(fileId) {
    const node = findClientNode(clientVFS, fileId);
    if (!node) return;
    if (activeSwarmDownloads.has(fileId)) {
        try { activeSwarmDownloads.get(fileId).abort(); } catch (e) {}
        activeSwarmDownloads.delete(fileId);
    }
    const fileSize = (typeof node.size === 'number' && !isNaN(node.size) && node.size >= 0) ? node.size : 0;
    const totalChunks = fileSize === 0 ? 1 : Math.max(1, Math.ceil(fileSize / CHUNK_SIZE));
    createTransferItem(fileId, node.name, 'download', { isSwarm: true, totalChunks, totalSize: fileSize, initialState: 'connecting' });

    const resetDownloadButton = () => {
        if (activePreviewFileId !== fileId) return;
        document.getElementById('preview-loader-container')?.classList.add('hidden');
        btnRequestFile?.classList.remove('hidden');
    };

    const downloader = new SwarmDownloader({
        fileId,
        fileName: node.name,
        fileMime: node.mime,
        fileSize,
        totalChunks,
        expectedSha256: node.sha256 || null,
        isEncrypted: !!node.isEncrypted,
        isSequential: false,
        onStateChange: (state, detail) => {
            if (window.LocalCastTransfers) {
                window.LocalCastTransfers.updateTransferState(fileId, state, detail);
            }
            const previewPct = document.getElementById('preview-progress-text');
            if (previewPct && state === 'verifying') {
                previewPct.textContent = 'Verifying SHA-256...';
            }
        },
        onChunk: (index, chunk) => {
            const pct = Math.floor((downloader.completedIndices.size / totalChunks) * 100);
            const previewPct = document.getElementById('preview-progress-text');
            if (previewPct) {
                previewPct.textContent = `${pct}% (${downloader.getSwarmTelemetryLabel()})`;
            }
            updateTransferProgress(fileId, chunk ? (chunk.byteLength || chunk.size || 0) : 0, fileSize, index);
        },
        onComplete: async (blob, verifyInfo = {}) => {
            if (downloader.meshChunksCount > 0) {
                showToast(`⚡ Multi-Peer Swarm stitched ${downloader.meshChunksCount}/${totalChunks} verified chunks from mesh peers!`, 'success');
            }
            if (node.isEncrypted) {
                // CRITICAL FIX (Issue 2): NEVER call finishTransfer() before decryption succeeds!
                let pass = typeof clientUnlockedVaults[fileId] === 'string' ? clientUnlockedVaults[fileId] : null;
                if (!pass) {
                    let cur = node.parent || clientCurrentDir;
                    while (cur) {
                        if (typeof clientUnlockedVaults[cur.id] === 'string' && clientUnlockedVaults[cur.id].length > 0) {
                            pass = clientUnlockedVaults[cur.id];
                            break;
                        }
                        cur = cur.parent;
                    }
                }
                await decryptVerifiedBlobWithRetry({
                    fileId,
                    fileName: node.name,
                    fileMime: node.mime,
                    encryptedBlob: blob,
                    salt: node.salt,
                    iv: node.iv,
                    cachedPassword: pass,
                    verified: !!verifyInfo.verified,
                    sha256: verifyInfo.sha256 || null,
                    totalChunks,
                    onDecrypted: async (decryptedBlob) => {
                        triggerDownload(decryptedBlob, node.name, node.mime, fileId);
                        finishTransfer(fileId, {
                            verified: !!verifyInfo.verified,
                            sha256: verifyInfo.sha256 || null,
                            encrypted: true,
                            size: decryptedBlob.size
                        });
                        if (typeof clearCachedTransfer === 'function') {
                            clearCachedTransfer(fileId, totalChunks);
                        }
                        if (typeof renderClientExplorer === 'function') {
                            renderClientExplorer();
                        }
                    },
                    onCancel: () => {
                        if (typeof clearCachedTransfer === 'function') {
                            clearCachedTransfer(fileId, totalChunks);
                        }
                        resetDownloadButton();
                    }
                });
                activeSwarmDownloads.delete(fileId);
            } else {
                triggerDownload(blob, node.name, node.mime, fileId);
                finishTransfer(fileId, {
                    verified: !!verifyInfo.verified,
                    sha256: verifyInfo.sha256 || null,
                    size: blob.size
                });
                if (typeof clearCachedTransfer === 'function') {
                    clearCachedTransfer(fileId, totalChunks);
                }
                if (typeof renderClientExplorer === 'function') {
                    renderClientExplorer();
                }
                activeSwarmDownloads.delete(fileId);
            }
        },
        onError: (err) => {
            const msg = String(err || 'SWARM_FAILED');
            failTransfer(fileId, msg);
            resetDownloadButton();
            showToast(`Transfer failed for "${node.name}": ${msg}`, 'error');
            activeSwarmDownloads.delete(fileId);
        },
        onCancel: () => {
            resetDownloadButton();
            activeSwarmDownloads.delete(fileId);
        }
    });

    activeSwarmDownloads.set(fileId, downloader);
    downloader.start();
}


// =========================================================================
// MODULE 4: STREAMING VIDEO/AUDIO TORRENT PLAYER
// =========================================================================

let currentMediaNodeMeta = null;

async function startMediaStream(fileId, name, mime, size) {
    previewModal.classList.add('hidden');
    revokeActiveMediaModalUrls();
    mediaModal.classList.remove('hidden');
    mediaTitle.innerText = name;
    mediaContainer.innerHTML = '';
    currentMediaNodeMeta = { id: fileId, name, mime, size };

    const bufferContainer = document.getElementById('stream-buffer-container');
    const bufferDetail = document.getElementById('stream-buffer-detail');
    const bufferPct = document.getElementById('stream-buffer-pct');
    const bufferFill = document.getElementById('stream-buffer-fill');

    if (bufferContainer) bufferContainer.classList.remove('hidden');
    if (bufferFill) bufferFill.style.width = '0%';
    if (bufferPct) bufferPct.textContent = '0%';
    if (bufferDetail) {
        bufferDetail.textContent = 'INITIALIZING STREAM...';
        bufferDetail.style.color = 'var(--neon-blue)';
    }

    if (btnDownloadMedia) {
        btnDownloadMedia.style.display = 'none';
    }

    const numericSize = Number(size);
    const safeFileSize = (size !== undefined && size !== null && Number.isFinite(numericSize) && numericSize >= 0) ? numericSize : null;
    let totalChunks = safeFileSize !== null ? Math.max(1, Math.ceil(safeFileSize / CHUNK_SIZE)) : 0;
    if (safeFileSize === null) {
        // Size was not announced: try the peer bitfield to infer the chunk count.
        try {
            if (typeof swarmBitfields !== 'undefined' && swarmBitfields) {
                swarmBitfields.forEach((bits, key) => {
                    if (key.endsWith(`:${fileId}`) && bits && bits.size) {
                        totalChunks = Math.max(totalChunks, bits.size);
                    }
                });
            }
        } catch (e) {}
    }
    if (safeFileSize === null && totalChunks === 0) {
        if (bufferContainer) bufferContainer.classList.add('hidden');
        mediaContainer.innerHTML = '<div style="padding: 2rem; text-align: center; color: var(--neon-red); font-family: var(--font-mono);">STREAM UNAVAILABLE: FILE SIZE UNKNOWN. Ask the host to share this file again.</div>';
        showToast('Stream unavailable: file size unknown.', 'error');
        return;
    }
    let mediaElement = null;
    let playbackStarted = false;
    let lastPartialUrl = null;
    const streamChunks = new Array(totalChunks);
    let receivedCount = 0;

    const lowerName = (name || '').toLowerCase();
    const isVideo = (mime && mime.startsWith('video/')) || lowerName.endsWith('.mp4') || lowerName.endsWith('.webm') || lowerName.endsWith('.ogg') || lowerName.endsWith('.mov') || lowerName.endsWith('.mkv');
    const isAudio = (mime && mime.startsWith('audio/')) || lowerName.endsWith('.mp3') || lowerName.endsWith('.wav') || lowerName.endsWith('.m4a') || lowerName.endsWith('.flac') || lowerName.endsWith('.aac');

    if (isVideo) {
        mediaContainer.innerHTML = `<video id="active-stream-media" controls autoplay playsinline style="width:100%; max-height:70vh; display:block; background:#000;"></video>`;
        mediaElement = document.getElementById('active-stream-media');
    } else if (isAudio) {
        mediaContainer.innerHTML = `<div style="padding: 2rem; text-align: center;"><div style="font-family: var(--font-mono); color: var(--neon-blue); margin-bottom: 1rem;">⚡ STREAMING P2P AUDIO</div><audio id="active-stream-media" controls autoplay style="width:100%;"></audio></div>`;
        mediaElement = document.getElementById('active-stream-media');
    } else {
        mediaContainer.innerHTML = `<div style="padding: 2rem; text-align: center; color: var(--neon-blue);">STREAMING PREVIEW...</div>`;
    }

    if (mediaElement && typeof bindWatchPartyMediaEvents === 'function') {
        bindWatchPartyMediaEvents(mediaElement);
    }

    if (activeMediaStreamDownloader) {
        activeMediaStreamDownloader.abort();
        activeMediaStreamDownloader = null;
    }

    const streamNode = typeof findClientNode === 'function' ? findClientNode(clientVFS, fileId) : null;
    const isEncryptedStream = !!(streamNode && streamNode.isEncrypted);
    if (btnWatchPartyToggle) btnWatchPartyToggle.classList.remove('hidden');

    const downloader = new SwarmDownloader({
        fileId,
        fileName: name,
        fileMime: mime,
        fileSize: safeFileSize,
        totalChunks,
        isSequential: true, // Sequential chunks 0, 1, 2, 3...
        onChunk: (index, chunk) => {
            streamChunks[index] = chunk;
            receivedCount++;

            const pct = Math.floor((receivedCount / totalChunks) * 100);
            if (bufferFill) bufferFill.style.width = `${pct}%`;
            if (bufferPct) bufferPct.textContent = `${pct}%`;
            if (bufferDetail) {
                bufferDetail.textContent = isEncryptedStream
                    ? `ENCRYPTED STREAM BUFFERING ${receivedCount}/${totalChunks} • ${downloader.getSwarmTelemetryLabel()}`
                    : `BUFFERED ${receivedCount}/${totalChunks} CHUNKS • ${downloader.getSwarmTelemetryLabel()}`;
            }

            // Skip partial unencrypted playback if Vault ciphertext needs full decryption first
            if (!isEncryptedStream && !playbackStarted && streamChunks[0]) {
                const consecutive = [];
                for (let i = 0; i < totalChunks; i++) {
                    if (streamChunks[i]) consecutive.push(streamChunks[i]);
                    else break;
                }
                const contiguousPct = Math.floor((consecutive.length / totalChunks) * 100);
                if (consecutive.length >= Math.min(4, totalChunks) || contiguousPct >= 10) {
                    playbackStarted = true;
                    const partialBlob = new Blob(consecutive, { type: mime });
                    const partialUrl = URL.createObjectURL(partialBlob);
                    lastPartialUrl = partialUrl;
                    if (mediaElement) {
                        mediaElement.src = partialUrl;
                        if (typeof applyPendingWatchPartyState === 'function') {
                            applyPendingWatchPartyState(mediaElement);
                        } else {
                            mediaElement.play().catch(e => console.log("Stream play awaiting user gesture:", e));
                        }
                    }
                    if (bufferDetail) {
                        bufferDetail.textContent = `⚡ LIVE STREAM ACTIVE • ${downloader.getSwarmTelemetryLabel()}`;
                        bufferDetail.style.color = 'var(--neon-green)';
                    }
                }
            }
        },
        onComplete: async (rawBlob) => {
            if (downloader.aborted || activeMediaStreamDownloader !== downloader) return;
            let fullBlob = rawBlob;
            if (isEncryptedStream && streamNode) {
                let pass = null;
                let cur = streamNode.parent || clientCurrentDir;
                while (cur) {
                    if (typeof clientUnlockedVaults[cur.id] === 'string' && clientUnlockedVaults[cur.id].length > 0) {
                        pass = clientUnlockedVaults[cur.id];
                        break;
                    }
                    cur = cur.parent;
                }
                if (!pass) {
                    pass = await cyberPrompt(`Enter password to decrypt stream "${name}":`, "", "VAULT DECRYPTION");
                }
                if (downloader.aborted || activeMediaStreamDownloader !== downloader) return;
                if (!pass) {
                    if (bufferDetail) {
                        bufferDetail.textContent = 'DECRYPTION CANCELLED';
                        bufferDetail.style.color = 'var(--neon-red)';
                    }
                    activeMediaStreamDownloader = null;
                    return;
                }
                try {
                    const buf = await rawBlob.arrayBuffer();
                    const decBuf = await decryptFile(buf, pass, streamNode.salt, streamNode.iv);
                    if (downloader.aborted || activeMediaStreamDownloader !== downloader) return;
                    fullBlob = new Blob([decBuf], { type: mime });
                } catch (decErr) {
                    if (bufferDetail) {
                        bufferDetail.textContent = 'DECRYPTION FAILED: ' + decErr.message;
                        bufferDetail.style.color = 'var(--neon-red)';
                    }
                    activeMediaStreamDownloader = null;
                    return;
                }
            }
            if (downloader.aborted || activeMediaStreamDownloader !== downloader) return;
            if (fileId && hostConnection && hostConnection.open && hasBurnPolicyInLineage(clientVFS, fileId)) {
                hostConnection.send({ type: 'BURN_CONSUMED', fileId: fileId });
            }
            const fullUrl = URL.createObjectURL(fullBlob);
            if (bufferDetail) {
                bufferDetail.textContent = `⚡ STREAM COMPLETE (${downloader.getSwarmTelemetryLabel()})`;
                bufferDetail.style.color = 'var(--neon-green)';
            }
            if (bufferFill) bufferFill.style.width = '100%';
            if (mediaElement) {
                if (!playbackStarted) {
                    mediaElement.src = fullUrl;
                    if (typeof applyPendingWatchPartyState === 'function') {
                        applyPendingWatchPartyState(mediaElement);
                    } else {
                        mediaElement.play().catch(e => console.log("Playback play error:", e));
                    }
                } else {
                    const curTime = mediaElement.currentTime;
                    const wasPaused = mediaElement.paused;
                    const curRate = mediaElement.playbackRate || 1;
                    _wpSuppressEvents = true;
                    if (_wpSuppressTimer) clearTimeout(_wpSuppressTimer);
                    _wpSuppressTimer = setTimeout(() => { _wpSuppressEvents = false; }, 1200);
                    mediaElement.addEventListener('loadedmetadata', () => {
                        try {
                            mediaElement.currentTime = curTime;
                            mediaElement.playbackRate = curRate;
                        } catch(e) {}
                        if (!wasPaused) mediaElement.play().catch(e => console.log("Stream play error:", e));
                        if (_wpSuppressTimer) clearTimeout(_wpSuppressTimer);
                        _wpSuppressTimer = setTimeout(() => { _wpSuppressEvents = false; }, 350);
                    }, { once: true });
                    mediaElement.src = fullUrl;
                    if (lastPartialUrl) {
                        URL.revokeObjectURL(lastPartialUrl);
                        lastPartialUrl = null;
                    }
                }
            }

            if (btnDownloadMedia) {
                btnDownloadMedia.href = fullUrl;
                btnDownloadMedia.download = name;
                btnDownloadMedia.style.display = 'block';
                btnDownloadMedia.textContent = 'DOWNLOAD BUFFERED FILE';
            }
            if (typeof clearCachedTransfer === 'function') {
                clearCachedTransfer(fileId, totalChunks);
            }
            activeMediaStreamDownloader = null;
        },
        onError: (err) => {
            if (bufferDetail) {
                bufferDetail.textContent = 'STREAM ERROR: ' + err;
                bufferDetail.style.color = 'var(--neon-red)';
            }
            activeMediaStreamDownloader = null;
        }
    });

    activeMediaStreamDownloader = downloader;
    downloader.start();
}


// Logo click resets to fresh Host mode if in client or query session.
// Bind only to the logo itself so the connection badge and room timer beside
// it never trigger a reload.
document.querySelectorAll('.logo-container').forEach(el => {
    const logo = el.querySelector('.logo') || el;
    logo.style.cursor = 'pointer';
    logo.title = 'Local-Cast Mesh (Click to go Home)';
    logo.addEventListener('click', () => {
        if (window.location.search) {
            window.location.href = window.location.origin + window.location.pathname;
        }
    });
});

// Clean up PeerJS connection on page unload
window.addEventListener('beforeunload', () => {
    if (peer && !peer.destroyed) {
        try { peer.destroy(); } catch(e) {}
    }
});

// =========================================================================
// VANITY ROOM CODES, JOIN ROOM MODAL & .LCROOM WORKSPACE SNAPSHOTS
// =========================================================================
function openJoinRoomModal() {
    const modal = document.getElementById('join-room-modal');
    const inp = document.getElementById('join-room-code-input');
    if (inp) {
        inp.value = '';
        clearRoomInputError(inp);
    }
    if (modal) modal.classList.remove('hidden');
}

function closeJoinRoomModal() {
    const modal = document.getElementById('join-room-modal');
    if (modal) modal.classList.add('hidden');
}

function getRoomDestination(inputValue) {
    const text = typeof inputValue === 'string' ? inputValue.trim() : '';
    if (!text) return '';
    const raw = extractRoomParam(text);
    // At the invite entry point, never silently turn punctuation or pasted
    // non-invite URLs into a different room.
    if (!/^[a-zA-Z0-9_-]{3,}$/.test(raw)) return '';
    const prefix = raw.match(/^(lc_room_|host_|guest_|magic_)/i);
    if ((!prefix && raw.length > 24) || (prefix && prefix[0].toLowerCase() === 'lc_room_' && raw.length > 32)) return '';
    const normalized = normalizeRoomPeerId(raw);
    return normalized ? getHostShareUrl(normalized) : '';
}

function showRoomInputError(input) {
    const message = 'Enter a room code with at least 3 characters (letters, numbers, dashes or underscores), or paste a room invite link.';
    if (!input) return;
    const error = document.getElementById(input.getAttribute('aria-describedby'));
    if (error) error.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
}

function clearRoomInputError(input) {
    const error = document.getElementById(input.getAttribute('aria-describedby'));
    if (error) error.textContent = '';
    input.removeAttribute('aria-invalid');
}

function submitJoinRoomModal() {
    const inp = document.getElementById('join-room-code-input');
    if (!inp) return;
    const destination = getRoomDestination(inp.value);
    if (!destination) {
        showRoomInputError(inp);
        return;
    }
    closeJoinRoomModal();
    window.location.href = destination;
}

const btnJoinRoomHeader = document.getElementById('btn-join-room-header');
const btnCloseJoinRoom = document.getElementById('btn-close-join-room');
const btnCancelJoinRoom = document.getElementById('btn-cancel-join-room');
const btnConfirmJoinRoom = document.getElementById('btn-confirm-join-room');
const joinRoomCodeInput = document.getElementById('join-room-code-input');
const joinRoomDialog = document.getElementById('join-room-modal');
if (joinRoomDialog) {
    joinRoomDialog.addEventListener('click', (event) => {
        if (event.target === joinRoomDialog) closeJoinRoomModal();
    });
}
for (const input of [joinRoomCodeInput, document.getElementById('guest-room-input'), document.getElementById('hero-room-code-input')]) {
    if (input) input.addEventListener('input', () => clearRoomInputError(input));
}

if (btnJoinRoomHeader) {
    btnJoinRoomHeader.addEventListener('click', () => {
        if (document.body.classList.contains('guest-disconnected')) {
            focusGuestJoinInput();
        } else {
            openJoinRoomModal();
        }
    });
}
if (btnCloseJoinRoom) btnCloseJoinRoom.addEventListener('click', closeJoinRoomModal);
if (btnCancelJoinRoom) btnCancelJoinRoom.addEventListener('click', closeJoinRoomModal);
if (btnConfirmJoinRoom) btnConfirmJoinRoom.addEventListener('click', submitJoinRoomModal);
if (joinRoomCodeInput) {
    joinRoomCodeInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submitJoinRoomModal();
    });
}

const guestJoinForm = document.getElementById('guest-join-form');
const guestRoomInput = document.getElementById('guest-room-input');
const btnGuestScan = document.getElementById('btn-guest-scan');

if (guestJoinForm) {
    guestJoinForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const destination = getRoomDestination(guestRoomInput ? guestRoomInput.value : '');
        if (!destination) {
            showRoomInputError(guestRoomInput);
            return;
        }
        window.location.href = destination;
    });
}

if (btnGuestScan) {
    btnGuestScan.addEventListener('click', () => {
        if (typeof openRoomQrScanner === 'function') openRoomQrScanner(btnGuestScan);
        else showToast('QR scanner is not available. Enter the room code instead.');
    });
}

// Host phone header: secondary header actions live in a labelled More menu.
// Each marked header button is the single source for its menu label, group,
// order and action; no separate menu action list exists.
const hostMoreWrap = document.getElementById('host-more-wrap');
const btnHostMore = document.getElementById('btn-host-more');
const hostMoreMenu = document.getElementById('host-more-menu');
const hostMoreUnread = document.getElementById('host-more-unread');
const hostChatBadge = document.getElementById('chat-badge');
const hostE2eeBadge = document.getElementById('e2ee-badge');

function hasUnreadMeshChat() {
    return !!(hostChatBadge && !hostChatBadge.classList.contains('hidden'));
}

function setHostMoreUnreadState(item, unread) {
    if (!item) return;
    let dot = item.querySelector('.host-more-item-dot');
    if (unread && !dot) {
        dot = document.createElement('span');
        dot.className = 'host-more-item-dot';
        dot.setAttribute('aria-hidden', 'true');
        item.appendChild(dot);
    } else if (!unread && dot) {
        dot.remove();
    }
    const label = item.dataset.moreLabel || 'Mesh chat';
    item.setAttribute('aria-label', unread ? `${label}, unread messages` : label);
}

function syncHostMoreUnread() {
    const unread = hasUnreadMeshChat();
    if (hostMoreUnread) hostMoreUnread.classList.toggle('hidden', !unread);
    const scopeLabel = (typeof isHost !== 'undefined' && isHost) ? 'More host actions' : 'More room actions';
    if (btnHostMore) btnHostMore.setAttribute('aria-label', unread ? `${scopeLabel}, unread mesh chat messages` : scopeLabel);

    if (!hostMoreMenu) return;
    hostMoreMenu.querySelectorAll('[data-more-unread-source]').forEach(item => {
        setHostMoreUnreadState(item, unread);
    });
}

function getHostE2eeBadgeLabel() {
    const span = hostE2eeBadge ? hostE2eeBadge.querySelector('span') : null;
    const txt = span ? span.textContent.trim() : '';
    return txt || 'E2EE LOCKED';
}

function syncHostMoreE2ee() {
    const state = document.getElementById('host-more-e2ee');
    if (!state || !hostE2eeBadge) return;
    state.classList.toggle('hidden', hostE2eeBadge.classList.contains('hidden'));
    const labelSpan = state.querySelector('span');
    if (labelSpan) labelSpan.textContent = getHostE2eeBadgeLabel();
}

function getHostMoreSources() {
    return Array.from(document.querySelectorAll('.host-secondary[data-more-label]'))
        .filter(source => !source.disabled && !source.classList.contains('hidden') && source.style.display !== 'none')
        .sort((a, b) => (Number(a.dataset.moreOrder) || 0) - (Number(b.dataset.moreOrder) || 0));
}

function buildHostMoreMenu() {
    if (!hostMoreMenu) return;
    hostMoreMenu.textContent = '';

    const head = document.createElement('div');
    head.className = 'host-more-head';
    const headTitle = document.createElement('span');
    headTitle.className = 'host-more-title';
    headTitle.textContent = (typeof isHost !== 'undefined' && isHost) ? 'HOST ACTIONS' : 'ROOM ACTIONS';
    const headMeta = document.createElement('span');
    headMeta.className = 'host-more-meta';
    const headState = document.createElement('span');
    headState.className = 'host-more-state';
    const stateDot = document.createElement('span');
    stateDot.id = 'host-more-state-dot';
    stateDot.className = `host-more-dot ${statusDot && statusDot.classList.contains('online') ? 'online' : 'offline'}`;
    const stateText = document.createElement('span');
    stateText.id = 'host-more-status-text';
    stateText.textContent = statusText ? statusText.textContent : ((typeof isHost !== 'undefined' && isHost) ? 'HOST' : 'GUEST');
    headState.append(stateDot, stateText);
    const e2eeState = document.createElement('span');
    e2eeState.id = 'host-more-e2ee';
    e2eeState.className = 'host-more-e2ee';
    const e2eeSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    e2eeSvg.setAttribute('viewBox', '0 0 24 24');
    e2eeSvg.setAttribute('fill', 'none');
    e2eeSvg.setAttribute('stroke', 'currentColor');
    e2eeSvg.setAttribute('stroke-width', '2');
    e2eeSvg.setAttribute('aria-hidden', 'true');
    e2eeSvg.innerHTML = '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path>';
    const e2eeSpan = document.createElement('span');
    e2eeSpan.textContent = getHostE2eeBadgeLabel();
    e2eeState.append(e2eeSvg, e2eeSpan);
    if (!hostE2eeBadge || hostE2eeBadge.classList.contains('hidden')) e2eeState.classList.add('hidden');
    headMeta.append(headState, e2eeState);
    head.append(headTitle, headMeta);
    hostMoreMenu.appendChild(head);

    const sources = getHostMoreSources();
    let lastGroup = '';
    sources.forEach(source => {
        const group = source.dataset.moreGroup || 'ACTIONS';
        const actionLabel = source.dataset.moreLabel || source.title || 'Host action';

        if (group !== lastGroup) {
            const groupLabel = document.createElement('div');
            groupLabel.className = 'host-more-group';
            groupLabel.textContent = group;
            hostMoreMenu.appendChild(groupLabel);
            lastGroup = group;
        }

        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'host-more-item';
        item.setAttribute('role', 'menuitem');
        item.dataset.moreLabel = actionLabel;

        const sourceIcons = Array.from(source.querySelectorAll('svg'));
        const sourceIcon = sourceIcons.find(icon => !icon.classList.contains('hidden') && getComputedStyle(icon).display !== 'none') || sourceIcons[0];
        if (sourceIcon) {
            const iconWrap = document.createElement('span');
            iconWrap.className = 'host-more-icon';
            const iconClone = sourceIcon.cloneNode(true);
            iconClone.setAttribute('aria-hidden', 'true');
            iconWrap.appendChild(iconClone);
            item.appendChild(iconWrap);
        }

        const label = document.createElement('span');
        label.className = 'host-more-label';
        label.textContent = actionLabel;
        item.appendChild(label);

        if (source.dataset.moreUnreadSource) {
            item.dataset.moreUnreadSource = source.dataset.moreUnreadSource;
            const unreadBadge = document.getElementById(source.dataset.moreUnreadSource);
            setHostMoreUnreadState(item, !!(unreadBadge && !unreadBadge.classList.contains('hidden')));
        }

        if (source.dataset.moreLockedIcon) {
            const lockedIcon = source.querySelector(source.dataset.moreLockedIcon);
            if (lockedIcon && !lockedIcon.classList.contains('hidden')) {
                const lockState = document.createElement('span');
                lockState.className = 'host-more-item-state';
                lockState.textContent = 'LOCKED';
                item.appendChild(lockState);
                item.setAttribute('aria-label', `${actionLabel}, currently locked`);
            }
        }

        item.addEventListener('click', () => {
            closeHostMore(true);
            source.click();
        });
        hostMoreMenu.appendChild(item);
    });

    if (!hostMoreMenu.querySelector('.host-more-item')) {
        const empty = document.createElement('div');
        empty.className = 'host-more-empty';
        empty.textContent = 'Host actions are unavailable.';
        hostMoreMenu.appendChild(empty);
    }
}

function openHostMore() {
    if (!hostMoreMenu || !btnHostMore) return;
    buildHostMoreMenu();
    hostMoreMenu.classList.remove('hidden');
    btnHostMore.classList.add('active');
    btnHostMore.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => {
        const firstItem = hostMoreMenu.querySelector('.host-more-item');
        if (firstItem) firstItem.focus({ preventScroll: true });
    });
}

function closeHostMore(returnFocus = false) {
    if (!hostMoreMenu || !btnHostMore) return;
    const wasOpen = !hostMoreMenu.classList.contains('hidden');
    hostMoreMenu.classList.add('hidden');
    btnHostMore.classList.remove('active');
    btnHostMore.setAttribute('aria-expanded', 'false');
    if (returnFocus && wasOpen) btnHostMore.focus({ preventScroll: true });
}

if (hostMoreWrap && btnHostMore && hostMoreMenu) {
    // Allow menu container to absorb pointer focus so tapping non-button headers/padding doesn't dismiss it
    if (!hostMoreMenu.hasAttribute('tabindex')) hostMoreMenu.setAttribute('tabindex', '-1');

    btnHostMore.addEventListener('click', (event) => {
        event.stopPropagation();
        if (hostMoreMenu.classList.contains('hidden')) {
            openHostMore();
        } else {
            closeHostMore(true);
        }
    });

    hostMoreMenu.addEventListener('click', (event) => event.stopPropagation());

    hostMoreMenu.addEventListener('keydown', (event) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const items = Array.from(hostMoreMenu.querySelectorAll('.host-more-item'));
        if (!items.length) return;
        event.preventDefault();
        const current = items.indexOf(document.activeElement);
        const last = items.length - 1;
        let next = 0;
        if (event.key === 'ArrowDown') next = current < 0 || current === last ? 0 : current + 1;
        else if (event.key === 'ArrowUp') next = current <= 0 ? last : current - 1;
        else if (event.key === 'End') next = last;
        items[next].focus({ preventScroll: true });
    });

    hostMoreWrap.addEventListener('focusout', () => {
        window.setTimeout(() => {
            if (!hostMoreMenu.classList.contains('hidden') && !hostMoreWrap.contains(document.activeElement)) {
                closeHostMore();
            }
        }, 0);
    });

    document.addEventListener('click', (event) => {
        if (!hostMoreWrap.contains(event.target)) closeHostMore();
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !hostMoreMenu.classList.contains('hidden')) {
            event.preventDefault();
            event.stopPropagation();
            closeHostMore(true);
        }
    });

    window.addEventListener('resize', () => {
        if (window.innerWidth > 768) closeHostMore();
    });
}

if (hostChatBadge) {
    new MutationObserver(syncHostMoreUnread).observe(hostChatBadge, {
        attributes: true,
        attributeFilter: ['class']
    });
}
syncHostMoreUnread();

if (hostE2eeBadge) {
    new MutationObserver(syncHostMoreE2ee).observe(hostE2eeBadge, {
        attributes: true,
        attributeFilter: ['class'],
        childList: true,
        characterData: true,
        subtree: true
    });
}
syncHostMoreE2ee();

const btnApplyVanityRoom = document.getElementById('btn-apply-vanity-room');
const vanityRoomInput = document.getElementById('vanity-room-input');
if (btnApplyVanityRoom && vanityRoomInput) {
    const applyVanity = () => {
        if (!isHost || isServerBurned) return;
        const cleaned = sanitizeVanitySlug(vanityRoomInput.value);
        if (vanityRoomInput.value.trim() && cleaned.length < 3) {
            showToast('Custom room code must be at least 3 letters/numbers.');
            return;
        }
        customVanitySlug = cleaned;
        try {
            if (cleaned) {
                localStorage.setItem('localcast_vanity_slug', cleaned);
            } else {
                localStorage.removeItem('localcast_vanity_slug');
            }
        } catch (e) {}

        if (Array.isArray(connections) && connections.length > 0) {
            showToast('Updating Host Room ID — existing guests may need the new link.');
        }
        logRoomActivity(cleaned ? `Switching to vanity code "${cleaned.toUpperCase()}"` : 'Resetting to random Host ID', 'info');
        if (peer && !peer.destroyed) {
            try { peer.destroy(); } catch (e) {}
            peer = null;
        }
        setTimeout(() => {
            if (!isServerBurned && isHost) setupHostPeer();
        }, 300);
    };
    btnApplyVanityRoom.addEventListener('click', applyVanity);
    vanityRoomInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') applyVanity();
    });
}

function uint8ToBase64(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < arr.length; i += chunk) {
        binary += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
    }
    return btoa(binary);
}

function base64ToUint8(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
}

function vfsHasProtectedSecrets(node) {
    if (!node) return false;
    if (node.password || node.baitPassword || node.isVault || node.isNuclear || node.isHoneyPot || node.isEncrypted || node.isHidden) return true;
    return Array.isArray(node.children) && node.children.some(child => vfsHasProtectedSecrets(child));
}

function sanitizeNodeId(rawId, fallbackPrefix = 'node_') {
    if (typeof rawId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(rawId)) {
        return rawId;
    }
    return fallbackPrefix + Math.random().toString(36).slice(2, 10);
}

async function serializeVfsNodeForSnapshot(node, stats = { nativeSkipped: 0 }) {
    const out = {
        id: sanitizeNodeId(node.id),
        name: node.name,
        type: node.type,
        size: node.size || 0,
        mime: node.mime || 'application/octet-stream',
        thumbnail: sanitizeThumbnailUrl(node.thumbnail),
        createdAt: Number(node.createdAt) || 0,
        isLocked: !!node.isLocked,
        password: node.password || null,
        isVault: !!node.isVault,
        isNuclear: !!node.isNuclear,
        nuclearVotesRequired: node.nuclearVotesRequired || null,
        isEncrypted: !!node.isEncrypted,
        salt: node.salt ? Array.from(node.salt) : null,
        iv: node.iv ? Array.from(node.iv) : null,
        isBurn: !!node.isBurn,
        burnMaxDownloads: node.burnMaxDownloads || null,
        burnDownloadsCount: node.burnDownloadsCount || 0,
        burnExpiresAt: node.burnExpiresAt || null,
        isHidden: !!node.isHidden,
        isHoneyPot: !!node.isHoneyPot,
        baitPassword: node.baitPassword || null,
        children: []
    };
    if (node.type === 'file' && node.fileObj && typeof node.fileObj.arrayBuffer === 'function') {
        const buf = await node.fileObj.arrayBuffer();
        out.sha256 = await computeSha256Hex(buf);
        out.fileDataB64 = uint8ToBase64(new Uint8Array(buf));
    } else if (Array.isArray(node.children)) {
        for (const ch of node.children) {
            if (ch.isNative) {
                stats.nativeSkipped++;
            } else {
                out.children.push(await serializeVfsNodeForSnapshot(ch, stats));
            }
        }
    }
    return out;
}

function restoreVfsNodeFromSnapshot(raw, parentNode = null, now = Date.now(), forceFolder = false) {
    const isFolder = forceFolder || (raw && raw.type === 'folder');
    const expAt = raw && raw.burnExpiresAt ? Number(raw.burnExpiresAt) : null;
    const maxDl = raw && raw.burnMaxDownloads ? Number(raw.burnMaxDownloads) : null;
    const usedDl = raw && raw.burnDownloadsCount ? Number(raw.burnDownloadsCount) : 0;

    if (!forceFolder && ((expAt && expAt <= now) || (maxDl && usedDl >= maxDl))) {
        return null; // Already expired or exhausted burn policy
    }

    const node = {
        id: sanitizeNodeId(raw && raw.id, isFolder ? 'folder_' : 'file_'),
        name: sanitizeFilename((raw && raw.name) || 'untitled'),
        type: isFolder ? 'folder' : 'file',
        size: (raw && raw.size) || 0,
        mime: (raw && raw.mime) || 'application/octet-stream',
        thumbnail: sanitizeThumbnailUrl(raw && raw.thumbnail),
        createdAt: Number(raw && raw.createdAt) || now,
        isLocked: !!(raw && raw.isLocked),
        password: (raw && raw.password) || null,
        isVault: !!(raw && raw.isVault),
        isNuclear: !!(raw && raw.isNuclear),
        nuclearVotesRequired: (raw && raw.nuclearVotesRequired) || null,
        isEncrypted: !!(raw && raw.isEncrypted),
        salt: (raw && raw.salt) ? new Uint8Array(raw.salt) : null,
        iv: (raw && raw.iv) ? new Uint8Array(raw.iv) : null,
        isBurn: !!(raw && raw.isBurn),
        burnMaxDownloads: maxDl,
        burnDownloadsCount: usedDl,
        burnExpiresAt: expAt,
        isHidden: !!(raw && raw.isHidden),
        isHoneyPot: !!(raw && raw.isHoneyPot),
        baitPassword: (raw && raw.baitPassword) || null,
        parent: parentNode,
        children: []
    };
    if (node.type === 'file') {
        const hasB64 = raw && raw.fileDataB64 !== undefined && raw.fileDataB64 !== null;
        if (!hasB64) throw new Error('Missing file data for ' + node.name);
        const bytes = base64ToUint8(raw.fileDataB64);
        node.sha256 = raw.sha256 || null;
        node.fileObj = new File([bytes], node.name, { type: node.mime || 'application/octet-stream' });
        node.size = node.fileObj.size;
    } else if (Array.isArray(raw && raw.children)) {
        node.children = raw.children.map(ch => restoreVfsNodeFromSnapshot(ch, node, now, false)).filter(Boolean);
    }
    return node;
}

async function exportWorkspaceSnapshot() {
    if (!isHost || !vfs || !vfs.root) return;
    const pass = await cyberPrompt(
        'Enter an encryption password for this .lcroom workspace snapshot. It is required if the workspace contains any protected vault, encrypted file, or honey-pot:',
        '',
        'EXPORT .LCROOM SNAPSHOT'
    );
    if (pass === null) return;
    if (!pass && vfsHasProtectedSecrets(vfs.root)) {
        await cyberAlert(
            'This workspace contains protected secrets. Set an encryption password so vault passwords are never written into a plaintext backup.',
            'ENCRYPTION REQUIRED',
            true
        );
        return;
    }

    try {
        showToast('Packaging workspace snapshot...');
        const stats = { nativeSkipped: 0 };
        const rootSerialized = await serializeVfsNodeForSnapshot(vfs.root, stats);
        const snapshot = {
            version: 1,
            exportedAt: Date.now(),
            vanitySlug: customVanitySlug || null,
            vfsRoot: rootSerialized,
            quickPad: typeof nativePadState !== 'undefined' ? {
                files: nativePadState.files || [],
                activeFileId: nativePadState.activeFileId || 'f_main',
                isLocked: !!nativePadState.isLocked
            } : null,
            cyberBoard: typeof cyberboardState !== 'undefined' ? {
                cards: cyberboardState.cards || [],
                rev: cyberboardState.rev || 1
            } : null
        };

        let envelope;
        if (pass && pass.length > 0) {
            const salt = crypto.getRandomValues(new Uint8Array(16));
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const key = await deriveKey(pass, salt);
            const encoded = new TextEncoder().encode(JSON.stringify(snapshot));
            const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
            envelope = {
                magic: 'LOCALCAST_ROOM_V1',
                encrypted: true,
                salt: Array.from(salt),
                iv: Array.from(iv),
                payloadB64: uint8ToBase64(new Uint8Array(encrypted))
            };
        } else {
            envelope = {
                magic: 'LOCALCAST_ROOM_V1',
                encrypted: false,
                payload: snapshot
            };
        }

        const blob = new Blob([JSON.stringify(envelope)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const dateTag = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `localcast-workspace-${dateTag}.lcroom`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            if (a.parentNode) document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 10000);

        const nativeNote = stats.nativeSkipped > 0 ? ` (${stats.nativeSkipped} Native Vault item(s) excluded)` : '';
        showToast((pass ? '🔐 Encrypted .lcroom snapshot exported!' : '📦 .lcroom workspace snapshot exported!') + nativeNote);
        logRoomActivity(`Exported ${pass ? 'encrypted ' : ''}.lcroom snapshot${nativeNote}`, 'success');
    } catch (err) {
        console.error('Export .lcroom error:', err);
        await cyberAlert('Failed to export snapshot: ' + err.message, 'EXPORT ERROR', true);
    }
}

async function importWorkspaceSnapshot(file) {
    if (!isHost || !file) return;
    try {
        const text = await file.text();
        const envelope = JSON.parse(text);
        if (!envelope || envelope.magic !== 'LOCALCAST_ROOM_V1') {
            await cyberAlert('Invalid .lcroom workspace file.', 'IMPORT ERROR', true);
            return;
        }

        let snapshot;
        if (envelope.encrypted) {
            const pass = await cyberPrompt('Enter password to decrypt this .lcroom workspace snapshot:', '', 'UNLOCK .LCROOM SNAPSHOT');
            if (!pass) return;
            try {
                const salt = new Uint8Array(envelope.salt);
                const iv = new Uint8Array(envelope.iv);
                const cipherBytes = base64ToUint8(envelope.payloadB64);
                const key = await deriveKey(pass, salt);
                const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
                snapshot = JSON.parse(new TextDecoder().decode(plainBuf));
            } catch (decErr) {
                await cyberAlert('Decryption failed: wrong password or corrupted snapshot.', 'DECRYPTION ERROR', true);
                return;
            }
        } else {
            snapshot = envelope.payload;
        }

        if (!snapshot || !snapshot.vfsRoot) {
            await cyberAlert('Snapshot contains no valid VFS data.', 'IMPORT ERROR', true);
            return;
        }

        const restoredRoot = restoreVfsNodeFromSnapshot(snapshot.vfsRoot, null, Date.now(), true);
        // Check file contents before replacing any part of the current workspace.
        async function checkFiles(node) {
            if (node.type === 'file') {
                const digest = await computeSha256Hex(node.fileObj);
                if (node.sha256 && node.sha256 !== digest) throw new Error('Checksum mismatch for ' + node.name);
                node.sha256 = digest;
            } else {
                for (const child of node.children) await checkFiles(child);
            }
        }
        await checkFiles(restoredRoot);
        restoredRoot.id = 'root';
        restoredRoot.name = restoredRoot.name || 'Home';
        vfs.root = restoredRoot;
        vfs.currentDir = vfs.root;
        selectedNodes.clear();
        updateBatchBar();

        // Reset stale vault unlocks & swarm caches across Host & Peers so restored Vaults lock properly
        if (typeof unlockedVaults !== 'undefined') unlockedVaults = {};
        if (typeof activeNuclearVotes !== 'undefined') activeNuclearVotes = {};
        if (typeof nuclearUnlocked !== 'undefined' && nuclearUnlocked) nuclearUnlocked.clear();
        if (typeof nuclearVoteTimers !== 'undefined') {
            Object.keys(nuclearVoteTimers).forEach(k => { clearTimeout(nuclearVoteTimers[k]); delete nuclearVoteTimers[k]; });
        }
        if (typeof nativeDecryptedCache !== 'undefined' && nativeDecryptedCache) nativeDecryptedCache.clear();
        if (typeof seededSwarmFiles !== 'undefined' && seededSwarmFiles) seededSwarmFiles.clear();
        if (typeof swarmBitfields !== 'undefined' && swarmBitfields) swarmBitfields.clear();
        if (typeof localFileBitfields !== 'undefined' && localFileBitfields) localFileBitfields.clear();
        if (Array.isArray(connections)) {
            connections.forEach(c => {
                if (c.unlockedFolders && typeof c.unlockedFolders.clear === 'function') c.unlockedFolders.clear();
            });
        }

        if (snapshot.quickPad && Array.isArray(snapshot.quickPad.files) && typeof nativePadState !== 'undefined') {
            const sanitizedFiles = snapshot.quickPad.files.slice(0, 50).map((f, idx) => ({
                id: sanitizeNodeId(f && f.id, `f_${idx}_`),
                name: sanitizeFilename((f && f.name) || `note_${idx + 1}.txt`),
                content: typeof (f && f.content) === 'string' ? f.content : '',
                rev: Number(f && f.rev) || 0
            }));
            nativePadState.files = sanitizedFiles.length > 0 ? sanitizedFiles : [{ id: 'f_main', name: 'main.txt', content: '', rev: 0 }];
            const activeValid = nativePadState.files.some(f => f.id === snapshot.quickPad.activeFileId);
            nativePadState.activeFileId = activeValid ? snapshot.quickPad.activeFileId : nativePadState.files[0].id;
            nativePadState.isLocked = !!snapshot.quickPad.isLocked;
            try { localStorage.setItem('localcast_native_pad', JSON.stringify(nativePadState)); } catch (e) {}

            // Update local QuickPad UI & push full sync to authorized guests
            if (typeof getActivePadFile === 'function' && padEditor) {
                padEditor.value = getActivePadFile().content || '';
            }
            if (typeof renderPadTabs === 'function') renderPadTabs();
            if (typeof updatePadLineNumbers === 'function') updatePadLineNumbers();
            if (typeof updatePadStats === 'function') updatePadStats();
            if (typeof updatePadLockUI === 'function') updatePadLockUI();
            if (typeof padPreviewMode !== 'undefined' && padPreviewMode && typeof renderPadPreview === 'function') renderPadPreview();
            if (typeof sendPadFullSync === 'function' && Array.isArray(connections)) {
                connections.forEach(c => {
                    if (c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                        sendPadFullSync(c);
                    }
                });
            }
        }

        if (snapshot.cyberBoard && Array.isArray(snapshot.cyberBoard.cards) && typeof cyberboardState !== 'undefined') {
            cyberboardState.cards = snapshot.cyberBoard.cards.map((c, i) => normalizeCyberboardCard(c, i)).filter(Boolean);
            cyberboardState.rev = (Number(snapshot.cyberBoard.rev) || 1) + 1;
            if (typeof saveCyberboardState === 'function') saveCyberboardState();
            if (typeof renderCyberboard === 'function') renderCyberboard();
            if (typeof broadcastCyberboardUpdate === 'function') broadcastCyberboardUpdate();
        }

        const snapshotSaved = await saveVFSToDB(true);
        renderHostExplorer();
        broadcastTree();

        if (snapshot.vanitySlug && typeof sanitizeVanitySlug === 'function') {
            const nextVanity = sanitizeVanitySlug(snapshot.vanitySlug);
            if (nextVanity.length >= 3 && nextVanity.toLowerCase() !== (customVanitySlug || '').toLowerCase()) {
                customVanitySlug = nextVanity;
                try { localStorage.setItem('localcast_vanity_slug', nextVanity); } catch (e) {}
                const vInput = document.getElementById('vanity-room-input');
                if (vInput) vInput.value = nextVanity.toUpperCase();
                if (peer && !peer.destroyed) {
                    try { peer.destroy(); } catch (e) {}
                    peer = null;
                }
                setTimeout(() => {
                    if (!isServerBurned && isHost) setupHostPeer();
                }, 300);
            }
        }

        if (!snapshotSaved) {
            showToast('Snapshot opened in memory only. Free browser storage before reloading.');
            return;
        }
        showToast('.lcroom workspace snapshot restored!');
        logRoomActivity(`Restored .lcroom workspace (${(restoredRoot.children || []).length} root items)`, 'success');
    } catch (err) {
        console.error('Import .lcroom error:', err);
        await cyberAlert('Failed to load .lcroom snapshot: ' + err.message, 'IMPORT ERROR', true);
    }
}

const btnExportWorkspace = document.getElementById('btn-export-workspace');
const btnImportWorkspace = document.getElementById('btn-import-workspace');
const lcroomImportInput = document.getElementById('lcroom-import-input');

if (btnExportWorkspace) btnExportWorkspace.addEventListener('click', exportWorkspaceSnapshot);
if (btnImportWorkspace && lcroomImportInput) {
    btnImportWorkspace.addEventListener('click', () => lcroomImportInput.click());
    lcroomImportInput.addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) await importWorkspaceSnapshot(f);
        lcroomImportInput.value = '';
    });
}

// =========================================================================
// KEYBOARD, TOUCH & DIALOG ACCESSIBILITY
// -------------------------------------------------------------------------
// Explorer items are roving-tabindex controls: each grid is a single Tab stop,
// arrow keys move between items, Enter opens, Space selects, and Shift+F10 /
// ContextMenu opens the per-item action menu that the ⋯ button exposes on
// touch. Dialogs get a shared focus trap, initial focus, focus restore and a
// labelled dialog role, so Tab can never leave an open modal.
// =========================================================================


// --- Context / action menu ------------------------------------------------
let contextMenuReturnFocus = null;
let contextMenuTrigger = null;

function getVisibleContextMenuItems() {
    if (!contextMenu) return [];
    return Array.from(contextMenu.querySelectorAll('.context-item')).filter(el =>
        !el.classList.contains('hidden') && el.style.display !== 'none' && el.getClientRects().length > 0
    );
}

function closeContextMenu(restoreFocus = false) {
    if (!contextMenu) return;
    contextMenu.classList.add('hidden');
    if (contextMenuTrigger) {
        contextMenuTrigger.setAttribute('aria-expanded', 'false');
        contextMenuTrigger = null;
    }
    const returnTarget = contextMenuReturnFocus;
    contextMenuReturnFocus = null;
    if (restoreFocus && returnTarget && returnTarget.isConnected && typeof returnTarget.focus === 'function') {
        returnTarget.focus({ preventScroll: true });
    }
}

function openItemMenu(node, isHostSide, { anchorEl = null, x = null, y = null, returnFocusEl = null } = {}) {
    if (!contextMenu || !node) return;
    contextTargetId = node.id;

    const menuGrid = isHostSide ? hostExplorerGrid : clientExplorerGrid;
    const menuItem = menuGrid ? getExplorerItems(menuGrid).find(el => el.dataset.id === node.id) : null;
    if (menuGrid && menuItem) setRovingTabStop(menuGrid, menuItem);

    const selectedSet = isHostSide ? selectedNodes : clientSelectedNodes;
    const selectedSelector = isHostSide ? '#host-file-grid .file-item.selected' : '#client-file-grid .file-item.selected';
    if (!selectedSet.has(node.id)) {
        selectedSet.clear();
        document.querySelectorAll(selectedSelector).forEach(el => el.classList.remove('selected'));
        updateBatchBar();
    }
    const isTargetSelected = selectedSet.has(node.id) && selectedSet.size > 1;
    const deleteLabel = document.getElementById('ctx-delete-label');
    if (deleteLabel) {
        deleteLabel.textContent = isTargetSelected ? `Delete (${selectedSet.size} items)` : 'Delete';
    }

    configureContextMenuForTarget(node, isHostSide);
    contextMenu.classList.remove('hidden');

    const pad = 8;
    const rect = contextMenu.getBoundingClientRect();
    let left = x === null ? pad : x;
    let top = y === null ? pad : y;
    if (anchorEl && anchorEl.getBoundingClientRect) {
        const anchorRect = anchorEl.getBoundingClientRect();
        left = anchorRect.left;
        top = anchorRect.bottom + 6;
        if (top + rect.height + pad > window.innerHeight) top = anchorRect.top - rect.height - 6;
    }
    left = Math.max(pad, Math.min(left, window.innerWidth - rect.width - pad));
    top = Math.max(pad, Math.min(top, window.innerHeight - rect.height - pad));
    contextMenu.style.left = `${left}px`;
    contextMenu.style.top = `${top}px`;

    if (contextMenuTrigger && contextMenuTrigger !== anchorEl) {
        contextMenuTrigger.setAttribute('aria-expanded', 'false');
    }
    contextMenuReturnFocus = returnFocusEl || anchorEl || document.activeElement;
    contextMenuTrigger = anchorEl && anchorEl.classList.contains('item-actions') ? anchorEl : null;
    if (contextMenuTrigger) contextMenuTrigger.setAttribute('aria-expanded', 'true');

    const firstItem = getVisibleContextMenuItems()[0];
    if (firstItem) firstItem.focus({ preventScroll: true });
}

function initContextMenuA11y() {
    if (!contextMenu) return;
    contextMenu.setAttribute('role', 'menu');
    contextMenu.setAttribute('aria-label', 'Item actions');
    contextMenu.querySelectorAll('.context-item').forEach(el => {
        el.setAttribute('role', 'menuitem');
        el.tabIndex = -1;
    });

    // Restore focus before an item handler opens a dialog or re-renders, so the
    // new dialog captures the card/button as its return target instead of <body>.
    contextMenu.addEventListener('click', (e) => {
        if (e.target.closest('.context-item')) closeContextMenu(true);
    }, true);

    contextMenu.addEventListener('keydown', (e) => {
        const items = getVisibleContextMenuItems();
        const idx = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!items.length) return;
            const dir = e.key === 'ArrowDown' ? 1 : -1;
            const next = idx === -1 ? (dir === 1 ? 0 : items.length - 1) : (idx + dir + items.length) % items.length;
            items[next].focus();
        } else if (e.key === 'Home' || e.key === 'End') {
            e.preventDefault();
            if (!items.length) return;
            items[e.key === 'Home' ? 0 : items.length - 1].focus();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeContextMenu(true);
        } else if (e.key === 'Tab') {
            e.preventDefault();
            closeContextMenu(true);
        } else if ((e.key === 'Enter' || e.key === ' ') && idx >= 0) {
            e.preventDefault();
            items[idx].click();
        }
    });
}

// --- Modal dialogs: focus trap, initial focus, restore --------------------
const modalFocusStack = [];
let lastFocusedOutsideModal = null;
const MODAL_FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

function isModalOpen(el) {
    if (!el || !el.isConnected || el.classList.contains('hidden')) return false;
    if (window.getComputedStyle && window.getComputedStyle(el).display === 'none') return false;
    return el.getClientRects().length > 0;
}

function syncModalStackA11y() {
    const top = modalFocusStack[modalFocusStack.length - 1] || null;
    modalFocusStack.forEach(entry => {
        const isTop = entry === top;
        entry.el.setAttribute('aria-modal', isTop ? 'true' : 'false');
        if (isTop) entry.el.removeAttribute('aria-hidden');
        else entry.el.setAttribute('aria-hidden', 'true');
    });
}

function getTopModalEntry() {
    for (let i = modalFocusStack.length - 1; i >= 0; i--) {
        if (isModalOpen(modalFocusStack[i].el)) return modalFocusStack[i];
        popModal(modalFocusStack[i].el); // removes the stale entry and restores focus
    }
    return null;
}

function getFocusableWithin(container) {
    return Array.from(container.querySelectorAll(MODAL_FOCUSABLE_SELECTOR)).filter(el => {
        if (el.disabled) return false;
        if (el.tabIndex < 0) return false;
        if (el.closest('.hidden')) return false;
        if (el.closest('[aria-hidden="true"]')) return false;
        return el.getClientRects().length > 0;
    });
}

function prepareModalA11y(el) {
    if (!el.classList || !el.classList.contains('modal') || el.dataset.a11yReady === '1') return;
    el.dataset.a11yReady = '1';
    if (!el.hasAttribute('role')) el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) {
        const heading = Array.from(el.querySelectorAll('h1, h2, h3, h4')).find(h => h.textContent.trim());
        if (heading) {
            if (!heading.id) heading.id = `modal-heading-${Math.random().toString(36).slice(2, 8)}`;
            el.setAttribute('aria-labelledby', heading.id);
        } else {
            el.setAttribute('aria-label', 'Dialog');
        }
    }
}

function findModalCloser(modal) {
    const candidates = Array.from(modal.querySelectorAll('[data-modal-close], .btn-close-modal, button'));
    return candidates.find(el => {
        if (el.disabled || el.getClientRects().length === 0) return false;
        if (el.hasAttribute('data-modal-close') || el.classList.contains('btn-close-modal')) return true;
        const id = (el.id || '').toLowerCase();
        return /^btn-(close|cancel)/.test(id) || /-(close|cancel)$/.test(id);
    }) || null;
}

function pushModal(el) {
    if (modalFocusStack.some(entry => entry.el === el)) return;
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');

    let previous = document.activeElement;
    const activeIsUsable = previous && previous !== document.body && previous.isConnected && !el.contains(previous);
    if (!activeIsUsable) previous = lastFocusedOutsideModal;

    modalFocusStack.push({ el, previous });
    // Clear any stale aria-hidden on el BEFORE querying focusables inside it
    syncModalStackA11y();

    const focusables = getFocusableWithin(el);
    const preferred = focusables.find(item => /^(INPUT|TEXTAREA|SELECT)$/.test(item.tagName))
        || focusables.find(item => item.classList.contains('custom-btn') && !item.classList.contains('btn-close-modal'))
        || focusables[0]
        || el;

    // Focus immediately: deferring to rAF delays move-in in background tabs and
    // gains nothing, since the dialog is already laid out at this point.
    if (!isModalOpen(el)) return;
    const top = getTopModalEntry();
    if (!top || top.el !== el) return;
    try { preferred.focus({ preventScroll: false }); } catch (err) { el.focus(); }
}

function popModal(el) {
    const idx = modalFocusStack.findIndex(entry => entry.el === el);
    if (idx === -1) return;
    const [entry] = modalFocusStack.splice(idx, 1);
    // Never leave a popped modal with stale aria-hidden="true" from when it was under another modal
    el.removeAttribute('aria-hidden');
    el.removeAttribute('aria-modal');
    syncModalStackA11y();
    const active = document.activeElement;
    const shouldRestore = !active || active === document.body || el.contains(active);
    if (!shouldRestore || !entry.previous || !entry.previous.isConnected) return;

    if (isModalOpen(el)) return;
    const target = entry.previous;
    if (target.isConnected && typeof target.focus === 'function' && target.getClientRects().length > 0) {
        try { target.focus({ preventScroll: true }); } catch (err) {}
    }
}

function initModalA11y() {
    const modals = Array.from(document.querySelectorAll('.modal'));
    modals.forEach(prepareModalA11y);

    document.addEventListener('focusin', (e) => {
        const top = getTopModalEntry();
        if (!top || !top.el.contains(e.target)) {
            if (e.target && e.target !== document.body) lastFocusedOutsideModal = e.target;
        }
    }, true);

    const observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
            const el = mutation.target;
            if (!el || !el.classList || !el.classList.contains('modal')) return;
            prepareModalA11y(el);
            const entry = modalFocusStack.find(item => item.el === el);
            const open = isModalOpen(el);
            if (open && !entry) pushModal(el);
            else if (!open && entry) popModal(el);
        });
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true });

    modals.forEach(el => { if (isModalOpen(el)) pushModal(el); });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (document.activeElement && document.activeElement.id === 'wb-floating-text-input') return;
            if (hostMoreMenu && !hostMoreMenu.classList.contains('hidden')) {
                e.preventDefault();
                e.stopPropagation();
                closeHostMore(true);
                return;
            }
            const top = getTopModalEntry();
            if (!top) return;
            if (top.el.id === 'cyber-dialog-modal') return; // own Escape handling
            if (contextMenu && !contextMenu.classList.contains('hidden')) return;
            const openPopover = top.el.querySelector('#wb-permissions-popover:not(.hidden), #sp-permissions-popover:not(.hidden), #cb-permissions-popover:not(.hidden)');
            if (openPopover) {
                openPopover.classList.add('hidden');
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            const closer = findModalCloser(top.el);
            if (closer) {
                e.preventDefault();
                e.stopPropagation();
                closer.click();
            }
            return;
        }
        if (e.key !== 'Tab') return;
        const top = getTopModalEntry();
        if (!top) return;

        const focusables = getFocusableWithin(top.el);
        if (!focusables.length) {
            e.preventDefault();
            top.el.focus();
            return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (!top.el.contains(active)) {
            e.preventDefault();
            first.focus();
        } else if (e.shiftKey && (active === first || active === top.el)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && active === last) {
            e.preventDefault();
            first.focus();
        }
    }, true);
}

initContextMenuA11y();
initModalA11y();


// =========================================================================
// LIVE CROSS-MODULE WINDOW BINDINGS
// Top-level `let`/`const` in classic scripts are lexically scoped and not
// properties of `window`. Expose live getters/setters so modular scripts in
// js/*.js always read and write the exact live application state.
// =========================================================================
(function exposeLiveLocalCastState() {
    const bindings = {
        CHUNK_SIZE:              { get: () => CHUNK_SIZE },
        vfs:                     { get: () => vfs, set: (v) => { vfs = v; } },
        unlockedVaults:          { get: () => unlockedVaults, set: (v) => { unlockedVaults = v; } },
        activeTransfers:         { get: () => activeTransfers },
        activeTransferMetaCache: { get: () => activeTransferMetaCache },
        isHost:                  { get: () => isHost, set: (v) => { isHost = v; } },
        peer:                    { get: () => peer, set: (v) => { peer = v; } },
        connections:             { get: () => connections, set: (v) => { connections = v; } },
        hostConnection:          { get: () => hostConnection, set: (v) => { hostConnection = v; } },
        swarmConnections:        { get: () => swarmConnections, set: (v) => { swarmConnections = v; } },
        seededSwarmFiles:        { get: () => seededSwarmFiles },
        swarmBitfields:          { get: () => swarmBitfields },
        localFileBitfields:      { get: () => localFileBitfields },
        setupHostPeer:           { get: () => setupHostPeer, set: (v) => { setupHostPeer = v; } },
        setupClientPeer:         { get: () => setupClientPeer, set: (v) => { setupClientPeer = v; } },
        guestAlias:              { get: () => (typeof guestAlias !== 'undefined' ? guestAlias : ''), set: (v) => { if (typeof guestAlias !== 'undefined') guestAlias = v; } },
        guestColor:              { get: () => (typeof guestColor !== 'undefined' ? guestColor : '#00D9FF'), set: (v) => { if (typeof guestColor !== 'undefined') guestColor = v; } },
        guestAvatar:             { get: () => (typeof guestAvatar !== 'undefined' ? guestAvatar : ''), set: (v) => { if (typeof guestAvatar !== 'undefined') guestAvatar = v; } }
    };
    Object.keys(bindings).forEach((key) => {
        try {
            Object.defineProperty(window, key, {
                get: bindings[key].get,
                set: bindings[key].set,
                configurable: true,
                enumerable: true
            });
        } catch (e) {}
    });
})();
