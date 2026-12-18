// =========================================================================
// Local-Cast Module: File Explorer (js/explorer.js)
// Extracted from app.js. Classic shared-scope script loaded before app.js.
// Owns host/guest file grids, quick filter, sorting, icons, meta labels,
// breadcrumbs, and explorer keyboard/selection accessibility.
// =========================================================================

let isListView = localStorage.getItem('localcast_listview') === 'true';
let hostSearchQuery = '';
let clientSearchQuery = '';
let hostFilterQuery = '';
let clientFilterQuery = '';
let selectedNodes = new Set();
let clientSelectedNodes = new Set();
let isSelectModeHost = false;
let isSelectModeClient = false;
let lastSelectedHostIndex = -1;
let lastSelectedClientIndex = -1;

const hostSearch = document.getElementById('host-search');
const clientSearch = document.getElementById('client-search');

// Explorer Elements
const hostExplorerGrid = document.getElementById('host-file-grid');
const hostBreadcrumbs = document.getElementById('host-breadcrumbs');
const clientExplorerGrid = document.getElementById('client-file-grid');
const clientBreadcrumbs = document.getElementById('client-breadcrumbs');
const btnSelectModeHost = document.getElementById('btn-select-mode-host');
const btnSelectModeClient = document.getElementById('btn-select-mode-client');
const btnViewToggleHost = document.getElementById('btn-view-toggle-host');

const sortSelectHost = document.getElementById('sort-select-host');
const sortSelectClient = document.getElementById('sort-select-client');

if (btnViewToggleHost) {
    btnViewToggleHost.addEventListener('click', () => {
        isListView = !isListView;
        localStorage.setItem('localcast_listview', isListView);
        syncExplorerChromeA11y();
        renderHostExplorer();
    });
}

const EXPLORER_SORT_KEYS = { host: 'localcast_sort_host', client: 'localcast_sort_client' };

function initExplorerSort(selectEl, storageKey, onChange) {
    if (!selectEl) return;
    try {
        const saved = localStorage.getItem(storageKey);
        if (saved && Array.from(selectEl.options).some(opt => opt.value === saved)) {
            selectEl.value = saved;
        }
    } catch (e) {}
    selectEl.addEventListener('change', () => {
        try { localStorage.setItem(storageKey, selectEl.value); } catch (e) {}
        onChange();
    });
}

initExplorerSort(sortSelectHost, EXPLORER_SORT_KEYS.host, () => renderHostExplorer());
initExplorerSort(sortSelectClient, EXPLORER_SORT_KEYS.client, () => renderClientExplorer());

const btnViewToggleClient = document.getElementById('btn-view-toggle-client');

if (btnViewToggleClient) {
    btnViewToggleClient.addEventListener('click', () => {
        isListView = !isListView;
        localStorage.setItem('localcast_listview', isListView);
        syncExplorerChromeA11y();
        renderClientExplorer();
    });
}

function getNodeTimestamp(node) {
    const t = Number(node && node.createdAt);
    return Number.isFinite(t) && t > 0 ? t : 0;
}

// Give legacy VFS nodes (saved before timestamps existed) a stable baseline so
// new uploads still sort ahead of them in newest-first order.
function ensureMissingNodeTimestamps(node, fallback = Date.now()) {
    if (!node || typeof node !== 'object') return false;
    let changed = false;
    if (node.type && !node.createdAt) {
        node.createdAt = fallback;
        changed = true;
    }
    if (Array.isArray(node.children)) {
        for (const child of node.children) {
            if (ensureMissingNodeTimestamps(child, fallback)) changed = true;
        }
    }
    return changed;
}

function getNodeExtension(name) {
    const n = String(name || '');
    const dot = n.lastIndexOf('.');
    return dot > 0 ? n.slice(dot + 1).toLowerCase() : '';
}

function sortNodes(nodes, criteria) {
    return [...nodes].sort((a, b) => {
        const aFolder = a.type === 'folder';
        const bFolder = b.type === 'folder';
        if (aFolder !== bFolder) return aFolder ? -1 : 1;
        const nameCompare = () => String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true, sensitivity: 'base' });
        switch (criteria) {
            case 'name-desc':
                return -nameCompare();
            case 'type': {
                if (a.type !== b.type) return aFolder ? -1 : 1;
                const extA = getNodeExtension(a.name);
                const extB = getNodeExtension(b.name);
                if (extA !== extB) return extA.localeCompare(extB);
                return nameCompare();
            }
            case 'size-asc':
                return ((a.size || 0) - (b.size || 0)) || nameCompare();
            case 'size-desc':
                return ((b.size || 0) - (a.size || 0)) || nameCompare();
            case 'newest':
                return (getNodeTimestamp(b) - getNodeTimestamp(a)) || nameCompare();
            case 'oldest':
                return (getNodeTimestamp(a) - getNodeTimestamp(b)) || nameCompare();
            default:
                return nameCompare();
        }
    });
}

function filterNodesByName(nodes, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter(node => node && typeof node.name === 'string' && node.name.toLowerCase().includes(q));
}

function updateExplorerCount(elementId, { shown, total, filtered, searching }) {
    const el = document.getElementById(elementId);
    if (!el) return;
    if (total === 0 && !filtered && !searching) {
        el.textContent = '';
        el.classList.add('hidden');
        return;
    }
    el.classList.remove('hidden');
    if (filtered) el.textContent = `${shown} of ${total} shown`;
    else if (searching) el.textContent = `${shown} result${shown === 1 ? '' : 's'}`;
    else el.textContent = `${shown} item${shown === 1 ? '' : 's'}`;
}

function formatExplorerFileSize(bytes) {
    if (window.LocalCastStorage && typeof window.LocalCastStorage.formatBytes === 'function') {
        return window.LocalCastStorage.formatBytes(bytes);
    }
    return `${Number(bytes) || 0} B`;
}

function getExplorerFileKind(name, mime) {
    const lower = String(name || '').toLowerCase();
    const type = String(mime || '').toLowerCase();
    if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/.test(lower)) return 'image';
    if (type.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi|m4v|ogv)$/.test(lower)) return 'video';
    if (type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/.test(lower)) return 'audio';
    if (type === 'application/pdf' || /\.pdf$/.test(lower)) return 'pdf';
    if (/\.(zip|rar|7z|tar|gz|bz2|xz|lcroom)$/.test(lower)) return 'archive';
    if (/\.(js|mjs|cjs|ts|tsx|jsx|py|json|html?|css|scss|sh|bat|ps1|c|cc|cpp|h|hpp|java|rs|go|rb|php|sql|xml|ya?ml|toml)$/.test(lower)) return 'code';
    if (/\.(md|markdown|txt|log|rtf|docx?|odt)$/.test(lower)) return 'doc';
    if (/\.(csv|tsv|xlsx?|ods)$/.test(lower)) return 'sheet';
    return 'file';
}

