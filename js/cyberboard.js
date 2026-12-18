// =========================================================================
// Local-Cast Module: P2P Collaborative CyberBoard (js/cyberboard.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// =========================================================================
// FEATURE 4: P2P COLLABORATIVE CYBERBOARD (KANBAN & DATA TABLES)
// =========================================================================

const cyberboardModal = document.getElementById('cyberboard-modal');
const btnCyberboardHeader = document.getElementById('btn-cyberboard-header');
const btnCyberboardHost = document.getElementById('btn-cyberboard-host');
const btnCyberboardClient = document.getElementById('btn-cyberboard-client');
const btnCloseCyberboard = document.getElementById('btn-close-cyberboard');
const btnCbViewKanban = document.getElementById('btn-cb-view-kanban');
const btnCbViewTable = document.getElementById('btn-cb-view-table');
const cbKanbanView = document.getElementById('cb-kanban-view');
const cbTableView = document.getElementById('cb-table-view');
const cbTableBody = document.getElementById('cb-table-body');
const cbSearchInput = document.getElementById('cb-search-input');
const btnCbNewCard = document.getElementById('btn-cb-new-card');
const btnCbExportJson = document.getElementById('btn-cb-export-json');
const btnCbExportCsv = document.getElementById('btn-cb-export-csv');
const btnCbImport = document.getElementById('btn-cb-import');
const cbImportInput = document.getElementById('cb-import-input');
const btnCbClear = document.getElementById('btn-cb-clear');
const cbStatsText = document.getElementById('cb-stats-text');

// CyberBoard Host Guest Access Controls
const cbHostControls = document.getElementById('cb-host-controls');
const btnCbPermissions = document.getElementById('btn-cb-permissions');
const cbPermCount = document.getElementById('cb-perm-count');
const cbPermissionsPopover = document.getElementById('cb-permissions-popover');
const btnCbAllowAll = document.getElementById('btn-cb-allow-all');
const btnCbRevokeAll = document.getElementById('btn-cb-revoke-all');
const cbGuestList = document.getElementById('cb-guest-list');

// Card Editor Modal Elements
const cbCardModal = document.getElementById('cb-card-modal');
const cbCardIdInput = document.getElementById('cb-card-id');
const cbCardTitleInput = document.getElementById('cb-card-title');
const cbCardDescInput = document.getElementById('cb-card-desc');
const cbCardColumnSelect = document.getElementById('cb-card-column');
const cbCardPrioritySelect = document.getElementById('cb-card-priority');
const cbCardAssigneeInput = document.getElementById('cb-card-assignee');
const cbCardTagsInput = document.getElementById('cb-card-tags');
const btnCbCardSave = document.getElementById('btn-cb-card-save');
const btnCbCardDelete = document.getElementById('btn-cb-card-delete');
const btnCbCardCancel = document.getElementById('btn-cb-card-cancel');

const CYBERBOARD_STORAGE_KEY = 'localcast_cyberboard_v2';
let cyberboardViewMode = 'kanban'; // 'kanban' | 'table'
let draggedCbCardId = null;

function getDefaultCyberboardCards() {
    return [];
}

let cyberboardState = {
    cards: getDefaultCyberboardCards(),
    rev: 1
};

function loadCyberboardState() {
    try {
        // Purge legacy v1 storage that contained test starter cards
        localStorage.removeItem('localcast_cyberboard_v1');
        const raw = localStorage.getItem(CYBERBOARD_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.cards)) {
                const legacyStarterIds = new Set(['cb_1', 'cb_2', 'cb_3', 'cb_4']);
                parsed.cards = parsed.cards.filter(c => c && !legacyStarterIds.has(c.id));
                cyberboardState = parsed;
            }
        }
    } catch (e) {
        console.warn('Failed to load CyberBoard state:', e);
    }
}
loadCyberboardState();

function saveCyberboardState() {
    if (typeof isHost !== 'undefined' && !isHost) return;
    try {
        localStorage.setItem(CYBERBOARD_STORAGE_KEY, JSON.stringify(cyberboardState));
    } catch (e) {}
}

function sendCyberboardFullSync(conn) {
    if (!conn || !conn.open) return;
    safeSend(conn, {
        type: 'CYBERBOARD_SYNC',
        cards: cyberboardState.cards,
        rev: cyberboardState.rev
    });
}

