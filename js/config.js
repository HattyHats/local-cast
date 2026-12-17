// =========================================================================
// Local-Cast Module: Centralized Configuration (js/config.js)
// =========================================================================
(function (global) {
    'use strict';

    const LC_CONFIG = {
        VERSION: '4.0',
        MANIFEST_VERSION: '4.0.0',
        ASSET_VERSION: 220,
        CACHE_PREFIX: 'localcast-',
        CACHE_NAME: 'localcast-v222',

        // Transfer & chunking parameters
        CHUNK_SIZE: 60 * 1024,              // 60 KB application chunks
        MAX_CONCURRENT_CHUNKS: 12,
        CHUNK_TIMEOUT_MS: 3500,
        MAX_CHUNK_RETRIES: 5,
        RAM_CHUNK_SPILL_THRESHOLD: 32 * 1024 * 1024,   // > 32 MB releases RAM chunks once saved to IDB/stream
        LARGE_FILE_WARN_BYTES: 250 * 1024 * 1024,      // Warn above 250 MB or near quota
        DEFAULT_MAX_SEEDER_CACHE_MB: 150,

        // Signaling & ICE defaults
        SIGNALING: {
            debug: 1,
            host: '0.peerjs.com',
            port: 443,
            path: '/',
            secure: true
        },
        DEFAULT_STUN_SERVERS: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun2.l.google.com:19302' },
            { urls: 'stun:stun3.l.google.com:19302' },
            { urls: 'stun:stun4.l.google.com:19302' }
        ],
        CONNECTION_TIMEOUT_MS: 12000,
        MAX_RECONNECT_ATTEMPTS: 5,

        // Transfer state machine
        TRANSFER_STATES: {
            CONNECTING: 'connecting',
            RECEIVING: 'receiving',
            SENDING: 'sending',
            VERIFYING: 'verifying',
            AWAITING_PASSWORD: 'awaiting_password',
            DECRYPTING: 'decrypting',
            READY_TO_SAVE: 'ready_to_save',
            COMPLETE: 'complete',
            FAILED: 'failed',
            CANCELED: 'canceled'
        },

        // Pinned optional external libraries loaded on demand (never blocking startup)
        LAZY_LIBS: {
            qrcode: {
                name: 'QRCode.js',
                url: 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
                check: () => typeof global.QRCode !== 'undefined'
            },
            html5qrcode: {
                name: 'HTML5 QR Code Scanner',
                url: 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js',
                check: () => typeof global.Html5QrcodeScanner !== 'undefined'
            },
            chess: {
                name: 'Chess.js',
                url: 'https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js',
                check: () => typeof global.Chess !== 'undefined'
            },
            jszip: {
                name: 'JSZip',
                url: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
                check: () => typeof global.JSZip !== 'undefined'
            },
            jsnes: {
                name: 'JSNES Emulator',
                url: 'https://unpkg.com/jsnes@1.2.0/dist/jsnes.min.js',
                check: () => typeof global.jsnes !== 'undefined'
            },
            three: {
                name: 'Three.js',
                url: 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
                check: () => typeof global.THREE !== 'undefined'
            }
        }
    };

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.config = LC_CONFIG;
    global.LC_CONFIG = LC_CONFIG;
    global.TRANSFER_STATES = LC_CONFIG.TRANSFER_STATES;
})(window);