const EXPLORER_ICON_SHAPES = {
    image: '<rect x="3" y="4" width="18" height="16" rx="2"></rect><circle cx="8.5" cy="9.5" r="1.5"></circle><path d="M21 16l-5-5-9 9"></path>',
    video: '<rect x="2" y="4" width="20" height="16" rx="2"></rect><polygon points="10 9 15 12 10 15 10 9"></polygon>',
    audio: '<path d="M9 18V5l10-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="16" cy="16" r="3"></circle>',
    pdf: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline><line x1="8" y1="14" x2="16" y2="14"></line><line x1="8" y1="17.5" x2="13" y2="17.5"></line>',
    archive: '<path d="M21 8v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8"></path><rect x="2" y="4" width="20" height="4" rx="1"></rect><line x1="10" y1="12" x2="14" y2="12"></line>',
    code: '<polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline><line x1="14" y1="4" x2="10" y2="20"></line>',
    doc: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline><line x1="8" y1="13" x2="16" y2="13"></line><line x1="8" y1="17" x2="14" y2="17"></line>',
    sheet: '<rect x="3" y="4" width="18" height="17" rx="2"></rect><line x1="3" y1="10" x2="21" y2="10"></line><line x1="3" y1="15" x2="21" y2="15"></line><line x1="9" y1="4" x2="9" y2="21"></line>',
    file: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline>'
};

function getExplorerIconMarkup(child, safeThumb, lockBadgeHtml = '') {
    if (safeThumb) {
        return `<div class="item-thumbnail" style="background-image: url('${safeThumb}');"></div>`;
    }
    if (child.type === 'folder') {
        return `<svg class="item-icon folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>${lockBadgeHtml}</svg>`;
    }
    const kind = getExplorerFileKind(child.name, child.mime);
    return `<svg class="item-icon file-icon type-${kind}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${EXPLORER_ICON_SHAPES[kind] || EXPLORER_ICON_SHAPES.file}</svg>`;
}

function getExplorerMetaHtml(child) {
    if (child && child.type === 'folder') {
        const children = Array.isArray(child.children) ? child.children : [];
        const showHidden = typeof hostRevealDeadDrops !== 'undefined' && hostRevealDeadDrops;
        const count = children.filter(c => c && (!isNodeConcealed(c) || showHidden)).length;
        return count > 0 ? `<div class="item-meta">${count} item${count === 1 ? '' : 's'}</div>` : '';
    }
    if (child && typeof child.size === 'number' && child.size > 0) {
        return `<div class="item-meta">${escapeHtml(formatExplorerFileSize(child.size))}</div>`;
    }
    return '';
}

function resetExplorerFilterState(isHostSide) {
    if (isHostSide) hostFilterQuery = '';
    else clientFilterQuery = '';
    const input = isHostSide ? hostFilterInput : clientFilterInput;
    if (input) input.value = '';
    const clearBtn = isHostSide ? hostFilterClear : clientFilterClear;
    if (clearBtn) clearBtn.classList.add('hidden');
}

function clearExplorerFilter(isHostSide, focusInput = false) {
    resetExplorerFilterState(isHostSide);
    const input = isHostSide ? hostFilterInput : clientFilterInput;
    if (input && focusInput) input.focus();
    if (isHostSide) {
        lastSelectedHostIndex = -1;
        renderHostExplorer();
    } else {
        lastSelectedClientIndex = -1;
        renderClientExplorer();
    }
}

function clearHostFilter(focusInput = false) {
    clearExplorerFilter(true, focusInput);
}

function clearClientFilter(focusInput = false) {
    clearExplorerFilter(false, focusInput);
}

hostSearch.addEventListener('input', (e) => { hostSearchQuery = e.target.value.toLowerCase(); lastSelectedHostIndex = -1; renderHostExplorer(); });
clientSearch.addEventListener('input', (e) => { clientSearchQuery = e.target.value.toLowerCase(); lastSelectedClientIndex = -1; renderClientExplorer(); });

// Per-folder quick filter (separate from the cross-folder search above).
const hostFilterInput = document.getElementById('host-filter');
const hostFilterClear = document.getElementById('host-filter-clear');
const clientFilterInput = document.getElementById('client-filter');
const clientFilterClear = document.getElementById('client-filter-clear');

function bindExplorerFilter({ input, clearBtn, isHostSide }) {
    if (input) {
        input.addEventListener('input', (e) => {
            if (isHostSide) hostFilterQuery = e.target.value.toLowerCase();
            else clientFilterQuery = e.target.value.toLowerCase();
            if (clearBtn) clearBtn.classList.toggle('hidden', !e.target.value);
            if (isHostSide) {
                lastSelectedHostIndex = -1;
                renderHostExplorer();
            } else {
                lastSelectedClientIndex = -1;
                renderClientExplorer();
            }
        });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && e.target.value) {
                e.preventDefault();
                e.stopPropagation();
                if (isHostSide) clearHostFilter(true);
                else clearClientFilter(true);
            }
        });
    }
    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            if (isHostSide) clearHostFilter(true);
            else clearClientFilter(true);
        });
    }
}

bindExplorerFilter({ input: hostFilterInput, clearBtn: hostFilterClear, isHostSide: true });
bindExplorerFilter({ input: clientFilterInput, clearBtn: clientFilterClear, isHostSide: false });

function syncExplorerChromeA11y() {
    if (btnSelectModeHost) btnSelectModeHost.setAttribute('aria-pressed', String(isSelectModeHost));
    if (btnSelectModeClient) btnSelectModeClient.setAttribute('aria-pressed', String(isSelectModeClient));
    if (btnViewToggleHost) btnViewToggleHost.setAttribute('aria-pressed', String(isListView));
    if (btnViewToggleClient) btnViewToggleClient.setAttribute('aria-pressed', String(isListView));
}

function navigateHostExplorer(node, { returnFocusId = null } = {}) {
    if (!node) return;
    if (vfs.currentDir !== node) resetExplorerFilterState(true);
    vfs.currentDir = node;
    lastSelectedHostIndex = -1;
    if (hostExplorerGrid) {
        if (returnFocusId) hostExplorerGrid.dataset.focusId = returnFocusId;
        hostExplorerGrid.dataset.focusPending = '1';
    }
    renderHostExplorer();
}