function broadcastCyberboardUpdate() {
    cyberboardState.rev = (cyberboardState.rev || 0) + 1;
    saveCyberboardState();
    const packet = {
        type: 'CYBERBOARD_UPDATE',
        cards: cyberboardState.cards,
        rev: cyberboardState.rev
    };
    if (isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated && c.permissions && c.permissions.cyberboard) {
                safeSend(c, packet);
            }
        });
    } else if (hostConnection && hostConnection.open) {
        safeSend(hostConnection, packet);
    }
}

function normalizeCyberboardCard(c, idx = 0) {
    if (!c || typeof c !== 'object') return null;
    const validCols = ['todo', 'inprogress', 'review', 'done'];
    const validPrios = ['HIGH', 'MED', 'LOW'];
    const col = String(c.column || 'todo').trim().toLowerCase();
    const prio = String(c.priority || 'MED').trim().toUpperCase();
    const rawTags = Array.isArray(c.tags) ? c.tags : (typeof c.tags === 'string' ? c.tags.split(/[,;]/) : []);
    return {
        id: String(c.id || ('cb_' + Date.now() + '_' + idx)),
        title: String(c.title || 'Untitled Task'),
        desc: String(c.desc || ''),
        column: validCols.includes(col) ? col : 'todo',
        priority: validPrios.includes(prio) ? prio : 'MED',
        assignee: String(c.assignee || ''),
        tags: rawTags.map(t => String(t).trim()).filter(Boolean),
        updatedAt: Number(c.updatedAt) || Date.now()
    };
}

function handleRemoteCyberboardUpdate(data) {
    if (!data || !Array.isArray(data.cards)) return;
    cyberboardState.cards = data.cards.map((c, i) => normalizeCyberboardCard(c, i)).filter(Boolean);
    cyberboardState.rev = data.rev || (cyberboardState.rev + 1);
    saveCyberboardState();
    renderCyberboard();
}

