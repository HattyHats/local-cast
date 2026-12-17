// =========================================================================
// Local-Cast Module: Cryptographic Integrity & Incremental SHA-256 (js/encryption.js)
// =========================================================================
(function (global) {
    'use strict';

    // Standard FIPS 180-4 Incremental SHA-256 so multi-GB transfers can be verified
    // chunk-by-chunk without loading the entire file into RAM at once.
    const K = new Uint32Array([
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ]);

    class IncrementalSha256 {
        constructor() {
            this.h0 = 0x6a09e667;
            this.h1 = 0xbb67ae85;
            this.h2 = 0x3c6ef372;
            this.h3 = 0xa54ff53a;
            this.h4 = 0x510e527f;
            this.h5 = 0x9b05688c;
            this.h6 = 0x1f83d9ab;
            this.h7 = 0x5be0cd19;
            this.block = new Uint8Array(64);
            this.blockLen = 0;
            this.bytesLo = 0;
            this.bytesHi = 0;
            this.w = new Uint32Array(64);
            this.finalized = false;
        }

        _processBlock(buf, offset) {
            const w = this.w;
            for (let i = 0; i < 16; i++) {
                const j = offset + i * 4;
                w[i] = ((buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]) >>> 0;
            }
            for (let i = 16; i < 64; i++) {
                const w15 = w[i - 15];
                const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
                const w2 = w[i - 2];
                const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
                w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
            }

            let a = this.h0, b = this.h1, c = this.h2, d = this.h3;
            let e = this.h4, f = this.h5, g = this.h6, h = this.h7;

            for (let i = 0; i < 64; i++) {
                const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
                const ch = (e & f) ^ ((~e) & g);
                const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
                const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
                const maj = (a & b) ^ (a & c) ^ (b & c);
                const temp2 = (S0 + maj) >>> 0;

                h = g; g = f; f = e;
                e = (d + temp1) >>> 0;
                d = c; c = b; b = a;
                a = (temp1 + temp2) >>> 0;
            }

            this.h0 = (this.h0 + a) >>> 0;
            this.h1 = (this.h1 + b) >>> 0;
            this.h2 = (this.h2 + c) >>> 0;
            this.h3 = (this.h3 + d) >>> 0;
            this.h4 = (this.h4 + e) >>> 0;
            this.h5 = (this.h5 + f) >>> 0;
            this.h6 = (this.h6 + g) >>> 0;
            this.h7 = (this.h7 + h) >>> 0;
        }

        update(data) {
            if (this.finalized) throw new Error('IncrementalSha256 already finalized');
            const bytes = toUint8(data);
            const len = bytes.length;
            if (len === 0) return this;

            const prevLo = this.bytesLo;
            this.bytesLo = (this.bytesLo + len) >>> 0;
            if (this.bytesLo < prevLo) this.bytesHi = (this.bytesHi + 1) >>> 0;

            let offset = 0;
            if (this.blockLen > 0) {
                const needed = 64 - this.blockLen;
                const take = Math.min(needed, len);
                this.block.set(bytes.subarray(0, take), this.blockLen);
                this.blockLen += take;
                offset += take;
                if (this.blockLen === 64) {
                    this._processBlock(this.block, 0);
                    this.blockLen = 0;
                }
            }

            while (offset + 64 <= len) {
                this._processBlock(bytes, offset);
                offset += 64;
            }

            if (offset < len) {
                const rem = len - offset;
                this.block.set(bytes.subarray(offset), 0);
                this.blockLen = rem;
            }
            return this;
        }

        digestHex() {
            if (!this.finalized) {
                this.finalized = true;
                const bitHi = ((this.bytesHi << 3) | (this.bytesLo >>> 29)) >>> 0;
                const bitLo = (this.bytesLo << 3) >>> 0;

                this.block[this.blockLen++] = 0x80;
                if (this.blockLen > 56) {
                    this.block.fill(0, this.blockLen, 64);
                    this._processBlock(this.block, 0);
                    this.blockLen = 0;
                }
                this.block.fill(0, this.blockLen, 56);
                const dv = new DataView(this.block.buffer);
                dv.setUint32(56, bitHi, false);
                dv.setUint32(60, bitLo, false);
                this._processBlock(this.block, 0);
                this.blockLen = 0;
            }
            const state = [this.h0, this.h1, this.h2, this.h3, this.h4, this.h5, this.h6, this.h7];
            return state.map((v) => v.toString(16).padStart(8, '0')).join('');
        }
    }

    function toUint8(data) {
        if (!data) return new Uint8Array(0);
        if (data instanceof Uint8Array) return data;
        if (data instanceof ArrayBuffer) return new Uint8Array(data);
        if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        return new Uint8Array(0);
    }

    function getChunkByteLength(chunkData) {
        if (chunkData === null || chunkData === undefined) return -1;
        if (chunkData instanceof ArrayBuffer) return chunkData.byteLength;
        if (ArrayBuffer.isView(chunkData)) return chunkData.byteLength;
        if (typeof Blob !== 'undefined' && chunkData instanceof Blob) return chunkData.size;
        return -1;
    }

    function getExpectedChunkSize(fileSize, chunkIndex, chunkSize) {
        const size = Number(fileSize);
        const cs = Number(chunkSize) || (global.LC_CONFIG ? global.LC_CONFIG.CHUNK_SIZE : 60 * 1024);
        if (!Number.isFinite(size) || size < 0 || !Number.isInteger(chunkIndex) || chunkIndex < 0) {
            return -1;
        }
        if (size === 0) {
            return chunkIndex === 0 ? 0 : -1;
        }
        const totalChunks = Math.ceil(size / cs);
        if (chunkIndex >= totalChunks) return -1;
        if (chunkIndex < totalChunks - 1) return cs;
        return size - (totalChunks - 1) * cs;
    }

    function isValidChunkSize(chunkData, fileSize, chunkIndex, chunkSize) {
        const expected = getExpectedChunkSize(fileSize, chunkIndex, chunkSize);
        if (expected < 0) return false;
        const actual = getChunkByteLength(chunkData);
        return actual === expected;
    }

    async function computeSha256Hex(blobOrBuffer) {
        if (!blobOrBuffer) {
            return new IncrementalSha256().digestHex();
        }
        // Fast hardware Web Crypto path for buffers and blobs <= 16 MB
        const WEB_CRYPTO_LIMIT = 16 * 1024 * 1024;
        if (blobOrBuffer instanceof ArrayBuffer || ArrayBuffer.isView(blobOrBuffer)) {
            const bytes = toUint8(blobOrBuffer);
            if (global.crypto && global.crypto.subtle && bytes.byteLength <= WEB_CRYPTO_LIMIT) {
                try {
                    const hashBuf = await global.crypto.subtle.digest('SHA-256', bytes);
                    return Array.from(new Uint8Array(hashBuf), (b) => b.toString(16).padStart(2, '0')).join('');
                } catch (e) {}
            }
            const hasher = new IncrementalSha256();
            hasher.update(bytes);
            return hasher.digestHex();
        }

        if (typeof Blob !== 'undefined' && blobOrBuffer instanceof Blob) {
            if (blobOrBuffer.size <= WEB_CRYPTO_LIMIT && global.crypto && global.crypto.subtle) {
                try {
                    const buf = await blobOrBuffer.arrayBuffer();
                    const hashBuf = await global.crypto.subtle.digest('SHA-256', buf);
                    return Array.from(new Uint8Array(hashBuf), (b) => b.toString(16).padStart(2, '0')).join('');
                } catch (e) {}
            }
            // Memory-bounded incremental hashing in 2 MB slices for large files
            const SLICE_SIZE = 2 * 1024 * 1024;
            const hasher = new IncrementalSha256();
            for (let offset = 0; offset < blobOrBuffer.size; offset += SLICE_SIZE) {
                const sliceBuf = await blobOrBuffer.slice(offset, Math.min(offset + SLICE_SIZE, blobOrBuffer.size)).arrayBuffer();
                hasher.update(new Uint8Array(sliceBuf));
            }
            return hasher.digestHex();
        }

        return new IncrementalSha256().digestHex();
    }

    const cryptoApi = {
        IncrementalSha256,
        computeSha256Hex,
        getChunkByteLength,
        getExpectedChunkSize,
        isValidChunkSize,
        toUint8
    };

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.crypto = cryptoApi;
    global.IncrementalSha256 = IncrementalSha256;
    global.computeSha256Hex = computeSha256Hex;
    global.getExpectedChunkSize = getExpectedChunkSize;
    global.isValidChunkSize = isValidChunkSize;
    global.getChunkByteLength = getChunkByteLength;
})(window);