function renderHostExplorer() {
    renderGuidedSendFiles();
    const hadGridFocus = !!hostExplorerGrid && hostExplorerGrid.contains(document.activeElement);
    const shouldRestoreFocus = hadGridFocus || (!!hostExplorerGrid && hostExplorerGrid.dataset.focusPending === '1');
    if (hostExplorerGrid) delete hostExplorerGrid.dataset.focusPending;
    if (hostExplorerGrid) hostExplorerGrid.classList.toggle('list-view', isListView);
    renderBreadcrumbs(vfs.currentDir, hostBreadcrumbs, (node, focusId) => {
        navigateHostExplorer(node, { returnFocusId: focusId });
    });
    
    hostExplorerGrid.innerHTML = '';
    let itemsToRender = (vfs.currentDir.children || []).filter(c => !c.isHidden || hostRevealDeadDrops);
    if (hostSearchQuery) {
        itemsToRender = [];
        searchVFS(vfs.root, hostSearchQuery, itemsToRender);
    }
    const totalHostItems = itemsToRender.length;
    itemsToRender = filterNodesByName(itemsToRender, hostFilterQuery);
    const hasHostQuery = !!(hostSearchQuery || hostFilterQuery);
    updateExplorerCount('host-item-count', {
        shown: itemsToRender.length,
        total: totalHostItems,
        filtered: !!hostFilterQuery,
        searching: !!hostSearchQuery
    });
    
    if (itemsToRender.length === 0) {
        if (hasHostQuery) {
            hostExplorerGrid.innerHTML = `<div class="explorer-empty-state"><p>No matching files found</p>${hostFilterQuery ? '<button type="button" class="custom-btn explorer-clear-empty-btn" id="host-clear-filter-empty">Clear folder filter</button>' : ''}</div>`;
            const clearEmptyBtn = document.getElementById('host-clear-filter-empty');
            if (clearEmptyBtn) clearEmptyBtn.addEventListener('click', () => clearHostFilter(true));
            if (shouldRestoreFocus) {
                const focusTarget = hostFilterQuery ? document.getElementById('host-filter') : document.getElementById('host-search');
                if (focusTarget) focusTarget.focus();
            }
            return;
        }
        hostExplorerGrid.innerHTML = `
            <div class="empty-drop-zone" id="empty-drop-zone">
                <div class="empty-drop-icon">
                    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="17 8 12 3 7 8"></polyline>
                        <line x1="12" y1="3" x2="12" y2="15"></line>
                    </svg>
                </div>
                <h3 class="empty-drop-title">DROP FILES OR FOLDERS ANYWHERE</h3>
                <p class="empty-drop-subtitle">Stream media, preview PDFs, share notes, or arm self-destructing files directly browser-to-browser with zero cloud uploads.</p>
                <div class="empty-drop-actions">
                    <button type="button" class="custom-btn empty-drop-btn" id="empty-btn-upload-files" style="border-color: var(--neon-blue); color: var(--neon-blue);">📁 Upload Files</button>
                    <button type="button" class="custom-btn empty-drop-btn" id="empty-btn-upload-folder" style="border-color: var(--neon-purple); color: var(--neon-purple);">📂 Upload Folder</button>
                    <button type="button" class="custom-btn empty-drop-btn" id="empty-btn-join-room" style="border-color: var(--neon-green); color: var(--neon-green);">🔗 Join Room</button>
                    <button type="button" class="custom-btn empty-drop-btn" id="empty-btn-load-lcroom" style="border-color: rgba(255,255,255,0.28); color: var(--text-main);">📦 Load .lcroom</button>
                </div>
            </div>`;
        const eUpFiles = document.getElementById('empty-btn-upload-files');
        const eUpFolder = document.getElementById('empty-btn-upload-folder');
        const eJoin = document.getElementById('empty-btn-join-room');
        const eLoad = document.getElementById('empty-btn-load-lcroom');
        if (eUpFiles && fileInput) eUpFiles.addEventListener('click', () => fileInput.click());
        if (eUpFolder && folderInput) eUpFolder.addEventListener('click', () => folderInput.click());
        if (eJoin) eJoin.addEventListener('click', () => { if (typeof openJoinRoomModal === 'function') openJoinRoomModal(); });
        if (eLoad) eLoad.addEventListener('click', () => {
            const inp = document.getElementById('lcroom-import-input');
            if (inp) inp.click();
        });
        if (shouldRestoreFocus) focusExplorerFallback(hostExplorerGrid, hostBreadcrumbs);
        return;
    }

    if (sortSelectHost) {
        itemsToRender = sortNodes(itemsToRender, sortSelectHost.value);
    }
    
    itemsToRender.forEach(child => {
        const item = document.createElement('div');
        item.className = `file-item ${child.type}`;
        item.setAttribute('data-id', child.id);
        
        const safeId = escapeHtml(child.id);
        const safeName = escapeHtml(child.name);
        const safeThumb = sanitizeThumbnailUrl(child.thumbnail);
        const isFolderSecured = child.type === 'folder' && !!(child.isLocked || child.password || child.isVault || child.isNuclear);
        const isFolderUnlocked = isFolderSecured && (!!unlockedVaults[child.id] || nuclearUnlocked.has(child.id));
        let hostLockBadge = '';
        if (isFolderSecured) {
            hostLockBadge = isFolderUnlocked
                ? '<rect x="15" y="15" width="8" height="8" fill="var(--bg-card)" stroke="none"></rect><rect x="16" y="18" width="6" height="4" rx="1" fill="var(--neon-green)" stroke="var(--neon-green)"></rect><path d="M17 16a2 2 0 0 1 4 0v0" stroke="var(--neon-green)"></path>'
                : '<rect x="15" y="15" width="8" height="8" fill="var(--bg-card)" stroke="none"></rect><rect x="16" y="18" width="6" height="4" rx="1" fill="var(--neon-red)" stroke="var(--neon-red)"></rect><path d="M17 18V16a2 2 0 0 1 4 0v2" stroke="var(--neon-red)"></path>';
        }
        const icon = getExplorerIconMarkup(child, safeThumb, hostLockBadge);
        const metaHtml = getExplorerMetaHtml(child);
            
        const isBurnArmed = !!(child.isBurn || child.burnMaxDownloads || child.burnExpiresAt);
        if (isBurnArmed) item.classList.add('burn-armed');
        const burnIcon = isBurnArmed ? '🔥 ' : '';
        const nuclearIcon = child.isNuclear ? '☢️ ' : '';
        const burnBadgeHtml = renderBurnBadgeHtml(child);
        const checkboxHtml = `<div class="item-select-checkbox" data-id="${safeId}" title="Select"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="20 6 9 17 4 12"></polyline></svg></div>`;
        const progressHtml = `<div class="item-progress-track hidden" id="item-prog-track-${safeId}"><div class="item-progress-fill" id="item-prog-fill-${safeId}"></div></div><span class="item-progress-text hidden" id="item-prog-text-${safeId}">0%</span>`;
        item.innerHTML = `${checkboxHtml}${icon}<div class="item-name" title="${safeName}">${burnIcon}${nuclearIcon}${safeName}</div>${metaHtml}${burnBadgeHtml}${progressHtml}`;
        item.draggable = true;
        
        if (child.isHoneyPot) {
            item.style.borderColor = '#ff00ff';
            item.style.boxShadow = '0 0 10px #ff00ff';
        }
        if (child.isHidden) {
            item.style.opacity = '0.5';
            item.style.boxShadow = '0 0 10px var(--neon-purple)';
        }
        
        if (selectedNodes.has(child.id)) item.classList.add('selected');

        const chk = item.querySelector('.item-select-checkbox');
        if (chk) {
            chk.addEventListener('click', (e) => {
                e.stopPropagation();
                if (selectedNodes.has(child.id)) {
                    selectedNodes.delete(child.id);
                    item.classList.remove('selected');
                } else {
                    selectedNodes.add(child.id);
                    item.classList.add('selected');
                }
                lastSelectedHostIndex = itemsToRender.indexOf(child);
                updateBatchBar();
            });
        }
        
        item.addEventListener('click', (e) => {
            const curIdx = itemsToRender.indexOf(child);
            if (isSelectModeHost) {
                if (selectedNodes.has(child.id)) {
                    selectedNodes.delete(child.id);
                    item.classList.remove('selected');
                } else {
                    selectedNodes.add(child.id);
                    item.classList.add('selected');
                }
                lastSelectedHostIndex = curIdx;
                updateBatchBar();
                return;
            }

            if (e.shiftKey && lastSelectedHostIndex !== -1 && itemsToRender.length > 0) {
                const start = Math.max(0, Math.min(lastSelectedHostIndex, curIdx));
                const end = Math.min(itemsToRender.length - 1, Math.max(lastSelectedHostIndex, curIdx));
                for (let i = start; i <= end; i++) {
                    if (itemsToRender[i]) selectedNodes.add(itemsToRender[i].id);
                }
                const domItems = hostExplorerGrid.querySelectorAll('.file-item');
                domItems.forEach((el, idx) => {
                    if (idx >= start && idx <= end) el.classList.add('selected');
                });
                updateBatchBar();
            } else if (e.metaKey || e.ctrlKey) {
                if (selectedNodes.has(child.id)) {
                    selectedNodes.delete(child.id);
                    item.classList.remove('selected');
                } else {
                    selectedNodes.add(child.id);
                    item.classList.add('selected');
                }
                lastSelectedHostIndex = curIdx;
                updateBatchBar();
            } else {
                selectedNodes.clear();
                document.querySelectorAll('#host-file-grid .file-item.selected').forEach(el => el.classList.remove('selected'));
                selectedNodes.add(child.id);
                item.classList.add('selected');
                lastSelectedHostIndex = curIdx;
                updateBatchBar();
            }
        });
        
        item.addEventListener('dragstart', (e) => {
            if (!selectedNodes.has(child.id)) {
                selectedNodes.clear();
                document.querySelectorAll('#host-file-grid .file-item.selected').forEach(el => el.classList.remove('selected'));
                selectedNodes.add(child.id);
                item.classList.add('selected');
                updateBatchBar();
            }
            e.dataTransfer.setData('application/json', JSON.stringify(Array.from(selectedNodes)));
            e.dataTransfer.effectAllowed = 'move';
        });
        
        if (child.type === 'folder') {
            item.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer) e.dataTransfer.dropEffect = hasFilesTransfer(e) ? 'copy' : 'move';
                item.style.borderColor = 'var(--neon-blue)';
            });
            item.addEventListener('dragleave', () => {
                item.style.borderColor = child.isHoneyPot ? '#ff00ff' : 'transparent';
            });
            item.addEventListener('drop', async (e) => {
                item.style.borderColor = child.isHoneyPot ? '#ff00ff' : 'transparent';
                if (hasFilesTransfer(e)) {
                    dragCounter = 0;
                    if (dragOverlay) dragOverlay.classList.add('hidden');
                    return; // Allow external file drop to bubble to document drop handler
                }
                e.preventDefault();
                e.stopPropagation();
                try {
                    const ids = JSON.parse(e.dataTransfer.getData('application/json'));
                    let moved = false;
                    for (const id of ids) {
                        if (id !== child.id && await moveNode(id, child.id, false)) moved = true;
                    }
                    if (moved) {
                        selectedNodes.clear();
                        saveVFSToDB();
                        renderHostExplorer();
                        broadcastTree();
                    }
                } catch(err) {
                    // Fallback
                    const draggedId = e.dataTransfer.getData('text/plain');
                    if (draggedId && draggedId !== child.id) await moveNode(draggedId, child.id);
                }
            });
            
            item.addEventListener('dblclick', () => {
                if (child.isNuclear && !unlockedVaults[child.id] && !nuclearUnlocked.has(child.id)) {
                    openNuclearModal(child);
                } else if ((child.isVault || child.isLocked) && child.password && !unlockedVaults[child.id]) {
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
                        if (child.password && pass !== child.password && pass.trim() !== child.password) {
                            return await cyberAlert("Incorrect password. Access denied.", "ACCESS DENIED", true);
                        }
                        handleCloseUnlock();
                        unlockedVaults[child.id] = (pass === child.password) ? pass : pass.trim();
                        navigateHostExplorer(child);
                        broadcastTree();
                    };
                    window._activeHostVaultUnlock = handleUnlock;
                    window._activeHostVaultUnlockClose = handleCloseUnlock;
                    btnConfirmVaultPassword.addEventListener('click', handleUnlock);
                    btnCloseVaultModal.addEventListener('click', handleCloseUnlock);
                } else {
                    navigateHostExplorer(child);
                }
            });
        } else {
            item.addEventListener('dblclick', () => {
                if (typeof openHostFilePreview === 'function') openHostFilePreview(child);
            });
        }
        
        item.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            openItemMenu(child, true, { x: e.clientX, y: e.clientY, returnFocusEl: item });
        });
        
        const wrap = document.createElement('div');
        wrap.className = 'file-item-wrap';
        wrap.appendChild(item);
        enhanceExplorerItem(item, child, {
            grid: hostExplorerGrid,
            isHostSide: true,
            wrap,
            activate: () => item.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
        });

        hostExplorerGrid.appendChild(wrap);
    });

    restoreExplorerTabStop(hostExplorerGrid, shouldRestoreFocus, hostBreadcrumbs);
}