function renderCyberboard() {
    const query = (cbSearchInput ? cbSearchInput.value : '').trim().toLowerCase();
    const filtered = cyberboardState.cards.filter(card => {
        if (!query) return true;
        const hay = `${card.title || ''} ${card.desc || ''} ${card.assignee || ''} ${(card.tags || []).join(' ')} ${card.priority || ''}`.toLowerCase();
        return hay.includes(query);
    });

    const cols = ['todo', 'inprogress', 'review', 'done'];
    cols.forEach((col, colIdx) => {
        const container = document.getElementById(`cb-cards-${col}`);
        const countBadge = document.getElementById(`cb-count-${col}`);
        const colCards = filtered.filter(c => c.column === col);
        if (countBadge) countBadge.textContent = String(colCards.length);
        if (!container) return;
        container.innerHTML = '';

        if (colCards.length === 0) {
            const emptyEl = document.createElement('div');
            emptyEl.className = 'cb-empty-col';
            emptyEl.innerHTML = query
                ? `<span>No matching tasks</span>`
                : `<span>No tasks yet</span><small>Tap <b>+</b> to add task</small>`;
            if (!query) {
                emptyEl.addEventListener('click', () => openCbCardEditor(null, col));
            }
            container.appendChild(emptyEl);
            return;
        }

        colCards.forEach(card => {
            const cardEl = document.createElement('div');
            cardEl.className = 'cb-card';
            cardEl.draggable = true;
            cardEl.dataset.id = card.id;

            const rawPrio = String(card.priority || 'MED').trim().toUpperCase();
            const prio = ['HIGH', 'MED', 'LOW'].includes(rawPrio) ? rawPrio : 'MED';
            const tagsHtml = (card.tags || []).filter(Boolean).map(t => `<span class="cb-tag-chip">#${escapeHtmlSafe(t)}</span>`).join('');
            const assigneeHtml = card.assignee ? `<span class="cb-assignee-pill">${escapeHtmlSafe(card.assignee)}</span>` : '';
            const prevCol = colIdx > 0 ? cols[colIdx - 1] : null;
            const nextCol = colIdx < cols.length - 1 ? cols[colIdx + 1] : null;

            cardEl.innerHTML = `
                <div class="cb-card-top">
                    <span class="cb-priority-badge cb-priority-${prio}">${prio}</span>
                    ${assigneeHtml}
                </div>
                <div class="cb-card-title">${escapeHtmlSafe(card.title || 'Untitled Task')}</div>
                ${card.desc ? `<div class="cb-card-desc">${escapeHtmlSafe(card.desc)}</div>` : ''}
                <div class="cb-card-meta">
                    <div class="cb-card-tags-wrap">${tagsHtml}</div>
                    <div class="cb-card-move-btns">
                        ${prevCol ? `<button type="button" class="cb-step-btn cb-step-prev" title="Move to previous column">◀</button>` : ''}
                        ${nextCol ? `<button type="button" class="cb-step-btn cb-step-next" title="Move to next column">▶</button>` : ''}
                    </div>
                </div>
            `;

            const prevBtn = cardEl.querySelector('.cb-step-prev');
            const nextBtn = cardEl.querySelector('.cb-step-next');
            if (prevBtn && prevCol) {
                prevBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    card.column = prevCol;
                    card.updatedAt = Date.now();
                    renderCyberboard();
                    broadcastCyberboardUpdate();
                });
            }
            if (nextBtn && nextCol) {
                nextBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    card.column = nextCol;
                    card.updatedAt = Date.now();
                    renderCyberboard();
                    broadcastCyberboardUpdate();
                });
            }

            cardEl.addEventListener('dragstart', (e) => {
                draggedCbCardId = card.id;
                cardEl.classList.add('cb-card-dragging');
                if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', card.id);
                }
            });
            cardEl.addEventListener('dragend', () => {
                draggedCbCardId = null;
                cardEl.classList.remove('cb-card-dragging');
                document.querySelectorAll('.cb-column').forEach(c => c.classList.remove('cb-column-dragover'));
            });
            cardEl.addEventListener('click', () => openCbCardEditor(card.id));

            container.appendChild(cardEl);
        });
    });

    // Render Spreadsheet Table View
    if (cbTableBody) {
        cbTableBody.innerHTML = '';
        if (filtered.length === 0) {
            const emptyTr = document.createElement('tr');
            emptyTr.innerHTML = `<td colspan="7" class="cb-empty-table">${query ? 'No tasks match your filter.' : 'No tasks on the board yet — tap <b>+ NEW TASK</b> above to create one.'}</td>`;
            cbTableBody.appendChild(emptyTr);
        }
        filtered.forEach(card => {
            const tr = document.createElement('tr');
            const updatedStr = card.updatedAt ? new Date(card.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-';
            const tagsStr = (card.tags || []).join(', ');
            tr.innerHTML = `
                <td style="font-weight:700; color:#fff; cursor:pointer;" class="cb-table-title-cell">${escapeHtmlSafe(card.title || 'Untitled')}</td>
                <td>
                    <select class="custom-input cb-inline-status" style="padding:2px 6px; font-size:0.72rem; background:#0a0c14; color:#fff; width:auto; margin:0;">
                        <option value="todo" ${card.column === 'todo' ? 'selected' : ''}>📥 To Do</option>
                        <option value="inprogress" ${card.column === 'inprogress' ? 'selected' : ''}>⚡ In Progress</option>
                        <option value="review" ${card.column === 'review' ? 'selected' : ''}>🔍 Review</option>
                        <option value="done" ${card.column === 'done' ? 'selected' : ''}>✅ Done</option>
                    </select>
                </td>
                <td>
                    <select class="custom-input cb-inline-prio" style="padding:2px 6px; font-size:0.72rem; background:#0a0c14; color:#fff; width:auto; margin:0;">
                        <option value="HIGH" ${card.priority === 'HIGH' ? 'selected' : ''}>🔴 HIGH</option>
                        <option value="MED" ${(!card.priority || card.priority === 'MED') ? 'selected' : ''}>🟡 MED</option>
                        <option value="LOW" ${card.priority === 'LOW' ? 'selected' : ''}>🟢 LOW</option>
                    </select>
                </td>
                <td style="color:var(--neon-purple);">${escapeHtmlSafe(card.assignee || '-')}</td>
                <td style="color:var(--neon-blue);">${escapeHtmlSafe(tagsStr || '-')}</td>
                <td style="color:var(--text-muted);">${updatedStr}</td>
                <td style="text-align:right; white-space:nowrap;">
                    <button class="custom-btn cb-row-edit" style="padding:2px 8px; font-size:0.68rem; width:auto; border-color:var(--neon-blue); color:var(--neon-blue);">EDIT</button>
                    <button class="custom-btn cb-row-del" style="padding:2px 8px; font-size:0.68rem; width:auto; border-color:var(--neon-red); color:var(--neon-red); margin-left:4px;">✕</button>
                </td>
            `;

            const titleCell = tr.querySelector('.cb-table-title-cell');
            const editBtn = tr.querySelector('.cb-row-edit');
            const delBtn = tr.querySelector('.cb-row-del');
            const statusSelect = tr.querySelector('.cb-inline-status');
            const prioSelect = tr.querySelector('.cb-inline-prio');

            if (titleCell) titleCell.addEventListener('click', () => openCbCardEditor(card.id));
            if (editBtn) editBtn.addEventListener('click', () => openCbCardEditor(card.id));
            if (delBtn) {
                delBtn.addEventListener('click', () => {
                    cyberboardState.cards = cyberboardState.cards.filter(c => c.id !== card.id);
                    renderCyberboard();
                    broadcastCyberboardUpdate();
                });
            }
            if (statusSelect) {
                statusSelect.addEventListener('change', () => {
                    card.column = statusSelect.value;
                    card.updatedAt = Date.now();
                    renderCyberboard();
                    broadcastCyberboardUpdate();
                });
            }
            if (prioSelect) {
                prioSelect.addEventListener('change', () => {
                    card.priority = prioSelect.value;
                    card.updatedAt = Date.now();
                    renderCyberboard();
                    broadcastCyberboardUpdate();
                });
            }
            cbTableBody.appendChild(tr);
        });
    }

    if (cbStatsText) {
        const doneCount = cyberboardState.cards.filter(c => c.column === 'done').length;
        cbStatsText.textContent = `${cyberboardState.cards.length} Tasks Total • ${doneCount} Completed`;
    }
}

