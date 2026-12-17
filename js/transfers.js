// =========================================================================
// Local-Cast Module: Transfer State Machine, Speed Graph & History
// (js/transfers.js)
// =========================================================================
(function (global) {
    'use strict';

    const HISTORY_KEY = 'localcast_transfer_history_v1';
    const MAX_HISTORY = 100;

    const STATE_META = {
        connecting:        { label: 'Connecting',        badge: 'CONNECTING',        color: 'var(--lc-accent, #00D9FF)', step: 0 },
        receiving:         { label: 'Receiving',         badge: 'RECEIVING',         color: 'var(--lc-accent, #00D9FF)', step: 1 },
        sending:           { label: 'Sending',           badge: 'SENDING',           color: 'var(--lc-accent, #00D9FF)', step: 1 },
        verifying:         { label: 'Verifying',         badge: 'VERIFYING SHA-256', color: 'var(--lc-premium, #A78BFA)', step: 2 },
        awaiting_password: { label: 'Awaiting password', badge: 'PASSWORD REQUIRED', color: 'var(--lc-warn, #FFB454)', step: 2 },
        decrypting:        { label: 'Decrypting',        badge: 'DECRYPTING',        color: 'var(--lc-premium, #A78BFA)', step: 2 },
        ready_to_save:     { label: 'Ready to save',     badge: 'READY TO SAVE',     color: 'var(--lc-success, #35E69B)', step: 3 },
        complete:          { label: 'Complete',          badge: 'VERIFIED COMPLETE', color: 'var(--lc-success, #35E69B)', step: 3 },
        failed:            { label: 'Failed',            badge: 'FAILED',            color: 'var(--lc-error, #FF6178)', step: -1 },
        canceled:          { label: 'Canceled',          badge: 'CANCELED',          color: 'var(--text-muted, #9CAFC5)', step: -1 }
    };

    function loadHistory() {
        try {
            const raw = localStorage.getItem(HISTORY_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (e) {
            return [];
        }
    }

    function saveHistory(list) {
        try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)));
        } catch (e) {}
    }

    function recordTransferHistory(entry) {
        const list = loadHistory();
        const item = {
            id: entry.id || ('tx_' + Date.now()),
            name: String(entry.name || 'file'),
            size: Number(entry.size) || 0,
            direction: entry.direction || 'download', // 'upload' | 'download'
            state: entry.state || 'complete',
            verified: !!entry.verified,
            sha256: entry.sha256 ? String(entry.sha256).slice(0, 16) : null,
            encrypted: !!entry.encrypted,
            reason: entry.reason || null,
            timestamp: Date.now()
        };
        list.unshift(item);
        saveHistory(list);
        renderTransferHistoryUI();
        updateHeroActiveTransfers();
        return item;
    }

    function clearTransferHistory() {
        try { localStorage.removeItem(HISTORY_KEY); } catch (e) {}
        renderTransferHistoryUI();
    }

    function getTransferHistory() {
        return loadHistory();
    }

    function drawSpeedSparkline(canvas, samples, color) {
        if (!canvas || !canvas.getContext) return;
        const ctx = canvas.getContext('2d');
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        if (!samples || samples.length < 2) return;

        const maxVal = Math.max(0.1, ...samples);
        ctx.beginPath();
        for (let i = 0; i < samples.length; i++) {
            const x = (i / Math.max(1, samples.length - 1)) * w;
            const y = h - 3 - ((samples[i] / maxVal) * (h - 6));
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = color || '#00D9FF';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Soft fill underneath
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fillStyle = 'rgba(0, 217, 255, 0.14)';
        ctx.fill();
    }

    function updateTransferState(id, state, detail = '', options = {}) {
        const map = global.activeTransfers || {};
        const t = map[id];
        const meta = STATE_META[state] || STATE_META.receiving;
        if (t) {
            t.state = state;
            t.stateDetail = detail || meta.label;
            if (t.el) {
                t.el.dataset.state = state;
            }
            if (t.stateBadgeEl) {
                t.stateBadgeEl.textContent = detail ? `${meta.label} · ${detail}` : meta.label;
                t.stateBadgeEl.style.color = meta.color;
                t.stateBadgeEl.style.borderColor = meta.color;
            }
            if (t.stepperEl) {
                const steps = t.stepperEl.querySelectorAll('.tx-step');
                steps.forEach((stepEl, idx) => {
                    stepEl.classList.toggle('done', meta.step > idx);
                    stepEl.classList.toggle('active', meta.step === idx);
                    stepEl.classList.toggle('error', state === 'failed' && idx === Math.max(0, meta.step));
                });
            }
            if (t.progEl) {
                if (state === 'complete' || state === 'ready_to_save') {
                    t.progEl.style.width = '100%';
                    t.progEl.style.background = 'var(--lc-success, #35E69B)';
                } else if (state === 'failed') {
                    t.progEl.style.background = 'var(--lc-error, #FF6178)';
                } else if (state === 'verifying' || state === 'decrypting') {
                    t.progEl.style.width = '100%';
                    t.progEl.style.background = 'var(--lc-premium, #A78BFA)';
                } else if (state === 'awaiting_password') {
                    t.progEl.style.background = 'var(--lc-warn, #FFB454)';
                } else if (state === 'canceled') {
                    t.progEl.style.background = 'var(--text-muted, #9CAFC5)';
                }
            }
            if (t.speedEl && (state === 'verifying' || state === 'awaiting_password' || state === 'decrypting' || state === 'ready_to_save' || state === 'canceled')) {
                t.speedEl.textContent = meta.badge;
                t.speedEl.style.color = meta.color;
            }
            if (t.retryBtn) {
                const showRetry = state === 'awaiting_password' && typeof options.onRetryPassword === 'function';
                t.retryBtn.classList.toggle('hidden', !showRetry);
                if (showRetry) {
                    t.retryBtn.onclick = () => options.onRetryPassword();
                }
            }
            if (t.saveBtn) {
                const showSave = state === 'ready_to_save' && typeof options.onSave === 'function';
                t.saveBtn.classList.toggle('hidden', !showSave);
                if (showSave) {
                    t.saveBtn.onclick = () => options.onSave();
                }
            }
            if (t.cancelBtn) {
                const terminal = ['complete', 'failed', 'canceled'].includes(state);
                t.cancelBtn.classList.toggle('hidden', terminal);
            }
        }
        updateHeroActiveTransfers();
    }

    function hasActiveTransfers() {
        const map = global.activeTransfers || {};
        return Object.values(map).some((t) => t && !['complete', 'failed', 'canceled'].includes(t.state));
    }

    function updateHeroActiveTransfers() {
        if (typeof global.scheduleGuidedTransferProgress === 'function') global.scheduleGuidedTransferProgress();
        const el = document.getElementById('hero-active-transfers');
        if (!el) return;
        const map = global.activeTransfers || {};
        const active = Object.values(map).filter((t) => t && !['complete', 'failed', 'canceled'].includes(t.state));
        el.textContent = active.length === 0 ? 'Idle' : `${active.length} active`;
    }

    function renderTransferHistoryUI() {
        const listEl = document.getElementById('transfer-history-list');
        const heroRecentEl = document.getElementById('hero-recent-activity');
        const history = loadHistory();

        if (heroRecentEl) {
            if (history.length === 0) {
                heroRecentEl.textContent = 'No transfers yet';
            } else {
                const latest = history[0];
                const stateLabel = (STATE_META[latest.state] && STATE_META[latest.state].label) || latest.state;
                heroRecentEl.textContent = `${latest.name} (${stateLabel})`;
            }
        }

        if (!listEl) return;
        const esc = typeof global.escapeHtml === 'function'
            ? global.escapeHtml
            : (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const fmtBytes = global.LocalCastStorage ? global.LocalCastStorage.formatBytes : (n) => `${n} B`;

        if (history.length === 0) {
            listEl.innerHTML = '<div class="empty-history-state">No file transfers recorded yet. Verified uploads and downloads will appear here.</div>';
            return;
        }

        listEl.innerHTML = history.map((item) => {
            const meta = STATE_META[item.state] || STATE_META.complete;
            const time = new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            const dirIcon = item.direction === 'upload' ? '↑ Sent' : '↓ Received';
            const hashBadge = item.verified && item.sha256
                ? `<span class="tx-hist-hash" title="SHA-256 verified">✓ SHA-256 ${esc(item.sha256)}…</span>`
                : '';
            const encBadge = item.encrypted ? '<span class="tx-hist-enc">🔒 Encrypted</span>' : '';
            const reasonLine = item.reason ? `<div class="tx-hist-reason">${esc(item.reason)}</div>` : '';
            return `
                <div class="tx-history-row" data-state="${esc(item.state)}">
                    <div class="tx-hist-main">
                        <div class="tx-hist-name">${esc(item.name)}</div>
                        <div class="tx-hist-meta">
                            <span>${dirIcon}</span>
                            <span>${fmtBytes(item.size)}</span>
                            <span>${time}</span>
                            ${hashBadge}
                            ${encBadge}
                        </div>
                        ${reasonLine}
                    </div>
                    <span class="tx-hist-status" style="color: ${meta.color}; border-color: ${meta.color};">${esc(meta.label)}</span>
                </div>
            `;
        }).join('');
    }

    const transfersApi = {
        STATE_META,
        recordTransferHistory,
        clearTransferHistory,
        getTransferHistory,
        drawSpeedSparkline,
        updateTransferState,
        hasActiveTransfers,
        updateHeroActiveTransfers,
        renderTransferHistoryUI
    };

    global.LocalCast = global.LocalCast || {};
    global.LocalCast.transfers = transfersApi;
    global.LocalCastTransfers = transfersApi;
})(window);