function renderBreadcrumbs(currentDir, container, onClick) {
    container.innerHTML = '';
    
    // Add "UP" button if not in root folder
    if (currentDir && currentDir.parent) {
        const upBtn = document.createElement('button');
        upBtn.className = 'crumb-up-btn';
        upBtn.title = `Go up to ${currentDir.parent.name || 'Parent Folder'}`;
        upBtn.innerHTML = `
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5">
                <polyline points="15 18 9 12 15 6"></polyline>
            </svg>
            <span>UP</span>
        `;
        upBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick(currentDir.parent, currentDir.id);
        });
        container.appendChild(upBtn);
    }

    const path = [];
    let curr = currentDir;
    while(curr) {
        path.unshift(curr);
        curr = curr.parent;
    }
    
    path.forEach((node, idx) => {
        const isCurrentCrumb = idx === path.length - 1;
        const crumb = document.createElement(isCurrentCrumb ? 'span' : 'button');
        crumb.className = 'crumb' + (isCurrentCrumb ? ' crumb-current' : '');
        crumb.dataset.id = node.id;
        crumb.textContent = (idx === 0 ? '/ ' : ' / ') + node.name;
        if (isCurrentCrumb) {
            crumb.tabIndex = -1;
            crumb.setAttribute('aria-current', 'location');
        } else {
            crumb.type = 'button';
            crumb.addEventListener('click', () => onClick(node));
        }
        
        crumb.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = hasFilesTransfer(e) ? 'copy' : 'move';
            crumb.style.color = '#fff';
            crumb.style.textShadow = '0 0 8px var(--neon-blue)';
        });
        crumb.addEventListener('dragleave', () => {
            crumb.style.color = '';
            crumb.style.textShadow = '';
        });
        crumb.addEventListener('drop', async (e) => {
            crumb.style.color = '';
            crumb.style.textShadow = '';
            if (hasFilesTransfer(e)) {
                dragCounter = 0;
                if (dragOverlay) dragOverlay.classList.add('hidden');
                return; // Bubble external file drops to global drop handler
            }
            e.preventDefault();
            e.stopPropagation();
            if (isHost) {
                try {
                    const ids = JSON.parse(e.dataTransfer.getData('application/json'));
                    let moved = false;
                    for (const id of ids) {
                        if (id !== node.id && await moveNode(id, node.id, false)) moved = true;
                    }
                    if (moved) {
                        selectedNodes.clear();
                        saveVFSToDB();
                        renderHostExplorer();
                        broadcastTree();
                    }
                } catch(err) {
                    const draggedId = e.dataTransfer.getData('text/plain');
                    if (draggedId && draggedId !== node.id) await moveNode(draggedId, node.id);
                }
            } else if (hostConnection && hostConnection.open) {
                if (!myPermissions || (!myPermissions.delete && !myPermissions.edit)) return;
                try {
                    const ids = JSON.parse(e.dataTransfer.getData('application/json'));
                    if (Array.isArray(ids)) {
                        ids.forEach(id => {
                            if (id !== node.id) hostConnection.send({ type: 'CLIENT_MOVE_NODE', id, targetFolderId: node.id });
                        });
                        clientSelectedNodes.clear();
                        updateBatchBar();
                        return;
                    }
                } catch(err) {}
                const draggedId = e.dataTransfer.getData('text/plain');
                if (draggedId && draggedId !== node.id) {
                    hostConnection.send({ type: 'CLIENT_MOVE_NODE', id: draggedId, targetFolderId: node.id });
                }
            }
        });
        
        container.appendChild(crumb);
    });
}