function escapeHtmlSafe(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function closeCyberboardModal(notifyGuests = true) {
    if (cyberboardModal) cyberboardModal.classList.add('hidden');
    if (cbPermissionsPopover) cbPermissionsPopover.classList.add('hidden');
    if (cbCardModal) cbCardModal.classList.add('hidden');
    if (notifyGuests && typeof isHost !== 'undefined' && isHost && Array.isArray(connections)) {
        connections.forEach(c => {
            if (c && c.open && c.isAuthenticated && c.permissions && c.permissions.cyberboard) {
                safeSend(c, { type: 'CYBERBOARD_CLOSED' });
            }
        });
    }
}

function openCyberboardModal() {
    if (!cyberboardModal) return;
    if (!isHost && (!myPermissions || !myPermissions.cyberboard)) {
        showToast("Host has not granted CyberBoard access.", "warning");
        return;
    }
    if (cbHostControls) cbHostControls.style.display = isHost ? 'inline-block' : 'none';
    if (btnCbClear) btnCbClear.style.display = isHost ? 'inline-block' : 'none';
    if (isHost) renderCbGuestList();
    else if (hostConnection && hostConnection.open) {
        safeSend(hostConnection, { type: 'CYBERBOARD_REQUEST_SYNC' });
    }
    renderCyberboard();
    cyberboardModal.classList.remove('hidden');
}

function openCbCardEditor(cardId = null, defaultCol = 'todo') {
    if (!cbCardModal) return;
    const existing = cardId ? cyberboardState.cards.find(c => c.id === cardId) : null;
    if (cbCardIdInput) cbCardIdInput.value = existing ? existing.id : '';
    if (cbCardTitleInput) cbCardTitleInput.value = existing ? (existing.title || '') : '';
    if (cbCardDescInput) cbCardDescInput.value = existing ? (existing.desc || '') : '';
    if (cbCardColumnSelect) cbCardColumnSelect.value = existing ? (existing.column || 'todo') : defaultCol;
    if (cbCardPrioritySelect) cbCardPrioritySelect.value = existing ? (existing.priority || 'MED') : 'MED';
    if (cbCardAssigneeInput) cbCardAssigneeInput.value = existing ? (existing.assignee || '') : '';
    if (cbCardTagsInput) cbCardTagsInput.value = existing && Array.isArray(existing.tags) ? existing.tags.join(', ') : '';
    if (btnCbCardDelete) btnCbCardDelete.classList.toggle('hidden', !existing);
    cbCardModal.classList.remove('hidden');
    setTimeout(() => { if (cbCardTitleInput) cbCardTitleInput.focus(); }, 60);
}

if (btnCbCardSave) {
    btnCbCardSave.addEventListener('click', () => {
        const title = (cbCardTitleInput ? cbCardTitleInput.value : '').trim();
        if (!title) {
            showToast('Please enter a task title.', 'warning');
            return;
        }
        const id = cbCardIdInput && cbCardIdInput.value ? cbCardIdInput.value : ('cb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
        const desc = (cbCardDescInput ? cbCardDescInput.value : '').trim();
        const column = cbCardColumnSelect ? cbCardColumnSelect.value : 'todo';
        const priority = cbCardPrioritySelect ? cbCardPrioritySelect.value : 'MED';
        const assignee = (cbCardAssigneeInput ? cbCardAssigneeInput.value : '').trim();
        const tags = (cbCardTagsInput ? cbCardTagsInput.value : '').split(',').map(s => s.trim()).filter(Boolean);

        const existingIdx = cyberboardState.cards.findIndex(c => c.id === id);
        const cardObj = { id, title, desc, column, priority, assignee, tags, updatedAt: Date.now() };
        if (existingIdx >= 0) {
            cyberboardState.cards[existingIdx] = cardObj;
        } else {
            cyberboardState.cards.push(cardObj);
        }
        if (cbCardModal) cbCardModal.classList.add('hidden');
        renderCyberboard();
        broadcastCyberboardUpdate();
    });
}

if (btnCbCardDelete) {
    btnCbCardDelete.addEventListener('click', () => {
        const id = cbCardIdInput ? cbCardIdInput.value : '';
        if (id) {
            cyberboardState.cards = cyberboardState.cards.filter(c => c.id !== id);
            if (cbCardModal) cbCardModal.classList.add('hidden');
            renderCyberboard();
            broadcastCyberboardUpdate();
        }
    });
}

if (btnCbCardCancel) {
    btnCbCardCancel.addEventListener('click', () => {
        if (cbCardModal) cbCardModal.classList.add('hidden');
    });
}

// Column drag & drop and quick '+' buttons
document.querySelectorAll('.cb-column').forEach(colEl => {
    const targetCol = colEl.getAttribute('data-col');
    colEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        colEl.classList.add('cb-column-dragover');
    });
    colEl.addEventListener('dragleave', () => {
        colEl.classList.remove('cb-column-dragover');
    });
    colEl.addEventListener('drop', (e) => {
        e.preventDefault();
        colEl.classList.remove('cb-column-dragover');
        const cardId = draggedCbCardId || (e.dataTransfer ? e.dataTransfer.getData('text/plain') : null);
        if (!cardId || !targetCol) return;
        const card = cyberboardState.cards.find(c => c.id === cardId);
        if (card && card.column !== targetCol) {
            card.column = targetCol;
            card.updatedAt = Date.now();
            renderCyberboard();
            broadcastCyberboardUpdate();
        }
    });
});

