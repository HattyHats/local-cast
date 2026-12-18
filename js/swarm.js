// =========================================================================
// Local-Cast Module: Verified SwarmDownloader & Encrypted Download Flow
// (js/swarm.js)
// Fixes Audit Issues 1, 2, and 4:
// - Validates every incoming chunk size (rejects truncated/empty/oversized chunks)
// - Auto-retries missing or invalid chunks across peers/host
// - Handles 0-byte empty files cleanly
// - Validates resumed IndexedDB cache metadata before reusing cached chunks
// - Memory-bounded assembly (releases RAM chunk refs for large files & supports OPFS)
// - Computes incremental SHA-256 and verifies final assembled byte length + checksum
// - Never calls finishTransfer() before decryption succeeds; allows password retry
//   without re-downloading the file!
// =========================================================================
(function (global) {
    'use strict';

    function getChunkSize() {
        return (typeof global.CHUNK_SIZE === 'number' && global.CHUNK_SIZE > 0)
            ? global.CHUNK_SIZE
            : ((global.LC_CONFIG && global.LC_CONFIG.CHUNK_SIZE) || 60 * 1024);
    }

    function getByteLength(chunkData) {
        if (global.getChunkByteLength) return global.getChunkByteLength(chunkData);
        if (!chunkData) return -1;
        if (chunkData instanceof ArrayBuffer) return chunkData.byteLength;
        if (ArrayBuffer.isView(chunkData)) return chunkData.byteLength;
        if (typeof Blob !== 'undefined' && chunkData instanceof Blob) return chunkData.size;
        return -1;
    }

    function expectedSizeForChunk(fileSize, chunkIndex, chunkSize) {
        if (global.getExpectedChunkSize) return global.getExpectedChunkSize(fileSize, chunkIndex, chunkSize);
        if (fileSize === 0) return chunkIndex === 0 ? 0 : -1;
        const total = Math.ceil(fileSize / chunkSize);
        if (chunkIndex < 0 || chunkIndex >= total) return -1;
        if (chunkIndex < total - 1) return chunkSize;
        return fileSize - (total - 1) * chunkSize;
    }

    class VerifiedSwarmDownloader {
        constructor({
            fileId,
            fileName,
            fileMime,
            fileSize,
            totalChunks,
            expectedSha256 = null,
            isEncrypted = false,
            isSequential = false,
            onStateChange = null,
            onChunk = null,
            onProgress = null,
            onComplete = null,
            onError = null,
            onCancel = null
        }) {
            const cs = getChunkSize();
            this.chunkSize = cs;
            this.fileId = fileId;
            this.fileName = fileName || 'file';
            this.fileMime = fileMime || 'application/octet-stream';
            this.hasExplicitFileSize = (typeof fileSize === 'number' && Number.isFinite(fileSize) && fileSize >= 0);
            this.fileSize = this.hasExplicitFileSize ? fileSize : (Math.max(1, totalChunks || 1) * cs);
            this.totalChunks = this.fileSize === 0
                ? 1
                : Math.max(1, Number(totalChunks) || Math.ceil(this.fileSize / cs));
            this.expectedSha256 = expectedSha256 ? String(expectedSha256).toLowerCase() : null;
            this.isEncrypted = !!isEncrypted;
            this.isSequential = !!isSequential;
            this.onStateChange = onStateChange;
            this.onChunk = onChunk;
            this.onProgress = onProgress;
            this.onComplete = onComplete;
            this.onError = onError;
            this.onCancel = onCancel;

            this.chunks = new Array(this.totalChunks);
            this.chunkSizes = new Int32Array(this.totalChunks).fill(-1);
            this.completedIndices = new Set();
            this.inFlight = new Map();       // chunkIndex -> { conn, peerKey, time }
            this.chunkRetries = new Map();   // chunkIndex -> retry count
            this.peerPenalties = new Map();  // peerKey -> invalid-chunk penalty
            this.pendingQueue = [];

            this.aborted = false;
            this.canceled = false;
            this.isDone = false;
            this.isVerifying = false;
            this.pumpInterval = null;
            this.maxConcurrent = (global.LC_CONFIG && global.LC_CONFIG.MAX_CONCURRENT_CHUNKS) || 12;
            this.maxChunkRetries = (global.LC_CONFIG && global.LC_CONFIG.MAX_CHUNK_RETRIES) || 5;
            this.spillToCacheThreshold = (global.LC_CONFIG && global.LC_CONFIG.RAM_CHUNK_SPILL_THRESHOLD) || (32 * 1024 * 1024);
            this.spillChunksToDisk = this.fileSize > this.spillToCacheThreshold;
            this.opfsWriter = null;
            this.opfsWriteQueue = Promise.resolve();
            this.opfsFailed = false;
            this.verifiedSha256 = null;
            this.state = 'connecting';

            this.peerStats = new Map();
            this.meshChunksCount = 0;
            this.hostChunksCount = 0;
            this.allowDirectPeers = typeof global.isGuestSwarmFileSafeForDirectPeers === 'function'
                ? global.isGuestSwarmFileSafeForDirectPeers(fileId)
                : true;
        }

        setState(newState, detail = '') {
            this.state = newState;
            if (typeof this.onStateChange === 'function') {
                try { this.onStateChange(newState, detail); } catch (e) {}
            }
        }

        getExpectedChunkLength(chunkIndex) {
            return expectedSizeForChunk(this.fileSize, chunkIndex, this.chunkSize);
        }

        isChunkValid(chunkIndex, chunkData) {
            const actual = getByteLength(chunkData);
            if (actual < 0) return false;
            if (this.hasExplicitFileSize) {
                const expected = this.getExpectedChunkLength(chunkIndex);
                return actual === expected;
            }
            // Fallback if fileSize wasn't supplied explicitly
            if (chunkIndex < this.totalChunks - 1) return actual === this.chunkSize;
            return actual > 0 && actual <= this.chunkSize;
        }

        async start() {
            this.setState('connecting', 'Checking storage & cache');

            // 0-byte empty file short-circuit: valid empty file without hanging on empty chunks
            if (this.hasExplicitFileSize && this.fileSize === 0) {
                const emptyBuf = new ArrayBuffer(0);
                this.chunks[0] = emptyBuf;
                this.chunkSizes[0] = 0;
                this.completedIndices.add(0);
                this.setState('receiving');
                if (this.onChunk) {
                    try { this.onChunk(0, emptyBuf, 'empty-file'); } catch (e) {}
                }
                if (this.onProgress) {
                    try { this.onProgress(1, 1); } catch (e) {}
                }
                await this.finish();
                return;
            }

            // Storage quota check before starting large download
            if (global.LocalCastStorage && typeof global.LocalCastStorage.checkStorageBeforeTransfer === 'function') {
                const check = await global.LocalCastStorage.checkStorageBeforeTransfer(this.fileSize);
                if (this.aborted || this.isDone) return;
                if (check.warning && typeof global.showToast === 'function') {
                    global.showToast(check.warning, check.ok ? 'warning' : 'error');
                }
                if (!check.ok && !this.spillChunksToDisk) {
                    this.fail('INSUFFICIENT_STORAGE: ' + check.warning);
                    return;
                }
            }

            // Try OPFS streaming writer for very large non-sequential/sequential downloads when enabled
            const allowStream = !global.LocalCastSettings || global.LocalCastSettings.get('streamLargeDownloads') !== false;
            if (allowStream && this.spillChunksToDisk && global.LocalCastStorage && typeof global.LocalCastStorage.createOpfsStreamWriter === 'function') {
                this.opfsWriter = await global.LocalCastStorage.createOpfsStreamWriter(this.fileId, this.fileName, this.fileMime);
                if (this.aborted || this.isDone) {
                    if (this.opfsWriter) await this.opfsWriter.cleanup();
                    return;
                }
            }

            // 1. Check local RAM seeder cache (only if size & checksum match live metadata!)
            if (typeof global.seededSwarmFiles !== 'undefined' && global.seededSwarmFiles && global.seededSwarmFiles.has(this.fileId)) {
                const seeded = global.seededSwarmFiles.get(this.fileId);
                const sizeMatches = seeded && seeded.blob && (!this.hasExplicitFileSize || seeded.blob.size === this.fileSize);
                const hashMatches = !this.expectedSha256 || !seeded.sha256 || seeded.sha256 === this.expectedSha256;
                if (sizeMatches && hashMatches) {
                    this.setState('receiving', 'Local cache');
                    for (let i = 0; i < this.totalChunks; i++) {
                        if (this.aborted || this.isDone) return;
                        const start = i * this.chunkSize;
                        const end = Math.min(start + this.chunkSize, seeded.blob.size);
                        const buf = await seeded.blob.slice(start, end).arrayBuffer();
                        if (this.aborted || this.isDone) return;
                        if (!this.isChunkValid(i, buf)) {
                            // Cache entry is inconsistent; drop it and fetch fresh
                            this.completedIndices.clear();
                            this.chunks.fill(undefined);
                            this.chunkSizes.fill(-1);
                            global.seededSwarmFiles.delete(this.fileId);
                            break;
                        }
                        this.chunks[i] = this.spillChunksToDisk ? null : buf;
                        this.chunkSizes[i] = buf.byteLength;
                        if (this.opfsWriter) {
                            await this.opfsWriter.writeChunk(buf, i * this.chunkSize);
                        }
                        this.completedIndices.add(i);
                        if (this.onChunk) this.onChunk(i, buf, 'local-cache');
                    }
                    if (this.completedIndices.size === this.totalChunks && !this.aborted && !this.isDone) {
                        await this.finish();
                        return;
                    }
                } else if (seeded) {
                    // Metadata changed on host; evict stale seeder entry
                    global.seededSwarmFiles.delete(this.fileId);
                }
            }

            // 2. Check resumable IndexedDB cache — strictly validate against live file metadata!
            try {
                if (typeof global.getCachedTransferMeta === 'function') {
                    const cachedMeta = await global.getCachedTransferMeta(this.fileId);
                    if (this.aborted || this.isDone) return;
                    if (cachedMeta && Array.isArray(cachedMeta.receivedIndices) && cachedMeta.receivedIndices.length > 0) {
                        const metaMatches =
                            (!this.hasExplicitFileSize || Number(cachedMeta.size) === this.fileSize) &&
                            Number(cachedMeta.totalChunks) === this.totalChunks &&
                            Boolean(cachedMeta.isEncrypted) === Boolean(this.isEncrypted) &&
                            (!this.expectedSha256 || !cachedMeta.sha256 || String(cachedMeta.sha256).toLowerCase() === this.expectedSha256);

                        if (!metaMatches) {
                            // File metadata changed on host — purge stale partial chunks so we never mix versions!
                            if (typeof global.clearCachedTransfer === 'function') {
                                await global.clearCachedTransfer(this.fileId, Math.max(this.totalChunks, Number(cachedMeta.totalChunks) || 0));
                            }
                        } else {
                            this.setState('receiving', 'Resuming verified chunks');
                            for (const idx of cachedMeta.receivedIndices) {
                                if (this.aborted || this.isDone) return;
                                if (idx >= 0 && idx < this.totalChunks && typeof global.getCachedChunk === 'function') {
                                    const chunkData = await global.getCachedChunk(this.fileId, idx);
                                    if (this.aborted || this.isDone) return;
                                    if (chunkData && this.isChunkValid(idx, chunkData)) {
                                        this.chunks[idx] = this.spillChunksToDisk ? null : chunkData;
                                        this.chunkSizes[idx] = getByteLength(chunkData);
                                        if (this.opfsWriter) {
                                            await this.opfsWriter.writeChunk(chunkData, idx * this.chunkSize);
                                        }
                                        this.completedIndices.add(idx);
                                        if (this.onChunk) this.onChunk(idx, chunkData, 'cache');
                                    }
                                }
                            }
                            if (this.completedIndices.size > 0 && this.completedIndices.size < this.totalChunks && typeof global.showToast === 'function') {
                                global.showToast(`⚡ Resumed "${this.fileName}" (${this.completedIndices.size}/${this.totalChunks} verified chunks)`);
                            }
                        }
                    }
                }
            } catch (e) {
                console.warn('Resumable cache check error:', e);
            }

            if (this.completedIndices.size === this.totalChunks) {
                await this.finish();
                return;
            }

            this.setState('receiving');
            const missing = [];
            for (let i = 0; i < this.totalChunks; i++) {
                if (!this.completedIndices.has(i)) missing.push(i);
            }
            this.pendingQueue = this.isSequential ? missing.sort((a, b) => a - b) : missing;

            this.pump();
            this.pumpInterval = setInterval(() => {
                if (this.aborted || this.isDone || this.isVerifying) {
                    if (this.pumpInterval && (this.aborted || this.isDone)) {
                        clearInterval(this.pumpInterval);
                        this.pumpInterval = null;
                    }
                    return;
                }
                this.checkTimeouts();
                this.pump();
            }, 120);
        }

        getEligibleConnections(chunkIndex) {
            const eligible = [];
            const directPeersAdded = new Set();

            if (this.allowDirectPeers && Array.isArray(global.swarmConnections)) {
                global.swarmConnections.forEach((conn) => {
                    if (conn && conn.open) {
                        const bitfield = global.swarmBitfields && global.swarmBitfields.get(`${conn.peer}:${this.fileId}`);
                        if (bitfield && bitfield.has(chunkIndex)) {
                            eligible.push({ conn, peerKey: conn.peer, isHost: false, viaRelay: false });
                            directPeersAdded.add(conn.peer);
                        }
                    }
                });
            }

            const hc = global.hostConnection;
            if (!global.isHost && hc && hc.open) {
                if (global.swarmBitfields) {
                    global.swarmBitfields.forEach((bitfield, key) => {
                        if (key.endsWith(`:${this.fileId}`) && bitfield.has(chunkIndex)) {
                            const peerId = key.slice(0, key.indexOf(':'));
                            if (peerId && peerId !== (global.peer && global.peer.id) && peerId !== hc.peer && !directPeersAdded.has(peerId)) {
                                eligible.push({ conn: hc, peerKey: peerId, isHost: false, viaRelay: true, targetPeer: peerId });
                            }
                        }
                    });
                }
                eligible.push({ conn: hc, peerKey: 'host', isHost: true, viaRelay: false });
            }

            return eligible;
        }

        pump() {
            if (this.aborted || this.isDone || this.isVerifying) return;

            if (this.completedIndices.size >= this.totalChunks) {
                this.finish();
                return;
            }

            while (this.inFlight.size < this.maxConcurrent && this.pendingQueue.length > 0) {
                const chunkIndex = this.pendingQueue.shift();
                if (this.completedIndices.has(chunkIndex)) continue;
                const eligible = this.getEligibleConnections(chunkIndex);

                if (eligible.length === 0) {
                    const hc = global.hostConnection;
                    if (!global.isHost && hc && hc.open) {
                        eligible.push({ conn: hc, peerKey: 'host', isHost: true, viaRelay: false });
                    } else {
                        this.pendingQueue.push(chunkIndex);
                        break;
                    }
                }

                // Load-balance across peers while penalizing any peer that sent corrupt/invalid chunks
                let bestPeer = eligible[0];
                let bestScore = Infinity;
                for (const item of eligible) {
                    let load = 0;
                    for (const inflight of this.inFlight.values()) {
                        if (inflight.peerKey === item.peerKey) load++;
                    }
                    const penalty = (this.peerPenalties.get(item.peerKey) || 0) * 5;
                    const score = load + penalty + (item.isHost ? 0.35 : (item.viaRelay ? 0.15 : 0));
                    if (score < bestScore) {
                        bestScore = score;
                        bestPeer = item;
                    }
                }

                try {
                    if (bestPeer.viaRelay && bestPeer.targetPeer) {
                        bestPeer.conn.send({
                            type: 'SWARM_RELAY_REQUEST',
                            targetPeer: bestPeer.targetPeer,
                            fileId: this.fileId,
                            chunkIndex
                        });
                    } else {
                        bestPeer.conn.send({
                            type: 'SWARM_REQUEST_CHUNK',
                            fileId: this.fileId,
                            chunkIndex
                        });
                    }
                    this.inFlight.set(chunkIndex, { conn: bestPeer.conn, peerKey: bestPeer.peerKey, time: Date.now() });
                } catch (err) {
                    console.warn(`Failed to request chunk ${chunkIndex}:`, err);
                    this.pendingQueue.push(chunkIndex);
                    break;
                }
            }
        }

        checkTimeouts() {
            const now = Date.now();
            const timeoutMs = (global.LC_CONFIG && global.LC_CONFIG.CHUNK_TIMEOUT_MS) || 3500;
            for (const [idx, item] of this.inFlight.entries()) {
                if (now - item.time > timeoutMs) {
                    this.inFlight.delete(idx);
                    const retries = (this.chunkRetries.get(idx) || 0) + 1;
                    this.chunkRetries.set(idx, retries);
                    if (retries > this.maxChunkRetries * 2) {
                        this.fail(`CHUNK_TIMEOUT: Chunk ${idx} timed out after repeated retries`);
                        return;
                    }
                    if (!this.completedIndices.has(idx) && !this.pendingQueue.includes(idx)) {
                        this.pendingQueue.unshift(idx);
                    }
                }
            }
        }

        getSwarmTelemetryLabel() {
            const total = Math.max(1, this.hostChunksCount + this.meshChunksCount);
            const meshPct = Math.round((this.meshChunksCount / total) * 100);
            const sourcesCount = Math.max(1, this.peerStats.size);
            if (this.meshChunksCount > 0) {
                return `${sourcesCount} SOURCES • ${meshPct}% MESH P2P`;
            }
            return `${sourcesCount} SOURCE (DIRECT HOST)`;
        }

        requeueInvalidChunk(chunkIndex, fromPeerKey, reason) {
            this.inFlight.delete(chunkIndex);
            this.completedIndices.delete(chunkIndex);
            this.chunks[chunkIndex] = undefined;
            this.chunkSizes[chunkIndex] = -1;

            if (fromPeerKey) {
                this.peerPenalties.set(fromPeerKey, (this.peerPenalties.get(fromPeerKey) || 0) + 1);
            }

            const retries = (this.chunkRetries.get(chunkIndex) || 0) + 1;
            this.chunkRetries.set(chunkIndex, retries);
            console.warn(`Rejected invalid chunk ${chunkIndex} for ${this.fileId} (${reason}), retry ${retries}/${this.maxChunkRetries}`);

            if (retries >= this.maxChunkRetries) {
                this.fail(`INTEGRITY_ERROR: ${reason}`);
                return false;
            }
            if (!this.pendingQueue.includes(chunkIndex)) {
                this.pendingQueue.unshift(chunkIndex);
            }
            this.pump();
            return true;
        }

        receiveChunk(chunkIndex, chunkData, fromPeerId, extraMeta = null) {
            if (this.aborted || this.isDone || this.isVerifying) return false;
            if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= this.totalChunks) return false;
            if (this.completedIndices.has(chunkIndex)) return true;

            // Pick up sender SHA-256 checksum if carried on chunk metadata
            if (extraMeta && extraMeta.sha256 && !this.expectedSha256) {
                this.expectedSha256 = String(extraMeta.sha256).toLowerCase();
            }

            const hc = global.hostConnection;
            const sourceKey = (!fromPeerId || (hc && fromPeerId === hc.peer)) ? 'host' : fromPeerId;

            // CRITICAL FIX (Issue 1): Validate incoming chunk size BEFORE accepting it!
            const actualBytes = getByteLength(chunkData);
            const expectedBytes = this.getExpectedChunkLength(chunkIndex);
            if (!this.isChunkValid(chunkIndex, chunkData)) {
                this.requeueInvalidChunk(
                    chunkIndex,
                    sourceKey,
                    `Chunk ${chunkIndex} size mismatch (expected ${expectedBytes} bytes, received ${actualBytes} bytes)`
                );
                return false;
            }

            this.inFlight.delete(chunkIndex);
            this.chunkSizes[chunkIndex] = actualBytes;
            this.completedIndices.add(chunkIndex);

            // Store chunk: if large file, spill to OPFS (serialized queue) or IndexedDB and free JS heap buffer once written
            this.chunks[chunkIndex] = chunkData;
            if (this.opfsWriter && !this.opfsFailed) {
                const writer = this.opfsWriter;
                const writeOffset = chunkIndex * this.chunkSize;
                this.opfsWriteQueue = this.opfsWriteQueue.then(async () => {
                    if (this.aborted || this.opfsFailed || this.opfsWriter !== writer) return;
                    try {
                        await writer.writeChunk(chunkData, writeOffset);
                        if (!this.isVerifying && !this.opfsFailed && this.chunks[chunkIndex] === chunkData) {
                            this.chunks[chunkIndex] = null;
                        }
                    } catch (err) {
                        console.warn('OPFS chunk write error, falling back to RAM/IndexedDB assembly:', err);
                        this.opfsFailed = true;
                        this.opfsWriter = null;
                        writer.cleanup().catch(() => {});
                    }
                });
            }

            this.peerStats.set(sourceKey, (this.peerStats.get(sourceKey) || 0) + 1);
            if (sourceKey === 'host') this.hostChunksCount++;
            else this.meshChunksCount++;

            if (global.localFileBitfields) {
                if (!global.localFileBitfields.has(this.fileId)) global.localFileBitfields.set(this.fileId, new Set());
                global.localFileBitfields.get(this.fileId).add(chunkIndex);
            }

            if (typeof global.saveChunkToCache === 'function') {
                const savePromise = global.saveChunkToCache(this.fileId, chunkIndex, chunkData, {
                    name: this.fileName,
                    mime: this.fileMime,
                    size: this.fileSize,
                    totalChunks: this.totalChunks,
                    sha256: this.expectedSha256,
                    isEncrypted: this.isEncrypted
                });
                if (this.spillChunksToDisk && !this.opfsWriter && savePromise && typeof savePromise.then === 'function') {
                    savePromise.then(() => {
                        // Release RAM chunk reference once persisted to IndexedDB!
                        if (!this.isVerifying && this.chunks[chunkIndex] === chunkData) {
                            this.chunks[chunkIndex] = null;
                        }
                    }).catch(() => {});
                }
            }

            if (typeof global.broadcastSwarmHave === 'function') {
                global.broadcastSwarmHave(this.fileId, chunkIndex, this.totalChunks);
            }

            if (this.onChunk) {
                try { this.onChunk(chunkIndex, chunkData, sourceKey); } catch (e) { console.warn('onChunk error:', e); }
            }
            if (this.onProgress) {
                try { this.onProgress(this.completedIndices.size, this.totalChunks); } catch (e) { console.warn('onProgress error:', e); }
            }

            if (this.completedIndices.size >= this.totalChunks) {
                this.finish();
            } else {
                this.pump();
            }
            return true;
        }

        async finish() {
            if (this.isDone || this.aborted || this.isVerifying) return;
            this.isVerifying = true;
            this.setState('verifying', 'Checking size & SHA-256');

            let fullBlob = null;
            let assembledBytes = 0;
            const badIndices = [];
            const hasher = global.IncrementalSha256 ? new global.IncrementalSha256() : null;

            try {
                // Strictly flush every queued OPFS write before closing/verifying
                if (this.opfsWriter) {
                    await this.opfsWriteQueue;
                    if (this.aborted) return;
                }
                if (this.opfsWriter && !this.opfsFailed) {
                    const opfsFile = await this.opfsWriter.finalizeToFile();
                    assembledBytes = opfsFile.size;
                    if (this.hasExplicitFileSize && assembledBytes !== this.fileSize) {
                        throw new Error(`Assembled file size mismatch: expected ${this.fileSize} bytes, got ${assembledBytes} bytes`);
                    }
                    if (global.computeSha256Hex) {
                        this.verifiedSha256 = await global.computeSha256Hex(opfsFile);
                    }
                    fullBlob = opfsFile;
                } else {
                    const blobParts = [];
                    for (let i = 0; i < this.totalChunks; i++) {
                        let ch = this.chunks[i];
                        if (!ch && typeof global.getCachedChunk === 'function') {
                            ch = await global.getCachedChunk(this.fileId, i);
                        }
                        if (this.aborted) return;

                        if (!ch || !this.isChunkValid(i, ch)) {
                            badIndices.push(i);
                            continue;
                        }
                        const len = getByteLength(ch);
                        assembledBytes += len;
                        if (hasher) {
                            if (ch instanceof Blob) {
                                hasher.update(new Uint8Array(await ch.arrayBuffer()));
                            } else {
                                hasher.update(ch);
                            }
                        }
                        blobParts.push(ch);
                    }

                    if (badIndices.length > 0) {
                        this.isVerifying = false;
                        let canRetry = true;
                        for (const badIdx of badIndices) {
                            const ok = this.requeueInvalidChunk(
                                badIdx,
                                null,
                                `Missing or invalid chunk ${badIdx} during assembly`
                            );
                            if (!ok) { canRetry = false; break; }
                        }
                        if (canRetry) this.setState('receiving', 'Retrying missing chunks');
                        return;
                    }

                    fullBlob = new Blob(blobParts, { type: this.fileMime });
                    // Release per-chunk RAM references now that Blob is assembled
                    this.chunks.fill(undefined);

                    if (hasher) {
                        this.verifiedSha256 = hasher.digestHex();
                    } else if (global.computeSha256Hex) {
                        this.verifiedSha256 = await global.computeSha256Hex(fullBlob);
                    }
                }
            } catch (e) {
                console.error('Assembly/verification error:', e);
                this.isVerifying = false;
                this.fail(e && e.message ? e.message : 'Failed to assemble complete file');
                return;
            }

            if (this.aborted) return;

            // CRITICAL FIX (Issue 1): Strictly verify final assembled byte size!
            if (!fullBlob) {
                this.isVerifying = false;
                this.fail('Failed to assemble complete file blob');
                return;
            }
            if (this.hasExplicitFileSize && fullBlob.size !== this.fileSize) {
                this.isVerifying = false;
                this.fail(`SIZE_MISMATCH: Expected ${this.fileSize} bytes, assembled ${fullBlob.size} bytes`);
                return;
            }

            // CRITICAL FIX (Issue 1): Strictly verify SHA-256 checksum when expected checksum is known!
            if (this.expectedSha256 && !this.verifiedSha256) {
                this.isVerifying = false;
                this.fail('CHECKSUM_UNAVAILABLE');
                return;
            }
            if (this.expectedSha256 && this.verifiedSha256 !== this.expectedSha256) {
                this.isVerifying = false;
                if (typeof global.clearCachedTransfer === 'function') {
                    await global.clearCachedTransfer(this.fileId, this.totalChunks).catch(() => {});
                }
                this.fail(`CHECKSUM_MISMATCH: Expected SHA-256 ${this.expectedSha256.slice(0, 12)}…, got ${this.verifiedSha256.slice(0, 12)}…`);
                return;
            }

            // Verification passed! Stop pump interval and finalize downloader.
            this.isVerifying = false;
            this.isDone = true;
            if (this.pumpInterval) {
                clearInterval(this.pumpInterval);
                this.pumpInterval = null;
            }

            // Keep in bounded RAM Seeder Cache (respecting configurable cache limit) if safe for direct peers
            if (typeof global.isGuestSwarmFileSafeForDirectPeers === 'function' &&
                global.isGuestSwarmFileSafeForDirectPeers(this.fileId) &&
                typeof global.cacheSeededSwarmFile === 'function') {
                global.cacheSeededSwarmFile(this.fileId, fullBlob, {
                    name: this.fileName,
                    mime: this.fileMime,
                    size: this.fileSize,
                    totalChunks: this.totalChunks,
                    sha256: this.verifiedSha256
                });
            }

            if (this.onComplete && !this.aborted) {
                try {
                    await this.onComplete(fullBlob, {
                        verified: !!this.expectedSha256,
                        sha256: this.verifiedSha256,
                        size: fullBlob.size
                    });
                } catch (e) {
                    console.error('onComplete error:', e);
                }
            }
        }

        fail(reason) {
            if (this.aborted || this.isDone) return;
            this.isDone = true;
            this.isVerifying = false;
            if (this.pumpInterval) {
                clearInterval(this.pumpInterval);
                this.pumpInterval = null;
            }
            this.inFlight.clear();
            this.pendingQueue = [];
            this.chunks.fill(undefined);
            if (this.opfsWriter) {
                this.opfsWriter.cleanup().catch(() => {});
                this.opfsWriter = null;
            }
            this.setState('failed', reason);
            if (this.onError && !this.aborted) {
                try { this.onError(reason); } catch (e) {}
            }
        }

        abort(options = {}) {
            const wasCanceled = !!options.userCanceled;
            this.aborted = true;
            this.canceled = wasCanceled;
            this.isDone = true;
            this.isVerifying = false;
            if (this.pumpInterval) {
                clearInterval(this.pumpInterval);
                this.pumpInterval = null;
            }
            this.inFlight.clear();
            this.pendingQueue = [];
            this.chunks.fill(undefined);
            if (this.opfsWriter) {
                this.opfsWriter.cleanup().catch(() => {});
                this.opfsWriter = null;
            }
            if (wasCanceled) {
                this.setState('canceled', 'Canceled by user');
                if (options.clearCache && typeof global.clearCachedTransfer === 'function') {
                    global.clearCachedTransfer(this.fileId, this.totalChunks).catch(() => {});
                }
                if (typeof this.onCancel === 'function') {
                    try { this.onCancel(); } catch (e) {}
                }
            }
        }
    }

    // Shared encrypted-download decryption handler with proper state transitions
    // and password retry WITHOUT re-downloading the file! (Fixes Issue 2)
    async function decryptVerifiedBlobWithRetry({
        fileId,
        fileName,
        fileMime,
        encryptedBlob,
        salt,
        iv,
        cachedPassword = null,
        sha256 = null,
        verified = false,
        totalChunks = 1,
        onDecrypted = null,
        onCancel = null
    }) {
        const updateState = (state, detail = '', opts = {}) => {
            if (global.LocalCastTransfers) {
                global.LocalCastTransfers.updateTransferState(fileId, state, detail, opts);
            }
        };

        let attemptPassword = (typeof cachedPassword === 'string' && cachedPassword.length > 0) ? cachedPassword : null;
        let lastError = null;

        const runDecryptLoop = async () => {
            while (true) {
                if (!attemptPassword) {
                    updateState('awaiting_password', lastError ? 'Incorrect password — retry' : 'Enter password to unlock', {
                        onRetryPassword: () => { runDecryptLoop(); }
                    });
                    const promptMsg = lastError
                        ? `Incorrect password for "${fileName}". Try again (file stays cached — no re-download needed):`
                        : `Enter password to decrypt "${fileName}":`;
                    attemptPassword = await global.cyberPrompt(promptMsg, '', 'VAULT DECRYPTION');
                    if (attemptPassword === null) {
                        // User canceled decryption — keep state clearly Canceled, NEVER Done!
                        updateState('canceled', 'Decryption canceled');
                        if (global.LocalCastTransfers) {
                            global.LocalCastTransfers.recordTransferHistory({
                                id: fileId,
                                name: fileName,
                                size: encryptedBlob ? encryptedBlob.size : 0,
                                direction: 'download',
                                state: 'canceled',
                                encrypted: true,
                                verified,
                                sha256,
                                reason: 'Password entry canceled'
                            });
                        }
                        if (typeof onCancel === 'function') onCancel();
                        return false;
                    }
                    if (!attemptPassword) {
                        lastError = 'Password cannot be empty';
                        continue;
                    }
                }

                updateState('decrypting', 'Unlocking AES-GCM-256');
                try {
                    const buffer = await encryptedBlob.arrayBuffer();
                    const decryptedBuffer = await global.decryptFile(buffer, attemptPassword, salt, iv);
                    const decryptedBlob = new Blob([decryptedBuffer], { type: fileMime || 'application/octet-stream' });

                    updateState('ready_to_save', verified ? 'Decrypted & verified' : 'Decrypted', {
                        onSave: () => {
                            if (typeof global.triggerDownload === 'function') {
                                global.triggerDownload(decryptedBlob, fileName, fileMime, fileId);
                            }
                        }
                    });

                    if (typeof onDecrypted === 'function') {
                        await onDecrypted(decryptedBlob, { sha256, verified });
                    }
                    return true;
                } catch (err) {
                    lastError = (err && err.message) ? err.message : 'Incorrect password or corrupted file';
                    attemptPassword = null;
                    updateState('awaiting_password', 'Wrong password — click Retry', {
                        onRetryPassword: () => { runDecryptLoop(); }
                    });
                    const retryNow = await global.cyberConfirm(
                        `Decryption failed for "${fileName}": ${lastError}.\n\nRetry with a different password? (Your verified download is kept in memory so you won't have to download it again.)`,
                        'DECRYPTION FAILED',
                        true
                    );
                    if (!retryNow) {
                        updateState('failed', 'Decryption failed');
                        if (typeof global.failTransfer === 'function') {
                            global.failTransfer(fileId, 'DECRYPTION FAILED');
                        }
                        if (global.LocalCastTransfers) {
                            global.LocalCastTransfers.recordTransferHistory({
                                id: fileId,
                                name: fileName,
                                size: encryptedBlob ? encryptedBlob.size : 0,
                                direction: 'download',
                                state: 'failed',
                                encrypted: true,
                                verified,
                                sha256,
                                reason: lastError
                            });
                        }
                        return false;
                    }
                }
            }
        };

        return await runDecryptLoop();
    }

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.swarm = {
        VerifiedSwarmDownloader,
        decryptVerifiedBlobWithRetry
    };
    global.SwarmDownloader = VerifiedSwarmDownloader;
    global.decryptVerifiedBlobWithRetry = decryptVerifiedBlobWithRetry;
})(window);