function navigateClientExplorer(node, { returnFocusId = null } = {}) {
    if (!node) return;
    if (clientCurrentDir !== node) resetExplorerFilterState(false);
    clientCurrentDir = node;
    lastSelectedClientIndex = -1;
    if (clientExplorerGrid) {
        if (returnFocusId) clientExplorerGrid.dataset.focusId = returnFocusId;
        clientExplorerGrid.dataset.focusPending = '1';
    }
    renderClientExplorer();
}

function renderClientExplorer() {
    renderGuidedGuestFiles();
    if (!clientCurrentDir) return;
    const hadGridFocus = !!clientExplorerGrid && clientExplorerGrid.contains(document.activeElement);
    const shouldRestoreFocus = hadGridFocus || (!!clientExplorerGrid && clientExplorerGrid.dataset.focusPending === '1');
    if (clientExplorerGrid) delete clientExplorerGrid.dataset.focusPending;
    if (clientExplorerGrid) clientExplorerGrid.classList.toggle('list-view', isListView);
    
    renderBreadcrumbs(clientCurrentDir, clientBreadcrumbs, (node, focusId) => {
        navigateClientExplorer(node, { returnFocusId: focusId });
    });
    
    clientExplorerGrid.innerHTML = '';
    let itemsToRender = clientCurrentDir.children || [];
    if (clientSearchQuery) {
        itemsToRender = [];
        searchVFS(clientVFS, clientSearchQuery, itemsToRender);
    }
    const totalClientItems = itemsToRender.length;
    itemsToRender = filterNodesByName(itemsToRender, clientFilterQuery);
    const hasClientQuery = !!(clientSearchQuery || clientFilterQuery);
    updateExplorerCount('client-item-count', {
        shown: itemsToRender.length,
        total: totalClientItems,
        filtered: !!clientFilterQuery,
        searching: !!clientSearchQuery
    });
    
    if (itemsToRender.length === 0) {
        if (hasClientQuery) {
            clientExplorerGrid.innerHTML = `<div class="explorer-empty-state"><p>No matching files found</p>${clientFilterQuery ? '<button type="button" class="custom-btn explorer-clear-empty-btn" id="client-clear-filter-empty">Clear folder filter</button>' : ''}</div>`;
            const clearEmptyBtn = document.getElementById('client-clear-filter-empty');
            if (clearEmptyBtn) clearEmptyBtn.addEventListener('click', () => clearClientFilter(true));
            if (shouldRestoreFocus) {
                const focusTarget = clientFilterQuery ? document.getElementById('client-filter') : document.getElementById('client-search');
                if (focusTarget) focusTarget.focus();
            }
            return;
        }
        clientExplorerGrid.innerHTML = `<p style="color: var(--text-muted); padding: 1rem;">Folder is empty</p>`;
        if (shouldRestoreFocus) {
            focusExplorerFallback(clientExplorerGrid, clientBreadcrumbs);
        }
        return;
    }
    
    if (sortSelectClient) {
        itemsToRender = sortNodes(itemsToRender, sortSelectClient.value);
    }
    
    itemsToRender.forEach(child => {
        const item = document.createElement('div');
        item.className = `file-item ${child.type}`;
        item.setAttribute('data-id', child.id);
        
        const safeId = escapeHtml(child.id);
        const safeName = escapeHtml(child.name);
        const safeThumb = sanitizeThumbnailUrl(child.thumbnail);
        const isFolderSecured = child.type === 'folder' && (child.isLocked || child.isVault || child.isNuclear || child.password || child.isSecured);
        const isFolderUnlocked = isFolderSecured && !!child.isUnlocked;
        const isFolderLocked = isFolderSecured && !isFolderUnlocked;

        let folderLockBadge = '';
        if (isFolderLocked) {
            folderLockBadge = '<rect x="15" y="15" width="8" height="8" fill="var(--bg-card)" stroke="none"></rect><rect x="16" y="18" width="6" height="4" rx="1" fill="var(--neon-red)" stroke="var(--neon-red)"></rect><path d="M17 18V16a2 2 0 0 1 4 0v2" stroke="var(--neon-red)"></path>';
        } else if (isFolderUnlocked) {
            folderLockBadge = '<rect x="15" y="15" width="8" height="8" fill="var(--bg-card)" stroke="none"></rect><rect x="16" y="18" width="6" height="4" rx="1" fill="var(--neon-green)" stroke="var(--neon-green)"></rect><path d="M17 16a2 2 0 0 1 4 0v0" stroke="var(--neon-green)"></path>';
        }

        const icon = getExplorerIconMarkup(child, safeThumb, folderLockBadge);
        const metaHtml = getExplorerMetaHtml(child);
        const isBurnArmed = !!(child.isBurn || child.burnMaxDownloads || child.burnExpiresAt);
        if (isBurnArmed) item.classList.add('burn-armed');
        const burnIcon = isBurnArmed ? '🔥 ' : '';
        const nuclearIcon = child.isNuclear ? '☢️ ' : '';
        const burnBadgeHtml = renderBurnBadgeHtml(child);
        const checkboxHtml = `<div class="item-select-checkbox" data-id="${safeId}" title="Select"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="20 6 9 17 4 12"></polyline></svg></div>`;
        const progressHtml = `<div class="item-progress-track hidden" id="item-prog-track-${safeId}"><div class="item-progress-fill" id="item-prog-fill-${safeId}"></div></div><span class="item-progress-text hidden" id="item-prog-text-${safeId}">0%</span>`;
        item.innerHTML = `${checkboxHtml}${icon}<div class="item-name" title="${safeName}">${burnIcon}${nuclearIcon}${safeName}</div>${metaHtml}${burnBadgeHtml}${progressHtml}`;
        item.draggable = true;

        if (clientSelectedNodes.has(child.id)) item.classList.add('selected');

        const chk = item.querySelector('.item-select-checkbox');
        if (chk) {
            chk.addEventListener('click', (e) => {
                e.stopPropagation();
                if (clientSelectedNodes.has(child.id)) {
                    clientSelectedNodes.delete(child.id);
                    item.classList.remove('selected');
                } else {
                    clientSelectedNodes.add(child.id);
                    item.classList.add('selected');
                }
                lastSelectedClientIndex = itemsToRender.indexOf(child);
                updateBatchBar();
            });
        }
        
        item.addEventListener('dragstart', (e) => {
            if (!myPermissions || (!myPermissions.delete && !myPermissions.edit)) { e.preventDefault(); return; }
            if (!clientSelectedNodes.has(child.id)) {
                clientSelectedNodes.clear();
                document.querySelectorAll('#client-file-grid .file-item.selected').forEach(el => el.classList.remove('selected'));
                clientSelectedNodes.add(child.id);
                item.classList.add('selected');
                updateBatchBar();
            }
            e.dataTransfer.setData('application/json', JSON.stringify(Array.from(clientSelectedNodes)));
            e.dataTransfer.setData('text/plain', child.id);
            e.dataTransfer.effectAllowed = 'move';
        });

        if (child.type === 'folder') {
            item.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; item.style.background = 'rgba(255,255,255,0.1)'; });
            item.addEventListener('dragleave', () => item.style.background = 'transparent');
            item.addEventListener('drop', (e) => {
                e.preventDefault();
                e.stopPropagation();
                item.style.background = 'transparent';
                if (!myPermissions || (!myPermissions.delete && !myPermissions.edit)) return;
                try {
                    const ids = JSON.parse(e.dataTransfer.getData('application/json'));
                    if (Array.isArray(ids) && hostConnection && hostConnection.open) {
                        ids.forEach(id => {
                            if (id !== child.id) {
                                hostConnection.send({ type: 'CLIENT_MOVE_NODE', id, targetFolderId: child.id });
                            }
                        });
                        clientSelectedNodes.clear();
                        updateBatchBar();
                        return;
                    }
                } catch(err) {}
                const nodeId = e.dataTransfer.getData('text/plain');
                if (nodeId && nodeId !== child.id && hostConnection && hostConnection.open) {
                    hostConnection.send({ type: 'CLIENT_MOVE_NODE', id: nodeId, targetFolderId: child.id });
                }
            });
        }
        
        item.addEventListener('click', (e) => {
            const curIdx = itemsToRender.indexOf(child);
            if (isSelectModeClient) {
                if (clientSelectedNodes.has(child.id)) {
                    clientSelectedNodes.delete(child.id);
                    item.classList.remove('selected');
                } else {
                    clientSelectedNodes.add(child.id);
                    item.classList.add('selected');
                }
                lastSelectedClientIndex = curIdx;
                updateBatchBar();
                return;
            }

            if (e.shiftKey && lastSelectedClientIndex !== -1 && itemsToRender.length > 0) {
                const start = Math.max(0, Math.min(lastSelectedClientIndex, curIdx));
                const end = Math.min(itemsToRender.length - 1, Math.max(lastSelectedClientIndex, curIdx));
                for (let i = start; i <= end; i++) {
                    if (itemsToRender[i]) clientSelectedNodes.add(itemsToRender[i].id);
                }
                const domItems = clientExplorerGrid.querySelectorAll('.file-item');
                domItems.forEach((el, idx) => {
                    if (idx >= start && idx <= end) el.classList.add('selected');
                });
                updateBatchBar();
                return;
            }

            if (e.metaKey || e.ctrlKey) {
                if (clientSelectedNodes.has(child.id)) {
                    clientSelectedNodes.delete(child.id);
                    item.classList.remove('selected');
                } else {
                    clientSelectedNodes.add(child.id);
                    item.classList.add('selected');
                }
                lastSelectedClientIndex = curIdx;
                updateBatchBar();
                return;
            }

            if (clientSelectedNodes.size > 0) {
                clientSelectedNodes.clear();
                document.querySelectorAll('#client-file-grid .file-item.selected').forEach(el => el.classList.remove('selected'));
                updateBatchBar();
            }
            if (child.type === 'folder') {
                if (child.isNuclear && !child.isUnlocked) {
                    openNuclearModal(child);
                } else if (child.isNativeRoot && !child.isUnlocked) {
                    openGuestNativeVaultOtpModal(child.id);
                } else if ((child.isVault || child.isLocked || child.hasPassword || child.password || child.isSecured) && !child.isUnlocked) {
                    activeAuthFolderId = child.id;
                    if (folderPasswordInput) folderPasswordInput.value = '';
                    if (folderPasswordError) folderPasswordError.classList.add('hidden');
                    if (folderPasswordModal) folderPasswordModal.classList.remove('hidden');
                    setTimeout(() => { if (folderPasswordInput) folderPasswordInput.focus(); }, 100);
                } else {
                    navigateClientExplorer(child);
                }
            } else {
                // Open Preview Modal
                activePreviewFileId = child.id;
                previewFilename.textContent = child.name;
                previewMeta.textContent = `${(child.size / 1024 / 1024).toFixed(2)} MB  •  ${child.mime || 'Unknown Type'}`;
                
                btnDownloadDirect.classList.add('hidden');
                btnDownloadDirect.style.display = "none";
                btnRequestFile.classList.remove("hidden");
                btnRequestFile.textContent = "DOWNLOAD FILE";

                const lowerName = child.name.toLowerCase();
                const isMedia = (child.mime && (child.mime.startsWith('video/') || child.mime.startsWith('audio/'))) || 
                                lowerName.endsWith('.mp4') || lowerName.endsWith('.webm') || lowerName.endsWith('.ogg') ||
                                lowerName.endsWith('.mp3') || lowerName.endsWith('.wav') || lowerName.endsWith('.m4a');

                if (btnStreamDirect) {
                    if (isMedia) {
                        btnStreamDirect.classList.remove('hidden');
                        btnStreamDirect.style.display = 'block';
                        btnStreamDirect.textContent = "⚡ STREAM MEDIA (TORRENT PLAYER)";
                        btnStreamDirect.onclick = () => {
                            startMediaStream(child.id, child.name, child.mime, child.size);
                        };
                    } else {
                        btnStreamDirect.classList.add('hidden');
                        btnStreamDirect.style.display = 'none';
                    }
                }

                const previewIconEl = document.getElementById("preview-icon");
                const safeThumb = sanitizeThumbnailUrl(child.thumbnail);
                if (safeThumb) {
                    previewIconEl.innerHTML = `<div style="width: 100px; height: 100px; margin: 0 auto; background-image: url('${safeThumb}'); background-size: cover; background-position: center; border-radius: 8px; border: 1px solid var(--border-color); box-shadow: 0 4px 16px rgba(0,0,0,0.5);"></div>`;
                } else {
                    previewIconEl.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 80px; height: 80px; color: var(--neon-blue);"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>`;
                }
                
                previewModal.classList.remove('hidden');
            }
        });

        item.addEventListener('dblclick', () => {
            if (child.type === 'file') {
                const lowerName = child.name.toLowerCase();
                const isMedia = (child.mime && (child.mime.startsWith('video/') || child.mime.startsWith('audio/'))) || 
                                lowerName.endsWith('.mp4') || lowerName.endsWith('.webm') || lowerName.endsWith('.ogg') ||
                                lowerName.endsWith('.mp3') || lowerName.endsWith('.wav') || lowerName.endsWith('.m4a');
                if (isMedia) {
                    activePreviewFileId = null;
                    startMediaStream(child.id, child.name, child.mime, child.size);
                }
            }
        });
        item.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            openItemMenu(child, false, { x: e.clientX, y: e.clientY, returnFocusEl: item });
        });
        
        if (child.type === 'file' && typeof getCachedTransferMeta === 'function') {
            getCachedTransferMeta(child.id).then(meta => {
                if (meta && meta.receivedIndices && meta.receivedIndices.length > 0 && meta.receivedIndices.length < meta.totalChunks) {
                    const pct = Math.floor((meta.receivedIndices.length / meta.totalChunks) * 100);
                    const badge = document.createElement('div');
                    badge.className = 'badge-resumable';
                    badge.innerHTML = `⚡ RESUME (${pct}%)`;
                    badge.title = `Transfer paused at ${pct}%. Click to resume download.`;
                    badge.addEventListener('click', (e) => {
                        e.stopPropagation();
                        startSwarmDownload(child.id);
                    });
                    item.appendChild(badge);
                }
            }).catch(() => {});
        }

        const wrap = document.createElement('div');
        wrap.className = 'file-item-wrap';
        wrap.appendChild(item);
        enhanceExplorerItem(item, child, {
            grid: clientExplorerGrid,
            isHostSide: false,
            wrap,
            activate: () => item.click()
        });

        clientExplorerGrid.appendChild(wrap);
    });

    restoreExplorerTabStop(clientExplorerGrid, shouldRestoreFocus, clientBreadcrumbs);
}