document.querySelectorAll('.cb-col-add-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const col = btn.getAttribute('data-col') || 'todo';
        openCbCardEditor(null, col);
    });
});

if (btnCyberboardHost) btnCyberboardHost.addEventListener('click', openCyberboardModal);
if (btnCyberboardHeader) btnCyberboardHeader.addEventListener('click', openCyberboardModal);
if (btnCyberboardClient) btnCyberboardClient.addEventListener('click', openCyberboardModal);
if (btnCloseCyberboard) {
    btnCloseCyberboard.addEventListener('click', closeCyberboardModal);
}
if (btnCbNewCard) {
    btnCbNewCard.addEventListener('click', () => openCbCardEditor(null, 'todo'));
}
if (cbSearchInput) {
    cbSearchInput.addEventListener('input', () => renderCyberboard());
}
if (btnCbViewKanban && btnCbViewTable) {
    btnCbViewKanban.addEventListener('click', () => {
        cyberboardViewMode = 'kanban';
        btnCbViewKanban.classList.add('active');
        btnCbViewTable.classList.remove('active');
        if (cbKanbanView) cbKanbanView.classList.remove('hidden');
        if (cbTableView) cbTableView.classList.add('hidden');
    });
    btnCbViewTable.addEventListener('click', () => {
        cyberboardViewMode = 'table';
        btnCbViewTable.classList.add('active');
        btnCbViewKanban.classList.remove('active');
        if (cbTableView) cbTableView.classList.remove('hidden');
        if (cbKanbanView) cbKanbanView.classList.add('hidden');
    });
}

