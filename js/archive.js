'use strict';

// Offline fallback for the three ZIP export paths. ZIP32, stored entries,
// UTF-8 names. Read file data in chunks to calculate CRC without a second copy.
window.createLocalCastArchive = async function () {
    if (!window.JSZip) {
        try { await window.LocalCastLazyLoader.load('jszip', { silent: true }); }
        catch { /* The CDN may be unavailable. */ }
    }
    if (window.JSZip) return new window.JSZip();

    const entries = [];
    const entryByPath = new Map();
    const encoder = new TextEncoder();
    const table = Uint32Array.from({ length: 256 }, (_, n) => {
        for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
        return n;
    });
    function add(prefix, name, blob, folder) {
        if (!name || name === '.' || name === '..' || /[\\/:\0]/.test(name)) throw Error('Invalid archive name');
        const path = prefix + name + (folder ? '/' : '');
        const existing = entryByPath.get(path);
        if (existing) {
            // Match JSZip: reopening a folder is allowed, and adding a file
            // with the same path replaces the earlier file.
            if (existing.folder && folder) return path;
            if (!existing.folder && !folder) { existing.blob = blob; return path; }
            throw Error('Archive entry type conflict: ' + path);
        }
        const bytes = encoder.encode(path);
        if (bytes.length > 65535 || entries.length >= 65534) throw Error('ZIP32 entry limit exceeded');
        const entry = { bytes, blob, folder };
        entries.push(entry);
        entryByPath.set(path, entry);
        return path;
    }
    function directory(prefix) {
        return {
            folder: name => directory(add(prefix, name, new Blob(), true)),
            file: (name, blob) => add(prefix, name, blob, false)
        };
    }
    async function generateAsync() {
        let offset = 0, directorySize = 0;
        const parts = [], central = [];
        for (const { bytes, blob, folder } of entries) {
            if (offset + 30 + bytes.length + blob.size >= 0xffffffff) throw Error('ZIP exceeds the 4 GB limit');
            let crc = 0xffffffff;
            for (let pos = 0; pos < blob.size; pos += 1048576) {
                const chunk = new Uint8Array(await blob.slice(pos, pos + 1048576).arrayBuffer());
                for (const byte of chunk) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
            }
            const header = new DataView(new ArrayBuffer(30));
            header.setUint32(0, 0x04034b50, true);
            header.setUint16(4, 20, true);
            header.setUint16(6, 0x800, true);
            header.setUint16(12, 33, true); // DOS date, 1980-01-01
            header.setUint32(14, ~crc, true);
            header.setUint32(18, blob.size, true);
            header.setUint32(22, blob.size, true);
            header.setUint16(26, bytes.length, true);
            parts.push(header, bytes, blob);
            const record = new DataView(new ArrayBuffer(46));
            record.setUint32(0, 0x02014b50, true);
            record.setUint16(4, 20, true);
            new Uint8Array(record.buffer, 6, 26).set(new Uint8Array(header.buffer, 4));
            record.setUint32(38, folder ? 16 : 0, true);
            record.setUint32(42, offset, true);
            central.push(record, bytes);
            directorySize += 46 + bytes.length;
            offset += 30 + bytes.length + blob.size;
        }
        if (offset + directorySize + 22 >= 0xffffffff) throw Error('ZIP exceeds the 4 GB limit');
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(8, entries.length, true);
        end.setUint16(10, entries.length, true);
        end.setUint32(12, directorySize, true);
        end.setUint32(16, offset, true);
        return new Blob([...parts, ...central, end], { type: 'application/zip' });
    }
    return { ...directory(''), generateAsync };
};