function formatA11ySize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} bytes`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} kilobytes`;
    if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} megabytes`;
    return `${(n / 1024 / 1024 / 1024).toFixed(1)} gigabytes`;
}

function getExplorerItems(grid) {
    if (!grid) return [];
    return Array.from(grid.querySelectorAll('.file-item'));
}

function setRovingTabStop(grid, item) {
    if (!grid) return;
    getExplorerItems(grid).forEach(el => {
        const isStop = el === item;
        el.tabIndex = isStop ? 0 : -1;
        const actions = el.parentElement ? el.parentElement.querySelector('.item-actions') : null;
        if (actions) actions.tabIndex = isStop ? 0 : -1;
    });
    if (item && item.dataset && item.dataset.id) grid.dataset.focusId = item.dataset.id;
}

function focusExplorerFallback(grid, breadcrumbs) {
    const gridAction = grid ? grid.querySelector('.empty-drop-actions button') : null;
    const crumbAction = breadcrumbs ? (breadcrumbs.querySelector('.crumb-up-btn') || breadcrumbs.querySelector('.crumb')) : null;
    const target = gridAction || crumbAction;
    if (target) target.focus({ preventScroll: true });
}

function restoreExplorerTabStop(grid, focusGrid, breadcrumbs = null) {
    const items = getExplorerItems(grid);
    if (!items.length) {
        if (focusGrid) focusExplorerFallback(grid, breadcrumbs);
        return;
    }
    const remembered = grid.dataset ? grid.dataset.focusId : null;
    const target = (remembered && items.find(el => el.dataset.id === remembered)) || items[0];
    setRovingTabStop(grid, target);
    if (focusGrid) target.focus({ preventScroll: false });
}

function moveExplorerFocus(grid, current, key) {
    const items = getExplorerItems(grid);
    const idx = items.indexOf(current);
    if (idx === -1) return;
    let columns = 1;
    if (!grid.classList.contains('list-view') && window.getComputedStyle) {
        const template = window.getComputedStyle(grid).gridTemplateColumns || '';
        const count = template.split(' ').filter(Boolean).length;
        if (count > 0) columns = count;
    }
    let next = idx;
    if (key === 'ArrowRight') next = Math.min(items.length - 1, idx + 1);
    else if (key === 'ArrowLeft') next = Math.max(0, idx - 1);
    else if (key === 'ArrowDown') next = Math.min(items.length - 1, idx + columns);
    else if (key === 'ArrowUp') next = Math.max(0, idx - columns);
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = items.length - 1;
    if (next !== idx) {
        setRovingTabStop(grid, items[next]);
        items[next].focus();
    }
}

function enhanceExplorerItem(item, child, { grid, isHostSide, activate, wrap }) {
    const isFolder = child.type === 'folder';
    const labelParts = [isFolder ? 'Folder' : 'File', child.name];
    if (!isFolder && typeof child.size === 'number' && child.size > 0) {
        labelParts.push(formatA11ySize(child.size));
    }
    if (isFolder) {
        const secured = !!(child.isLocked || child.password || child.isVault || child.isNuclear || (!isHostSide && child.isSecured));
        if (secured) {
            const unlocked = isHostSide
                ? (!!unlockedVaults[child.id] || nuclearUnlocked.has(child.id))
                : !!child.isUnlocked;
            labelParts.push(unlocked ? 'unlocked' : 'locked');
        }
    }
    if (child.isHidden) labelParts.push('dead drop');
    if (child.isBurn || child.burnMaxDownloads || child.burnExpiresAt) labelParts.push('self-destruct armed');
    item.setAttribute('role', 'button');
    item.setAttribute('aria-pressed', item.classList.contains('selected') ? 'true' : 'false');
    item.setAttribute('aria-label', labelParts.join(', '));
    item.tabIndex = -1;

    const actions = document.createElement('button');
    actions.type = 'button';
    actions.className = 'item-actions';
    actions.tabIndex = -1;
    actions.setAttribute('aria-haspopup', 'menu');
    actions.setAttribute('aria-expanded', 'false');
    actions.setAttribute('aria-label', `Actions for ${child.name}`);
    actions.title = 'Actions';
    actions.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"></circle><circle cx="12" cy="12" r="1.8"></circle><circle cx="19" cy="12" r="1.8"></circle></svg>';
    actions.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openItemMenu(child, isHostSide, { anchorEl: actions });
    });
    wrap.appendChild(actions);

    item.addEventListener('focus', () => setRovingTabStop(grid, item));
    item.addEventListener('keydown', (e) => {
        if (e.target !== item) return; // the action button handles its own keys
        if (e.key === 'Enter') {
            e.preventDefault();
            activate();
        } else if (e.key === ' ' || e.key === 'Spacebar') {
            e.preventDefault();
            const checkbox = item.querySelector('.item-select-checkbox');
            if (checkbox) checkbox.click();
            else item.click();
        } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            openItemMenu(child, isHostSide, { anchorEl: actions, returnFocusEl: item });
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
            e.preventDefault();
            moveExplorerFocus(grid, item, e.key);
        }
    });
}

function syncExplorerSelectionState(grid) {
    if (!grid) return;
    grid.querySelectorAll('.file-item').forEach(el => {
        el.setAttribute('aria-pressed', el.classList.contains('selected') ? 'true' : 'false');
    });
}

function initExplorerA11y() {
    [[hostExplorerGrid, 'Files you are sharing'], [clientExplorerGrid, 'Files shared with you']].forEach(([grid, label]) => {
        if (!grid) return;
        grid.setAttribute('role', 'group');
        grid.setAttribute('aria-label', label);
        // Selection is driven by a `selected` class from many code paths; mirror it
        // into aria-pressed so assistive tech can read the current state.
        new MutationObserver(() => syncExplorerSelectionState(grid)).observe(grid, {
            subtree: true,
            attributes: true,
            attributeFilter: ['class']
        });
    });
}

// Guided send/receive presentation helpers (moved from app.js)
// Presentation only: actual room content, auth state, and transfer records remain the source of truth.
function guideText(id, text) {
    const el = document.getElementById(id);
    if (el && el.textContent !== text) el.textContent = text;
}

function renderGuidedSendFiles() {
    const folder = vfs.currentDir || vfs.root;
    const count = (folder.children || []).filter(item => !item.isHidden).length;
    guideText('guide-send-files', count
        ? `${count} ${count === 1 ? 'item' : 'items'} in the current folder.`
        : 'Choose files, a folder, or drag them here.');
}

function renderGuidedSendPeers() {
    const count = new Set(connections.filter(c => c.open && c.isAuthenticated).map(c => c.peer)).size;
    guideText('guide-send-peers', count
        ? `${count} ${count === 1 ? 'device' : 'devices'} joined. Wait for the recipient to finish.`
        : 'Waiting for someone to join the room.');
}

function renderGuidedGuestFiles() {
    if (!hostConnection || !hostConnection.open || !isClientAuthenticated) {
        guideText('guide-receive-files', 'Waiting for room access and the host’s file list.');
        return;
    }
    const count = clientCurrentDir?.children?.length || 0;
    if (!clientCurrentDir) {
        guideText('guide-receive-files', 'Joined. Waiting for the host’s file list.');
    } else {
        guideText('guide-receive-files', count
            ? `Joined. ${count} ${count === 1 ? 'item' : 'items'} listed in this folder.`
            : 'Joined. No items are listed in this folder yet.');
    }
}

function scheduleGuidedTransferProgress() {
    if (scheduleGuidedTransferProgress.frame) return;
    scheduleGuidedTransferProgress.frame = requestAnimationFrame(() => {
        scheduleGuidedTransferProgress.frame = 0;
        const side = isHost ? 'send' : 'receive';
        const box = document.getElementById(`guide-${side}-transfer`);
        const progress = document.getElementById(`guide-${side}-progress`);
        if (!box || !progress) return;
        // Do not reveal potentially private names after a guest loses room access.
        const list = (isHost || (hostConnection?.open && isClientAuthenticated))
            ? Object.values(activeTransfers).filter(tx => !String(tx.id).startsWith('local_') && tx.type === (isHost ? 'upload' : 'download')).reverse()
            : [];
        const terminal = new Set(['complete', 'failed', 'canceled']);
        const current = list.find(tx => !terminal.has(tx.state)) || list[0];
        box.hidden = !current;
        if (!current) {
            guideText(`guide-${side}-transfer-status`, '');
            progress.hidden = true;
            return;
        }
        const labels = {
            connecting: 'Connecting', sending: 'Sending', receiving: 'Receiving',
            verifying: 'Verifying file', decrypting: 'Unlocking file',
            awaiting_password: 'Password needed in the transfer panel',
            ready_to_save: 'Ready to save in the transfer panel',
            complete: isHost ? 'Send finished on this device' : 'File received by this browser',
            canceled: 'Transfer canceled', failed: 'Transfer failed'
        };
        guideText(`guide-${side}-transfer-status`,
            `${labels[current.state] || 'Transfer'}: ${current.name || 'file'}`);
        const hasBytes = ['sending', 'receiving'].includes(current.state) && current.totalSize > 0;
        progress.hidden = !hasBytes;
        if (hasBytes) progress.value = Math.min(100, Math.floor(current.bytes * 100 / current.totalSize));
    });
}

// Cross-folder search helper (moved from app.js)
function searchVFS(dir, query, results) {
    if (!dir || !Array.isArray(dir.children)) return;
    dir.children.forEach(c => {
        if (!c) return;
        if (isNodeConcealed(c) && !(isHost && hostRevealDeadDrops)) return;
        if (c.name && c.name.toLowerCase().includes(query)) results.push(c);
        if (c.type === 'folder') {
            const isFolderSecured = !!(c.isLocked || c.isVault || c.isNuclear || c.password || c.hasPassword || c.isSecured || c.isNativeRoot);
            const isFolderUnlocked = isHost
                ? (!!unlockedVaults[c.id] || nuclearUnlocked.has(c.id) || !!c.isNativeRoot)
                : !!(c.isUnlocked || (typeof clientUnlockedVaults !== 'undefined' && clientUnlockedVaults[c.id]) || clientNuclearUnlocked.has(c.id));
            if (!isFolderSecured || isFolderUnlocked) {
                searchVFS(c, query, results);
            }
        }
    });
}

// Explorer startup wiring (app.js previously called these after script load)
syncExplorerChromeA11y();
initExplorerA11y();