// Export JSON & CSV and Import
if (btnCbExportJson) {
    btnCbExportJson.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(cyberboardState.cards, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `cyberboard_${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Exported CyberBoard as JSON!', 'success');
    });
}

if (btnCbExportCsv) {
    btnCbExportCsv.addEventListener('click', () => {
        const headers = ['id', 'title', 'desc', 'column', 'priority', 'assignee', 'tags', 'updatedAt'];
        const csvRows = [headers.join(',')];
        cyberboardState.cards.forEach(c => {
            const row = [
                c.id,
                `"${String(c.title || '').replace(/"/g, '""')}"`,
                `"${String(c.desc || '').replace(/"/g, '""')}"`,
                c.column || 'todo',
                c.priority || 'MED',
                `"${String(c.assignee || '').replace(/"/g, '""')}"`,
                `"${(c.tags || []).join(';')}"`,
                c.updatedAt || Date.now()
            ];
            csvRows.push(row.join(','));
        });
        const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `cyberboard_${Date.now()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Exported CyberBoard as CSV Spreadsheet!', 'success');
    });
}

if (btnCbImport && cbImportInput) {
    btnCbImport.addEventListener('click', () => cbImportInput.click());
    cbImportInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
            const text = await file.text();
            if (file.name.toLowerCase().endsWith('.json')) {
                const parsed = JSON.parse(text);
                if (Array.isArray(parsed)) {
                    cyberboardState.cards = parsed.map((c, i) => normalizeCyberboardCard(c, i)).filter(Boolean);
                    renderCyberboard();
                    broadcastCyberboardUpdate();
                    showToast(`Imported ${cyberboardState.cards.length} tasks from JSON!`, 'success');
                }
            } else {
                const parseCsvRow = (line) => {
                    const out = [];
                    let cur = '';
                    let inQuotes = false;
                    for (let i = 0; i < line.length; i++) {
                        const ch = line[i];
                        if (inQuotes) {
                            if (ch === '"' && line[i + 1] === '"') {
                                cur += '"';
                                i++;
                            } else if (ch === '"') {
                                inQuotes = false;
                            } else {
                                cur += ch;
                            }
                        } else {
                            if (ch === '"') {
                                inQuotes = true;
                            } else if (ch === ',') {
                                out.push(cur);
                                cur = '';
                            } else {
                                cur += ch;
                            }
                        }
                    }
                    out.push(cur);
                    return out;
                };
                const validCols = ['todo', 'inprogress', 'review', 'done'];
                const validPrios = ['HIGH', 'MED', 'LOW'];
                const lines = text.split(/\r?\n/).filter(l => l.trim());
                if (lines.length > 1) {
                    const imported = [];
                    for (let i = 1; i < lines.length; i++) {
                        const cols = parseCsvRow(lines[i]);
                        if (cols.length >= 2) {
                            const rawCol = (cols[3] || 'todo').trim().toLowerCase();
                            const rawPrio = (cols[4] || 'MED').trim().toUpperCase();
                            imported.push({
                                id: cols[0] || ('cb_' + Date.now() + '_' + i),
                                title: cols[1] || 'Untitled',
                                desc: cols[2] || '',
                                column: validCols.includes(rawCol) ? rawCol : 'todo',
                                priority: validPrios.includes(rawPrio) ? rawPrio : 'MED',
                                assignee: cols[5] || '',
                                tags: (cols[6] || '').split(';').map(s => s.trim()).filter(Boolean),
                                updatedAt: Date.now()
                            });
                        }
                    }
                    cyberboardState.cards = imported;
                    renderCyberboard();
                    broadcastCyberboardUpdate();
                    showToast(`Imported ${imported.length} tasks from CSV!`, 'success');
                }
            }
        } catch (err) {
            showToast('Import error: ' + err.message, 'error');
        }
        cbImportInput.value = '';
    });
}

if (btnCbClear) {
    btnCbClear.addEventListener('click', async () => {
        if (cyberboardState.cards.length === 0) {
            showToast('CyberBoard is already empty.', 'info');
            return;
        }
        const ok = await cyberConfirm('Clear all tasks from CyberBoard for all connected peers?', 'CLEAR CYBERBOARD');
        if (!ok) return;
        cyberboardState.cards = [];
        renderCyberboard();
        broadcastCyberboardUpdate();
        showToast('CyberBoard cleared.', 'info');
    });
}

// Host Guest Access Popover for CyberBoard
function renderCbGuestList() {
    if (!isHost || !cbGuestList) return;
    const authed = connections.filter(c => c.open && c.isAuthenticated);
    const allowedCount = authed.filter(c => c.permissions && c.permissions.cyberboard).length;
    if (cbPermCount) cbPermCount.textContent = `${allowedCount}/${authed.length}`;
    cbGuestList.innerHTML = '';
    if (authed.length === 0) {
        cbGuestList.innerHTML = `<div style="color:var(--text-muted); text-align:center; padding:8px;">No guests connected</div>`;
        return;
    }
    authed.forEach(conn => {
        if (!conn.permissions) conn.permissions = { upload: false, chat: true, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false };
        const name = (conn.profile && conn.profile.name) || conn.guestAlias || ('Guest_' + conn.peer.substring(0, 4));
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:4px 0;';
        row.innerHTML = `
            <span style="color:#fff; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:170px;">${escapeHtmlSafe(name)}</span>
            <label class="switch" style="transform:scale(0.85);">
                <input type="checkbox" ${conn.permissions.cyberboard ? 'checked' : ''}>
                <span class="slider"></span>
            </label>
        `;
        const cb = row.querySelector('input');
        cb.addEventListener('change', () => {
            const granted = cb.checked;
            conn.permissions.cyberboard = granted;
            safeSend(conn, { type: 'GUEST_PERMISSIONS', permissions: conn.permissions });
            if (granted) {
                safeSend(conn, { type: 'CYBERBOARD_INVITE', hostName: (typeof getMyAlias === 'function' ? getMyAlias() : 'Host') });
                sendCyberboardFullSync(conn);
            } else {
                safeSend(conn, { type: 'CYBERBOARD_REVOKED' });
            }
            renderCbGuestList();
        });
        cbGuestList.appendChild(row);
    });
}

if (btnCbPermissions && cbPermissionsPopover) {
    btnCbPermissions.addEventListener('click', (e) => {
        e.stopPropagation();
        renderCbGuestList();
        cbPermissionsPopover.classList.toggle('hidden');
    });
    cbPermissionsPopover.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', (e) => {
        if (cbPermissionsPopover && !cbPermissionsPopover.classList.contains('hidden') && cbHostControls && !cbHostControls.contains(e.target)) {
            cbPermissionsPopover.classList.add('hidden');
        }
    });
}
if (btnCbAllowAll) {
    btnCbAllowAll.addEventListener('click', () => {
        connections.forEach(conn => {
            if (conn.open && conn.isAuthenticated) {
                if (!conn.permissions) conn.permissions = {};
                const wasAllowed = !!conn.permissions.cyberboard;
                conn.permissions.cyberboard = true;
                safeSend(conn, { type: 'GUEST_PERMISSIONS', permissions: conn.permissions });
                if (!wasAllowed) {
                    safeSend(conn, { type: 'CYBERBOARD_INVITE', hostName: (typeof getMyAlias === 'function' ? getMyAlias() : 'Host') });
                    sendCyberboardFullSync(conn);
                }
            }
        });
        renderCbGuestList();
        showToast('Granted CyberBoard access to all connected guests!', 'success');
    });
}
if (btnCbRevokeAll) {
    btnCbRevokeAll.addEventListener('click', () => {
        connections.forEach(conn => {
            if (conn.open && conn.isAuthenticated && conn.permissions && conn.permissions.cyberboard) {
                conn.permissions.cyberboard = false;
                safeSend(conn, { type: 'GUEST_PERMISSIONS', permissions: conn.permissions });
                safeSend(conn, { type: 'CYBERBOARD_REVOKED' });
            }
        });
        renderCbGuestList();
        showToast('Revoked CyberBoard access from all guests.', 'warning');
    });
}
