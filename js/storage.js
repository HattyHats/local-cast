// =========================================================================
// Local-Cast Module: Local Storage, Quota Checks, Streaming & Forensic Purge
// (js/storage.js)
// =========================================================================
(function (global) {
    'use strict';

    // A blocked CDN must not silently turn the file explorer into memory-only
    // storage. Use the same database, store and native Blob format as localForage.
    if (!global.localforage && global.indexedDB) {
        const storeName = 'keyvaluepairs';
        function operate(mode, action) {
            return new Promise((resolve, reject) => {
                const open = indexedDB.open('LocalCast');
                open.onupgradeneeded = () => open.result.createObjectStore(storeName);
                open.onerror = () => reject(open.error);
                open.onsuccess = () => {
                    const db = open.result;
                    try {
                        const tx = db.transaction(storeName, mode);
                        const request = action(tx.objectStore(storeName));
                        tx.oncomplete = () => resolve(request.result ?? null);
                        tx.onabort = () => reject(tx.error || new Error('Local storage write aborted'));
                    } catch (error) {
                        reject(error);
                    } finally {
                        // close() waits for the active transaction and avoids blocking Burn.
                        db.close();
                    }
                };
            });
        }
        global.localforage = {
            config: ({ name }) => name === 'LocalCast',
            getItem: key => operate('readonly', store => store.get(key)),
            keys: () => operate('readonly', store => store.getAllKeys()),
            setItem: (key, value) => operate('readwrite', store => store.put(value, key)).then(() => value),
            removeItem: key => operate('readwrite', store => store.delete(key)),
            clear: () => operate('readwrite', store => store.clear())
        };
    }

    function formatBytes(bytes) {
        const n = Number(bytes) || 0;
        if (n < 1024) return `${n} B`;
        if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
        if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
        return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }

    async function checkStorageBeforeTransfer(expectedBytes) {
        const result = {
            ok: true,
            warning: null,
            usage: null,
            quota: null,
            available: null
        };
        const size = Number(expectedBytes) || 0;
        try {
            if (navigator.storage && typeof navigator.storage.estimate === 'function') {
                const est = await navigator.storage.estimate();
                result.usage = est.usage || 0;
                result.quota = est.quota || 0;
                result.available = Math.max(0, result.quota - result.usage);
                if (result.quota > 0 && size > result.available * 0.9) {
                    result.ok = false;
                    result.warning = `File size (${formatBytes(size)}) exceeds available browser storage (${formatBytes(result.available)} free). Free up space in Privacy Center → Storage Manager or use direct streaming save.`;
                    return result;
                }
                if (result.quota > 0 && size > result.available * 0.65) {
                    result.warning = `Large file (${formatBytes(size)}) will use most of your available browser storage (${formatBytes(result.available)} free).`;
                }
            }
        } catch (e) {}

        const warnBytes = (global.LC_CONFIG && global.LC_CONFIG.LARGE_FILE_WARN_BYTES) || (250 * 1024 * 1024);
        if (!result.warning && size >= warnBytes) {
            result.warning = `Large transfer (${formatBytes(size)}): chunked caching & incremental verification enabled to keep memory usage bounded.`;
        }
        return result;
    }

    async function getStorageUsageBreakdown() {
        const report = {
            quotaBytes: 0,
            usageBytes: 0,
            availableBytes: 0,
            vfsBytes: 0,
            vfsFileCount: 0,
            swarmCacheBytes: 0,
            swarmCacheChunks: 0,
            ramSeederBytes: 0,
            ramSeederFiles: 0,
            localStorageBytes: 0,
            localStorageKeys: 0,
            swCacheNames: [],
            indexedDbNames: []
        };

        try {
            if (navigator.storage && typeof navigator.storage.estimate === 'function') {
                const est = await navigator.storage.estimate();
                report.quotaBytes = est.quota || 0;
                report.usageBytes = est.usage || 0;
                report.availableBytes = Math.max(0, report.quotaBytes - report.usageBytes);
            }
        } catch (e) {}

        // VFS in-memory estimate
        try {
            if (typeof global.vfs !== 'undefined' && global.vfs && global.vfs.root) {
                const walk = (node) => {
                    if (!node) return;
                    if (node.type === 'file') {
                        report.vfsFileCount++;
                        report.vfsBytes += Number(node.size) || (node.fileObj ? node.fileObj.size : 0) || 0;
                    }
                    if (Array.isArray(node.children)) node.children.forEach(walk);
                };
                walk(global.vfs.root);
            }
        } catch (e) {}

        // RAM Seeder cache
        try {
            if (typeof global.seededSwarmFiles !== 'undefined' && global.seededSwarmFiles) {
                report.ramSeederFiles = global.seededSwarmFiles.size;
                global.seededSwarmFiles.forEach((entry) => {
                    report.ramSeederBytes += (entry && entry.size) || 0;
                });
            }
        } catch (e) {}

        // Swarm transfer cache keys in localforage
        try {
            if (typeof global.localforage !== 'undefined') {
                const keys = await global.localforage.keys();
                for (const k of keys) {
                    if (k.startsWith('chunk_')) {
                        report.swarmCacheChunks++;
                        const val = await global.localforage.getItem(k);
                        if (val) {
                            report.swarmCacheBytes += (val.byteLength || val.size || 0);
                        }
                    }
                }
            }
        } catch (e) {}

        // localStorage
        try {
            report.localStorageKeys = localStorage.length;
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                const v = localStorage.getItem(k) || '';
                report.localStorageBytes += (k.length + v.length) * 2;
            }
        } catch (e) {}

        // Service Worker caches owned by Local-Cast
        try {
            if ('caches' in global) {
                const prefix = (global.LC_CONFIG && global.LC_CONFIG.CACHE_PREFIX) || 'localcast-';
                const names = await caches.keys();
                report.swCacheNames = names.filter((n) => n.startsWith(prefix));
            }
        } catch (e) {}

        // IndexedDB databases
        try {
            if (global.indexedDB && typeof global.indexedDB.databases === 'function') {
                const dbs = await global.indexedDB.databases();
                report.indexedDbNames = dbs.map((d) => d.name).filter(Boolean);
            }
        } catch (e) {}

        return report;
    }

    async function clearOpfsTempFiles(failures = []) {
        let removed = 0;
        try {
            if (!navigator.storage || typeof navigator.storage.getDirectory !== 'function') {
                return 0;
            }
            const rootDir = await navigator.storage.getDirectory();
            if (typeof rootDir.entries !== 'function') return 0;
            const toDelete = [];
            for await (const [name, handle] of rootDir.entries()) {
                if (handle && handle.kind === 'file' && name.startsWith('lc_dl_') && name.endsWith('.tmp')) {
                    toDelete.push(name);
                }
            }
            for (const name of toDelete) {
                try {
                    await rootDir.removeEntry(name);
                    removed++;
                } catch (e) {
                    if (e.name !== 'NotFoundError') failures.push('temporary download');
                }
            }
        } catch (e) { failures.push('temporary download storage'); }
        return removed;
    }

    async function clearSwarmTransferCache() {
        let removed = 0;
        if (typeof global.localforage !== 'undefined') {
            const keys = await global.localforage.keys();
            for (const k of keys) {
                if (k.startsWith('chunk_') || k.startsWith('transfer_meta_')) {
                    await global.localforage.removeItem(k).catch(() => {});
                    removed++;
                }
            }
        }
        removed += await clearOpfsTempFiles();
        if (typeof global.activeTransferMetaCache !== 'undefined' && global.activeTransferMetaCache) {
            global.activeTransferMetaCache.clear();
        }
        return removed;
    }

    function clearRamSeederCache() {
        let count = 0;
        if (typeof global.seededSwarmFiles !== 'undefined' && global.seededSwarmFiles) {
            count = global.seededSwarmFiles.size;
            global.seededSwarmFiles.clear();
        }
        if (typeof global.localFileBitfields !== 'undefined' && global.localFileBitfields) {
            global.localFileBitfields.clear();
        }
        return count;
    }

    async function clearLocalCastSwCaches() {
        if (!('caches' in global)) return 0;
        const prefix = (global.LC_CONFIG && global.LC_CONFIG.CACHE_PREFIX) || 'localcast-';
        const keys = await caches.keys();
        const owned = keys.filter((k) => k.startsWith(prefix));
        await Promise.all(owned.map((k) => caches.delete(k)));
        return owned.length;
    }

    // Streaming disk writer: tries OPFS (Origin Private File System) for memory-bounded
    // large file assembly without blocking on a user gesture, or File System Access API
    // when invoked directly from a user click.
    async function createOpfsStreamWriter(fileId, fileName, mime) {
        try {
            if (!navigator.storage || typeof navigator.storage.getDirectory !== 'function') {
                return null;
            }
            const rootDir = await navigator.storage.getDirectory();
            const safeName = `lc_dl_${String(fileId).replace(/[^a-zA-Z0-9_-]/g, '')}_${Date.now()}.tmp`;
            const fileHandle = await rootDir.getFileHandle(safeName, { create: true });
            if (typeof fileHandle.createWritable !== 'function') {
                await rootDir.removeEntry(safeName).catch(() => {});
                return null;
            }
            const writable = await fileHandle.createWritable();
            let closed = false;
            return {
                mode: 'opfs',
                async writeChunk(chunkData, offset) {
                    if (closed) return;
                    if (typeof offset === 'number') {
                        await writable.write({ type: 'write', position: offset, data: chunkData });
                    } else {
                        await writable.write(chunkData);
                    }
                },
                async finalizeToFile() {
                    if (!closed) {
                        closed = true;
                        await writable.close();
                    }
                    const file = await fileHandle.getFile();
                    // Wrap with desired mime if needed
                    return mime && file.type !== mime ? new File([file], fileName, { type: mime }) : file;
                },
                async cleanup() {
                    if (!closed) {
                        closed = true;
                        await writable.abort().catch(() => {});
                    }
                    await rootDir.removeEntry(safeName).catch(() => {});
                }
            };
        } catch (e) {
            return null;
        }
    }

    function deleteDatabaseWithBlockedCheck(dbName, timeoutMs = 1500) {
        return new Promise((resolve) => {
            let settled = false;
            const finish = (status, error = null) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve({ name: dbName, status, error });
            };
            const timer = setTimeout(() => {
                finish('blocked', 'Database deletion timed out (likely held open by another tab).');
            }, timeoutMs);

            try {
                const req = global.indexedDB.deleteDatabase(dbName);
                req.onsuccess = () => finish('deleted');
                req.onblocked = () => finish('blocked', 'Database is open in another tab or window.');
                req.onerror = () => finish('error', req.error ? req.error.message : 'Delete failed');
            } catch (err) {
                finish('error', err && err.message ? err.message : String(err));
            }
        });
    }

    // Complete forensic purge for Burn Server: clears localStorage, sessionStorage,
    // localforage, and deletes EVERY IndexedDB database, explicitly reporting any
    // blocked deletions (e.g. another tab holding a DB lock) instead of claiming success.
    async function purgeAllLocalStorageAndDatabases() {
        const result = {
            deletedDbs: [],
            blockedDbs: [],
            errorDbs: [],
            localStorageCleared: false,
            sessionStorageCleared: false
        };

        // 1. Clear sessionStorage & localStorage completely
        try {
            if (typeof sessionStorage !== 'undefined') {
                sessionStorage.clear();
                result.sessionStorageCleared = true;
            }
        } catch (e) {}

        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.clear();
                result.localStorageCleared = true;
            }
        } catch (e) {}

        // 2. Clear localforage and close its internal IndexedDB handle so deleteDatabase won't self-block
        try {
            if (typeof global.localforage !== 'undefined') {
                await global.localforage.clear().catch(() => {});
                // Use the bounded deletion below. dropInstance can wait forever
                // when another tab holds the LocalCast database open.
                try {
                    const dbInfo = global.localforage._dbInfo;
                    if (dbInfo && dbInfo.db && typeof dbInfo.db.close === 'function') {
                        dbInfo.db.close();
                    }
                } catch (e) {}
            }
        } catch (e) {}

        // 2b. Remove any OPFS streaming download temp files
        result.storageFailures = [];
        await clearOpfsTempFiles(result.storageFailures);

        // 3. Enumerate every IndexedDB database and delete each one
        const dbNames = new Set(['LocalCast', 'LocalCastShareDB', 'swarmChunks', 'localforage']);
        try {
            if (global.indexedDB && typeof global.indexedDB.databases === 'function') {
                const list = await global.indexedDB.databases();
                for (const info of list) {
                    if (info && info.name) dbNames.add(info.name);
                }
            }
        } catch (e) {}

        for (const name of dbNames) {
            const outcome = await deleteDatabaseWithBlockedCheck(name, 1400);
            if (outcome.status === 'deleted') {
                result.deletedDbs.push(name);
            } else if (outcome.status === 'blocked') {
                result.blockedDbs.push(name);
            } else {
                result.errorDbs.push({ name, error: outcome.error });
            }
        }

        // Re-check remaining databases to be 100% honest
        try {
            if (global.indexedDB && typeof global.indexedDB.databases === 'function') {
                const remaining = (await global.indexedDB.databases()).map((d) => d.name).filter(Boolean);
                for (const rem of remaining) {
                    if (!result.blockedDbs.includes(rem)) {
                        result.blockedDbs.push(rem);
                    }
                }
            }
        } catch (e) {}

        return result;
    }

    const storageApi = {
        formatBytes,
        checkStorageBeforeTransfer,
        getStorageUsageBreakdown,
        clearOpfsTempFiles,
        clearSwarmTransferCache,
        clearRamSeederCache,
        clearLocalCastSwCaches,
        createOpfsStreamWriter,
        purgeAllLocalStorageAndDatabases
    };

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.storage = storageApi;
    global.LocalCastStorage = storageApi;
})(window);
