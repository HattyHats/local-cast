// =========================================================================
// Local-Cast Module: Vault Boundary Rekeying & Burn Policy Helpers (js/vault.js)
// Ensures:
//   - Moving files/folders into a vault encrypts every file cleanly
//   - Moving files/folders out of a vault decrypts every file cleanly
//   - Moving between two different vaults rekeys cleanly
//   - Atomic snapshot rollback if ANY child fails to decrypt/encrypt
//   - Consistent burn-policy checks across Host & Guest bulk ZIP downloads
// =========================================================================
(function (global) {
    'use strict';

    function findEnclosingVault(node) {
        let cur = node;
        while (cur && cur.id !== 'root') {
            if (cur.isVault) return cur;
            cur = cur.parent;
        }
        return null;
    }

    function getHostVaultPassword(vaultNode) {
        if (!vaultNode) return null;
        if (typeof global.unlockedVaults !== 'undefined' && global.unlockedVaults && global.unlockedVaults[vaultNode.id]) {
            return global.unlockedVaults[vaultNode.id];
        }
        if (typeof vaultNode.password === 'string' && vaultNode.password.length > 0) {
            return vaultNode.password;
        }
        return null;
    }

    function collectSubtreeFiles(node, out = []) {
        if (!node) return out;
        if (node.type === 'file') {
            out.push(node);
        } else if (Array.isArray(node.children)) {
            for (const ch of node.children) {
                collectSubtreeFiles(ch, out);
            }
        }
        return out;
    }

    function isNodeBurnProtected(node) {
        let cur = node;
        while (cur && cur.id !== 'root') {
            if (cur.isBurn || (Number(cur.burnMaxDownloads) || 0) > 0 || (Number(cur.burnExpiresAt) || 0) > 0) {
                return true;
            }
            cur = cur.parent;
        }
        return false;
    }

    // Transactional vault-aware moveNode:
    // Rekeys every file in `node` when moving across a vault boundary.
    // If ANY child fails to decrypt or encrypt, every already-mutated child
    // is rolled back to its exact original snapshot and the move returns false.
    async function moveNodeWithVaultRekey(nodeId, targetFolderId, autoRender = true) {
        const vfs = global.vfs;
        if (!vfs) return false;
        const node = vfs.findNode(nodeId);
        const target = vfs.findNode(targetFolderId);

        if (!node || !target || target.type !== 'folder') return false;
        if (node.id === 'root' || node.id === target.id) return false;
        if (node.parent && node.parent.id === target.id) return false;

        // Prevent moving a folder into itself or its own descendant
        let curr = target;
        while (curr) {
            if (curr.id === node.id) return false;
            curr = curr.parent;
        }

        // Prevent moving native files across VFS boundaries
        if (node.isNative || node.isNativeRoot || target.isNative || target.isNativeRoot) {
            return false;
        }

        const sourceVault = findEnclosingVault(node.parent);
        const targetVault = findEnclosingVault(target);
        const crossingBoundary = (sourceVault ? sourceVault.id : null) !== (targetVault ? targetVault.id : null);

        if (crossingBoundary) {
            const sourcePass = sourceVault ? getHostVaultPassword(sourceVault) : null;
            const targetPass = targetVault ? getHostVaultPassword(targetVault) : null;

            if (sourceVault && !sourcePass) {
                if (typeof global.showToast === 'function') {
                    global.showToast(`Unlock vault "${sourceVault.name}" before moving files out of it.`, 'warning');
                }
                return false;
            }
            if (targetVault && !targetPass) {
                if (typeof global.showToast === 'function') {
                    global.showToast(`Unlock vault "${targetVault.name}" before moving files into it.`, 'warning');
                }
                return false;
            }

            const files = collectSubtreeFiles(node);
            // Snapshot every file's cryptographic & blob state before mutating anything
            const snapshots = files.map((f) => ({
                node: f,
                fileObj: f.fileObj,
                size: f.size,
                isEncrypted: !!f.isEncrypted,
                salt: f.salt,
                iv: f.iv,
                sha256: f.sha256 || null
            }));

            try {
                for (const f of files) {
                    if (!f.fileObj) continue;

                    // Step 1: Obtain plaintext buffer
                    let plainBuffer = null;
                    if (f.isEncrypted) {
                        if (!sourcePass || !f.salt || !f.iv) {
                            throw new Error(`Cannot decrypt "${f.name}": missing vault key or metadata`);
                        }
                        const encBuf = await f.fileObj.arrayBuffer();
                        const decBytes = await global.decryptFile(encBuf, sourcePass, f.salt, f.iv);
                        plainBuffer = decBytes.buffer.slice(decBytes.byteOffset, decBytes.byteOffset + decBytes.byteLength);
                    } else {
                        plainBuffer = await f.fileObj.arrayBuffer();
                    }

                    // Step 2: Encrypt for destination vault OR store as plaintext outside vaults
                    if (targetVault) {
                        const encData = await global.encryptFile(plainBuffer, targetPass);
                        const encBlob = new Blob([encData.encrypted], { type: 'application/octet-stream' });
                        f.fileObj = encBlob;
                        f.size = encBlob.size;
                        f.isEncrypted = true;
                        f.salt = encData.salt;
                        f.iv = encData.iv;
                        if (typeof global.computeSha256Hex === 'function') {
                            f.sha256 = await global.computeSha256Hex(encBlob);
                        }
                    } else {
                        const plainBlob = new Blob([plainBuffer], { type: f.mime || 'application/octet-stream' });
                        f.fileObj = plainBlob;
                        f.size = plainBlob.size;
                        f.isEncrypted = false;
                        f.salt = null;
                        f.iv = null;
                        if (typeof global.computeSha256Hex === 'function') {
                            f.sha256 = await global.computeSha256Hex(plainBlob);
                        }
                    }
                }
            } catch (err) {
                // ATOMIC ROLLBACK: Restore every child to its exact pre-move snapshot!
                for (const snap of snapshots) {
                    snap.node.fileObj = snap.fileObj;
                    snap.node.size = snap.size;
                    snap.node.isEncrypted = snap.isEncrypted;
                    snap.node.salt = snap.salt;
                    snap.node.iv = snap.iv;
                    snap.node.sha256 = snap.sha256;
                }
                console.error('Vault move rekey failed; rolled back all children:', err);
                if (typeof global.showToast === 'function') {
                    global.showToast('Move canceled: failed to re-encrypt one or more files. Original files were preserved.', 'error');
                }
                return false;
            }
        }

        // All cryptographic rekeying succeeded — now commit the tree pointer move
        if (node.parent) {
            node.parent.children = node.parent.children.filter((c) => c.id !== node.id);
        }
        node.parent = target;
        target.children.push(node);

        // Purge stale swarm cache for moved files since ciphertext/hash may have changed
        if (crossingBoundary && typeof global.purgeSwarmCacheForFileIds === 'function') {
            const movedIds = collectSubtreeFiles(node).map((f) => f.id);
            if (movedIds.length) global.purgeSwarmCacheForFileIds(movedIds);
        }

        if (autoRender) {
            if (typeof global.saveVFSToDB === 'function') await global.saveVFSToDB();
            if (typeof global.renderHostExplorer === 'function') global.renderHostExplorer();
            if (typeof global.broadcastTree === 'function') global.broadcastTree();
        }
        return true;
    }

    const vaultApi = {
        findEnclosingVault,
        getHostVaultPassword,
        collectSubtreeFiles,
        isNodeBurnProtected,
        moveNodeWithVaultRekey
    };

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.vault = vaultApi;
    global.LocalCastVault = vaultApi;
})(window);
