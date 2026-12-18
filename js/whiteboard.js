// =========================================================================
// Local-Cast Module: Collaborative Whiteboard (js/whiteboard.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// --- WHITEBOARD LOGIC ---
const whiteboardModal = document.getElementById('whiteboard-modal');
const btnWhiteboard = document.getElementById('btn-whiteboard');
const btnWhiteboardClient = document.getElementById('btn-whiteboard-client');
const btnCloseWhiteboard = document.getElementById('btn-close-whiteboard');
const btnClearWhiteboard = document.getElementById('btn-clear-whiteboard');
const btnWbUndo = document.getElementById('btn-wb-undo');
const btnWbRedo = document.getElementById('btn-wb-redo');
const btnWbExport = document.getElementById('btn-wb-export');

const wbContainer = document.getElementById('whiteboard-container');
const wbCanvas = document.getElementById('whiteboard-canvas');
const wbOverlayCanvas = document.getElementById('whiteboard-overlay-canvas');
const wbFloatingTextInput = document.getElementById('wb-floating-text-input');
const wbThemeSelect = document.getElementById('wb-theme-select');
const wbCustomColor = document.getElementById('wb-custom-color');
const wbCustomColorPreview = document.getElementById('wb-custom-color-preview');

const btnWbPermissions = document.getElementById('btn-wb-permissions');
const wbPermissionsPopover = document.getElementById('wb-permissions-popover');
const wbGuestList = document.getElementById('wb-guest-list');
const btnWbAllowAll = document.getElementById('btn-wb-allow-all');
const btnWbRevokeAll = document.getElementById('btn-wb-revoke-all');
const wbPermCount = document.getElementById('wb-perm-count');
const wbHostControls = document.getElementById('wb-host-controls');

let wbCtx = null;
let wbOverlayCtx = null;
let wbActiveTool = 'pen'; // 'pen', 'glow', 'highlighter', 'eraser', 'line', 'arrow', 'rect', 'circle', 'text', 'laser'
let wbDrawColor = '#00f0ff';
let wbBrushSize = 5;
let currentWbTheme = 'cyber';

const WB_VIRTUAL_WIDTH = 2560;
const WB_VIRTUAL_HEIGHT = 1600;

let wbZoom = 1;
let wbPanX = 0;
let wbPanY = 0;
let isWbPanning = false;
let wbStartPanX = 0;
let wbStartPanY = 0;
let wbStartMouseX = 0;
let wbStartMouseY = 0;
let isWbSpacePressed = false;
let wbInitialTouchDist = 0;
let wbInitialZoom = 1;

function initWbCanvasResolution() {
    if (!wbCanvas) return;
    if (wbCanvas.width !== WB_VIRTUAL_WIDTH || wbCanvas.height !== WB_VIRTUAL_HEIGHT) {
        wbCanvas.width = WB_VIRTUAL_WIDTH;
        wbCanvas.height = WB_VIRTUAL_HEIGHT;
    }
    if (wbOverlayCanvas) {
        if (wbOverlayCanvas.width !== WB_VIRTUAL_WIDTH || wbOverlayCanvas.height !== WB_VIRTUAL_HEIGHT) {
            wbOverlayCanvas.width = WB_VIRTUAL_WIDTH;
            wbOverlayCanvas.height = WB_VIRTUAL_HEIGHT;
        }
    }
    if (wbCtx) {
        wbCtx.imageSmoothingEnabled = true;
        wbCtx.imageSmoothingQuality = 'high';
    }
    if (wbOverlayCtx) {
        wbOverlayCtx.imageSmoothingEnabled = true;
        wbOverlayCtx.imageSmoothingQuality = 'high';
    }
}

function applyWbTransform() {
    const stage = document.getElementById('whiteboard-stage');
    if (stage) {
        stage.style.transform = `translate(${wbPanX}px, ${wbPanY}px) scale(${wbZoom})`;
    }
    const pct = `${Math.round(wbZoom * 100)}%`;
    const zoomLevelEl = document.getElementById('wb-zoom-level');
    if (zoomLevelEl) zoomLevelEl.textContent = pct;
    const hudZoomLevel = document.getElementById('wb-hud-zoom-level');
    if (hudZoomLevel) hudZoomLevel.textContent = pct;
}

function fitWbToContainer() {
    const container = document.getElementById('whiteboard-container');
    if (!container) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw <= 0 || ch <= 0) return;

    initWbCanvasResolution();

    const paddingX = cw < 600 ? 16 : 48;
    const paddingY = ch < 500 ? 16 : 48;
    const availW = Math.max(100, cw - paddingX);
    const availH = Math.max(100, ch - paddingY);

    const fitScale = Math.min(availW / WB_VIRTUAL_WIDTH, availH / WB_VIRTUAL_HEIGHT);
    wbZoom = Math.max(0.08, Math.min(1.0, fitScale));

    wbPanX = Math.round((cw - (WB_VIRTUAL_WIDTH * wbZoom)) / 2);
    wbPanY = Math.round((ch - (WB_VIRTUAL_HEIGHT * wbZoom)) / 2);

    applyWbTransform();
}

function setWbZoom(newZoom, centerX = null, centerY = null) {
    const container = document.getElementById('whiteboard-container');
    if (!container) return;
    const prevZoom = wbZoom;
    const clampedZoom = Math.max(0.08, Math.min(5.0, newZoom));
    if (Math.abs(clampedZoom - prevZoom) < 0.001) return;

    if (centerX === null || centerY === null) {
        centerX = container.clientWidth / 2;
        centerY = container.clientHeight / 2;
    }

    wbPanX = centerX - (centerX - wbPanX) * (clampedZoom / prevZoom);
    wbPanY = centerY - (centerY - wbPanY) * (clampedZoom / prevZoom);
    wbZoom = clampedZoom;
    applyWbTransform();
}

function resetWbZoom() {
    const container = document.getElementById('whiteboard-container');
    if (!container) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    const paddingX = cw < 600 ? 16 : 48;
    const paddingY = ch < 500 ? 16 : 48;
    const fitScale = Math.min((cw - paddingX) / WB_VIRTUAL_WIDTH, (ch - paddingY) / WB_VIRTUAL_HEIGHT);
    const targetFit = Math.max(0.08, Math.min(1.0, fitScale));

    if (Math.abs(wbZoom - targetFit) < 0.05 && targetFit < 0.95) {
        wbZoom = 1.0;
        wbPanX = Math.round((cw - WB_VIRTUAL_WIDTH) / 2);
        wbPanY = Math.round((ch - WB_VIRTUAL_HEIGHT) / 2);
        applyWbTransform();
    } else {
        fitWbToContainer();
    }
}

let isDrawing = false;
let isDrawingShape = false;
let shapeStartX = 0;
let shapeStartY = 0;
let lastX = 0;
let lastY = 0;

let wbUndoStack = [];
let wbRedoStack = [];
let laserBeacons = [];
let laserAnimId = null;
let lastLaserEmitTime = 0;

function renderWbGuestList() {
    if (!isHost) {
        if (wbHostControls) wbHostControls.style.display = 'none';
        return;
    }
    if (wbHostControls) wbHostControls.style.display = 'inline-block';
    if (!wbGuestList) return;
    
    const activeConns = connections.filter(c => c.open && c.isAuthenticated);
    const allowedConns = activeConns.filter(c => c.permissions && c.permissions.whiteboard);
    if (wbPermCount) wbPermCount.textContent = `${allowedConns.length}/${activeConns.length}`;
    
    if (activeConns.length === 0) {
        wbGuestList.innerHTML = `<div style="color: var(--text-muted); text-align: center; padding: 12px 0;">No guests currently connected</div>`;
        return;
    }
    
    wbGuestList.innerHTML = '';
    activeConns.forEach(c => {
        const alias = (c.profile && c.profile.name) || c.guestAlias || ('Peer ' + c.peer.substring(0, 6));
        const safeAlias = escapeHtml(alias);
        const safeColor = sanitizeCssColor((c.profile && c.profile.color) || c.guestColor || 'var(--neon-blue)');
        const isAllowed = !!(c.permissions && c.permissions.whiteboard);
        
        const row = document.createElement('div');
        row.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 6px 8px; background: rgba(255,255,255,0.04); border-radius: 6px;';
        row.innerHTML = `
            <div style="display: flex; align-items: center; gap: 8px; overflow: hidden; max-width: 170px;">
                <span style="width: 8px; height: 8px; border-radius: 50%; background: ${safeColor}; flex-shrink: 0;"></span>
                <span style="color: #fff; font-weight: 500; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; font-size: 0.82rem;">${safeAlias}</span>
            </div>
            <label class="switch" style="transform: scale(0.85); margin-right: -4px;">
                <input type="checkbox" class="wb-peer-toggle" data-peer="${escapeHtml(c.peer)}" ${isAllowed ? 'checked' : ''}>
                <span class="slider"></span>
            </label>
        `;
        wbGuestList.appendChild(row);
    });
    
    wbGuestList.querySelectorAll('.wb-peer-toggle').forEach(input => {
        input.addEventListener('change', (e) => {
            const peerId = e.target.dataset.peer;
            const checked = e.target.checked;
            const conn = connections.find(c => c.peer === peerId);
            if (conn) {
                if (!conn.permissions) conn.permissions = {
    upload: false, chat: true, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false
};
                conn.permissions.whiteboard = checked;
                conn.send({ type: 'GUEST_PERMISSIONS', permissions: conn.permissions });
                if (checked) {
                    conn.send({ type: 'WHITEBOARD_INVITE', hostName: (typeof getMyAlias === 'function' ? getMyAlias() : 'Host') });
                    if (wbCanvas && wbCanvas.width > 0) {
                        conn.send({ 
                            type: 'WHITEBOARD_SYNC', 
                            image: wbCanvas.toDataURL(),
                            theme: currentWbTheme 
                        });
                    }
                } else {
                    conn.send({ type: 'WHITEBOARD_REVOKED' });
                }
                renderWbGuestList();
                if (currentRadarGuestId === peerId) {
                    const rWb = document.getElementById('radar-perm-whiteboard');
                    if (rWb) rWb.checked = checked;
                }
            }
        });
    });
}

function resizeWbCanvas() {
    initWbCanvasResolution();
    fitWbToContainer();
}

function saveWbState(clearRedo = true) {
    if (!wbCanvas || wbCanvas.width === 0) return;
    wbUndoStack.push(wbCanvas.toDataURL());
    if (wbUndoStack.length > 30) wbUndoStack.shift();
    if (clearRedo) wbRedoStack = [];
}

function undoWb(syncPeers = true) {
    if (!isHost && (!myPermissions || !myPermissions.whiteboard)) {
        showToast("Whiteboard permission required.", "warning");
        return;
    }
    if (wbUndoStack.length === 0) {
        showToast("Nothing to undo", "info");
        return;
    }
    wbRedoStack.push(wbCanvas.toDataURL());
    const prev = wbUndoStack.pop();
    const img = new Image();
    img.onload = () => {
        if (wbCtx) {
            wbCtx.clearRect(0, 0, wbCanvas.width, wbCanvas.height);
            wbCtx.drawImage(img, 0, 0, wbCanvas.width, wbCanvas.height);
        }
        if (syncPeers) broadcastWbSync();
    };
    img.src = prev;
}

function redoWb(syncPeers = true) {
    if (!isHost && (!myPermissions || !myPermissions.whiteboard)) {
        showToast("Whiteboard permission required.", "warning");
        return;
    }
    if (wbRedoStack.length === 0) {
        showToast("Nothing to redo", "info");
        return;
    }
    wbUndoStack.push(wbCanvas.toDataURL());
    const next = wbRedoStack.pop();
    const img = new Image();
    img.onload = () => {
        if (wbCtx) {
            wbCtx.clearRect(0, 0, wbCanvas.width, wbCanvas.height);
            wbCtx.drawImage(img, 0, 0, wbCanvas.width, wbCanvas.height);
        }
        if (syncPeers) broadcastWbSync();
    };
    img.src = next;
}

function broadcastWbSync() {
    if (!wbCanvas || wbCanvas.width === 0) return;
    const payload = {
        type: 'WHITEBOARD_SYNC',
        image: wbCanvas.toDataURL(),
        theme: currentWbTheme
    };
    if (isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                c.send(payload);
            }
        });
    } else if (hostConnection && hostConnection.open) {
        hostConnection.send(payload);
    }
}

function setWbTheme(theme, emit = true) {
    const allowedThemes = ['cyber', 'blueprint', 'black', 'white', 'classic', 'light'];
    currentWbTheme = allowedThemes.includes(theme) ? theme : 'cyber';
    if (wbContainer) {
        wbContainer.className = 'wb-theme-' + currentWbTheme;
    }
    if (wbThemeSelect) {
        wbThemeSelect.value = currentWbTheme;
    }
    if (!emit) return;
    const payload = { type: 'WHITEBOARD_THEME', theme: currentWbTheme };
    if (isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                safeSend(c, payload);
            }
        });
    } else if (hostConnection && hostConnection.open) {
        safeSend(hostConnection, payload);
    }
}

function exportWbPNG() {
    if (!wbCanvas || wbCanvas.width === 0) return;
    const cw = wbCanvas.width;
    const ch = wbCanvas.height;
    const expCanvas = document.createElement('canvas');
    expCanvas.width = cw;
    expCanvas.height = ch;
    const expCtx = expCanvas.getContext('2d');

    // Fill background according to current theme
    if (currentWbTheme === 'cyber') {
        expCtx.fillStyle = '#080a14';
        expCtx.fillRect(0, 0, cw, ch);
        expCtx.strokeStyle = 'rgba(0, 240, 255, 0.08)';
        expCtx.lineWidth = 1;
        for (let x = 0; x < cw; x += 30) {
            expCtx.beginPath(); expCtx.moveTo(x, 0); expCtx.lineTo(x, ch); expCtx.stroke();
        }
        for (let y = 0; y < ch; y += 30) {
            expCtx.beginPath(); expCtx.moveTo(0, y); expCtx.lineTo(cw, y); expCtx.stroke();
        }
    } else if (currentWbTheme === 'blueprint') {
        expCtx.fillStyle = '#061329';
        expCtx.fillRect(0, 0, cw, ch);
        expCtx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
        expCtx.lineWidth = 1;
        for (let x = 0; x < cw; x += 24) {
            expCtx.beginPath(); expCtx.moveTo(x, 0); expCtx.lineTo(x, ch); expCtx.stroke();
        }
        for (let y = 0; y < ch; y += 24) {
            expCtx.beginPath(); expCtx.moveTo(0, y); expCtx.lineTo(cw, y); expCtx.stroke();
        }
    } else if (currentWbTheme === 'black') {
        expCtx.fillStyle = '#020307';
        expCtx.fillRect(0, 0, cw, ch);
    } else {
        // Classic Whiteboard
        expCtx.fillStyle = '#ffffff';
        expCtx.fillRect(0, 0, cw, ch);
        expCtx.fillStyle = 'rgba(100, 116, 139, 0.25)';
        for (let x = 10; x < cw; x += 20) {
            for (let y = 10; y < ch; y += 20) {
                expCtx.beginPath(); expCtx.arc(x, y, 1, 0, Math.PI * 2); expCtx.fill();
            }
        }
    }

    // Draw artwork on top
    expCtx.drawImage(wbCanvas, 0, 0);

    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10) + '_' + String(now.getHours()).padStart(2, '0') + '-' + String(now.getMinutes()).padStart(2, '0');
    const filename = `LocalCast_Whiteboard_${dateStr}.png`;

    const link = document.createElement('a');
    link.download = filename;
    link.href = expCanvas.toDataURL('image/png');
    link.click();
    showToast("🎨 Whiteboard snapshot exported as PNG!", "success");
}

function clearWhiteboard(emit = true) {
    if (!wbCtx || !wbCanvas) return;
    saveWbState(true);
    wbCtx.clearRect(0, 0, wbCanvas.width, wbCanvas.height);
    if (wbOverlayCtx) wbOverlayCtx.clearRect(0, 0, wbOverlayCanvas.width, wbOverlayCanvas.height);
    
    if (!emit) return;
    const payload = { type: 'WHITEBOARD_CLEAR' };
    if (isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                c.send(payload);
            }
        });
    } else if (hostConnection && hostConnection.open) {
        hostConnection.send(payload);
    }
}

function drawLine(x0, y0, x1, y1, color, size, tool, emit = false) {
    if (!wbCtx) return;
    const activeSize = Math.max(1, Math.min(80, Number(size || wbBrushSize) || 4));
    const activeColor = sanitizeCssColor(color || wbDrawColor);
    const activeTool = tool || wbActiveTool;

    wbCtx.save();
    if (activeTool === 'eraser') {
        wbCtx.globalCompositeOperation = 'destination-out';
        wbCtx.lineWidth = activeSize * 3.5;
        wbCtx.lineCap = 'round';
        wbCtx.lineJoin = 'round';
        wbCtx.beginPath();
        wbCtx.moveTo(x0, y0);
        wbCtx.lineTo(x1, y1);
        wbCtx.stroke();
    } else if (activeTool === 'glow') {
        wbCtx.globalCompositeOperation = 'source-over';
        wbCtx.strokeStyle = activeColor;
        wbCtx.lineWidth = activeSize;
        wbCtx.lineCap = 'round';
        wbCtx.lineJoin = 'round';
        wbCtx.shadowColor = activeColor;
        wbCtx.shadowBlur = Math.max(10, activeSize * 2.5);
        wbCtx.beginPath();
        wbCtx.moveTo(x0, y0);
        wbCtx.lineTo(x1, y1);
        wbCtx.stroke();
    } else if (activeTool === 'highlighter') {
        wbCtx.globalCompositeOperation = 'source-over';
        wbCtx.globalAlpha = 0.35;
        wbCtx.strokeStyle = activeColor;
        wbCtx.lineWidth = activeSize * 3;
        wbCtx.lineCap = 'square';
        wbCtx.lineJoin = 'miter';
        wbCtx.beginPath();
        wbCtx.moveTo(x0, y0);
        wbCtx.lineTo(x1, y1);
        wbCtx.stroke();
    } else {
        // Standard pen
        wbCtx.globalCompositeOperation = 'source-over';
        wbCtx.strokeStyle = activeColor;
        wbCtx.lineWidth = activeSize;
        wbCtx.lineCap = 'round';
        wbCtx.lineJoin = 'round';
        wbCtx.shadowBlur = 0;
        wbCtx.beginPath();
        wbCtx.moveTo(x0, y0);
        wbCtx.lineTo(x1, y1);
        wbCtx.stroke();
    }
    wbCtx.restore();

    if (!emit) return;
    const w = wbCanvas.width;
    const h = wbCanvas.height;
    if (!w || !h) return;

    const payload = {
        type: 'WHITEBOARD_DRAW',
        tool: activeTool,
        x0: x0 / w, y0: y0 / h,
        x1: x1 / w, y1: y1 / h,
        color: activeColor,
        size: activeSize
    };

    if (isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                c.send(payload);
            }
        });
    } else if (hostConnection && hostConnection.open) {
        hostConnection.send(payload);
    }
}

function drawShapeOnCtx(ctx, shape, x0, y0, x1, y1, color, size, isPreview = false) {
    if (!ctx) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (isPreview) {
        ctx.setLineDash([5, 5]);
        ctx.shadowColor = color;
        ctx.shadowBlur = 6;
    }

    if (shape === 'line') {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
    } else if (shape === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        const angle = Math.atan2(y1 - y0, x1 - x0);
        const headLen = Math.max(14, size * 2.5);
        ctx.fillStyle = color;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - headLen * Math.cos(angle - Math.PI / 7), y1 - headLen * Math.sin(angle - Math.PI / 7));
        ctx.lineTo(x1 - headLen * Math.cos(angle + Math.PI / 7), y1 - headLen * Math.sin(angle + Math.PI / 7));
        ctx.closePath();
        ctx.fill();
    } else if (shape === 'rect') {
        const rx = Math.min(x0, x1);
        const ry = Math.min(y0, y1);
        const rw = Math.abs(x1 - x0);
        const rh = Math.abs(y1 - y0);
        ctx.strokeRect(rx, ry, rw, rh);
    } else if (shape === 'circle') {
        const radiusX = Math.abs(x1 - x0) / 2;
        const radiusY = Math.abs(y1 - y0) / 2;
        const centerX = Math.min(x0, x1) + radiusX;
        const centerY = Math.min(y0, y1) + radiusY;
        ctx.beginPath();
        ctx.ellipse(centerX, centerY, Math.max(1, radiusX), Math.max(1, radiusY), 0, 0, Math.PI * 2);
        ctx.stroke();
    }
    ctx.restore();
}

function commitShape(shape, x0, y0, x1, y1, color, size, tool, emit = true) {
    if (!wbCtx || !wbCanvas) return;
    if (!emit && typeof saveWbState === 'function') saveWbState(true);
    const activeColor = color || wbDrawColor;
    const activeSize = size || wbBrushSize;
    drawShapeOnCtx(wbCtx, shape, x0, y0, x1, y1, activeColor, activeSize, false);

    if (!emit) return;
    const w = wbCanvas.width;
    const h = wbCanvas.height;
    if (!w || !h) return;

    const payload = {
        type: 'WHITEBOARD_SHAPE',
        shape: shape,
        x0: x0 / w, y0: y0 / h,
        x1: x1 / w, y1: y1 / h,
        color: activeColor,
        size: activeSize,
        tool: tool || wbActiveTool
    };

    if (isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                c.send(payload);
            }
        });
    } else if (hostConnection && hostConnection.open) {
        hostConnection.send(payload);
    }
}

function commitText(x, y, text, color, size, emit = true) {
    if (!wbCtx || !wbCanvas || !text) return;
    if (!emit && typeof saveWbState === 'function') saveWbState(true);
    const activeColor = color || wbDrawColor;
    const activeSize = size || wbBrushSize;
    const fontSize = Math.max(18, activeSize * 4);

    wbCtx.save();
    wbCtx.font = `bold ${fontSize}px "Courier New", Courier, monospace`;
    wbCtx.fillStyle = activeColor;
    wbCtx.textBaseline = 'top';
    wbCtx.shadowColor = activeColor;
    wbCtx.shadowBlur = 8;
    wbCtx.fillText(text, x, y);
    wbCtx.restore();

    if (!emit) return;
    const w = wbCanvas.width;
    const h = wbCanvas.height;
    if (!w || !h) return;

    const payload = {
        type: 'WHITEBOARD_TEXT',
        x: x / w, y: y / h,
        text: text,
        color: activeColor,
        size: activeSize
    };

    if (isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                c.send(payload);
            }
        });
    } else if (hostConnection && hostConnection.open) {
        hostConnection.send(payload);
    }
}

function handleLaserPoint(x, y, color, peerName) {
    laserBeacons.push({
        x, y,
        color: color || '#ff0055',
        name: peerName || 'User',
        expires: Date.now() + 1400
    });
    if (!laserAnimId) {
        laserAnimId = requestAnimationFrame(renderLaserOverlay);
    }
}

function renderLaserOverlay() {
    if (!wbOverlayCtx || !wbOverlayCanvas) return;
    const now = Date.now();
    laserBeacons = laserBeacons.filter(b => b.expires > now);

    wbOverlayCtx.clearRect(0, 0, wbOverlayCanvas.width, wbOverlayCanvas.height);

    // Group the latest active beacon per peer so only ONE solid name badge is rendered
    const latestByUser = new Map();
    laserBeacons.forEach(b => {
        const key = b.name || 'User';
        const existing = latestByUser.get(key);
        if (!existing || b.expires > existing.expires) {
            latestByUser.set(key, b);
        }
    });

    // 1. Draw glowing laser trails (without duplicate name badges)
    laserBeacons.forEach(b => {
        const timeLeft = b.expires - now;
        const alpha = Math.min(1, timeLeft / 1100);
        
        wbOverlayCtx.save();
        wbOverlayCtx.globalAlpha = alpha;

        // Outer glow halo
        const grad = wbOverlayCtx.createRadialGradient(b.x, b.y, 1, b.x, b.y, 16);
        const safeColor = (typeof b.color === 'string' && !b.color.startsWith('var(')) ? b.color : '#00f0ff';
        try {
            grad.addColorStop(0, safeColor);
            grad.addColorStop(0.5, safeColor);
        } catch (e) {
            grad.addColorStop(0, '#00f0ff');
            grad.addColorStop(0.5, '#00f0ff');
        }
        grad.addColorStop(1, 'transparent');
        wbOverlayCtx.fillStyle = grad;
        wbOverlayCtx.beginPath();
        wbOverlayCtx.arc(b.x, b.y, 16, 0, Math.PI * 2);
        wbOverlayCtx.fill();

        // Core bright center
        wbOverlayCtx.fillStyle = '#ffffff';
        wbOverlayCtx.beginPath();
        wbOverlayCtx.arc(b.x, b.y, 3.5, 0, Math.PI * 2);
        wbOverlayCtx.fill();

        wbOverlayCtx.restore();
    });

    // 2. Draw a SINGLE SOLID name badge at each peer's most recent pointer position
    latestByUser.forEach((b) => {
        const timeLeft = b.expires - now;
        // Badge is solid the entire time laser is active; gentle fade only at very end
        const badgeAlpha = timeLeft > 350 ? 1.0 : Math.max(0, timeLeft / 350);

        wbOverlayCtx.save();
        wbOverlayCtx.globalAlpha = badgeAlpha;
        wbOverlayCtx.font = 'bold 11px "Courier New", Courier, monospace';
        const tagText = `⚡ ${b.name}`;
        const tagWidth = wbOverlayCtx.measureText(tagText).width;
        const padX = 8;
        const boxW = Math.max(tagWidth + (padX * 2), 48);
        const boxH = 20;
        const boxX = b.x - boxW / 2;
        const boxY = b.y - 30;

        // Solid dark background for nameplate badge
        const safeBadgeColor = (typeof b.color === 'string' && !b.color.startsWith('var(')) ? b.color : '#00f0ff';
        wbOverlayCtx.fillStyle = 'rgba(6, 9, 18, 0.96)';
        wbOverlayCtx.strokeStyle = safeBadgeColor;
        wbOverlayCtx.lineWidth = 1.5;
        wbOverlayCtx.beginPath();
        if (wbOverlayCtx.roundRect) {
            wbOverlayCtx.roundRect(boxX, boxY, boxW, boxH, 4);
        } else {
            wbOverlayCtx.rect(boxX, boxY, boxW, boxH);
        }
        wbOverlayCtx.fill();
        wbOverlayCtx.stroke();

        // Solid neon text
        wbOverlayCtx.fillStyle = safeBadgeColor;
        wbOverlayCtx.textAlign = 'center';
        wbOverlayCtx.textBaseline = 'middle';
        wbOverlayCtx.fillText(tagText, b.x, boxY + boxH / 2);

        wbOverlayCtx.restore();
    });

    if (laserBeacons.length > 0) {
        laserAnimId = requestAnimationFrame(renderLaserOverlay);
    } else {
        laserAnimId = null;
    }
}

function openWhiteboardModal() {
    if (!isHost && (!myPermissions || !myPermissions.whiteboard)) {
        cyberAlert("You do not have permission to access the whiteboard. Ask the host for access.", "PERMISSION DENIED");
        return;
    }
    if (whiteboardModal) {
        whiteboardModal.classList.remove('hidden');
        initWbCanvasResolution();
        fitWbToContainer();
        if (wbHostControls) wbHostControls.style.display = isHost ? 'inline-block' : 'none';
        if (isHost) renderWbGuestList();
        setTimeout(fitWbToContainer, 30);
        setTimeout(fitWbToContainer, 150);
        setTimeout(fitWbToContainer, 350);
        if (!isHost && hostConnection && hostConnection.open) {
            hostConnection.send({ type: 'REQUEST_WHITEBOARD' });
        }
    }
}

if (wbCanvas) {
    wbCtx = wbCanvas.getContext('2d');
    if (wbOverlayCanvas) wbOverlayCtx = wbOverlayCanvas.getContext('2d');
    initWbCanvasResolution();
    
    window.addEventListener('resize', () => {
        if (whiteboardModal && !whiteboardModal.classList.contains('hidden')) {
            if (wbZoom <= 1.05) {
                fitWbToContainer();
            }
        }
    });

    if (btnWhiteboard) btnWhiteboard.addEventListener('click', openWhiteboardModal);
    if (btnWhiteboardClient) btnWhiteboardClient.addEventListener('click', openWhiteboardModal);
    const btnWhiteboardHeader = document.getElementById('btn-whiteboard-header');
    if (btnWhiteboardHeader) btnWhiteboardHeader.addEventListener('click', openWhiteboardModal);

    // Tool switching
    document.querySelectorAll('.wb-tool-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const tool = btn.dataset.tool;
            if (!tool) return;
            document.querySelectorAll('.wb-tool-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            wbActiveTool = tool;

            const btnWbHudPan = document.getElementById('btn-wb-hud-pan');
            if (btnWbHudPan) btnWbHudPan.classList.toggle('active', tool === 'pan');

            if (wbContainer) {
                if (tool === 'laser') wbContainer.style.cursor = 'crosshair';
                else if (tool === 'eraser') wbContainer.style.cursor = 'cell';
                else if (tool === 'text') wbContainer.style.cursor = 'text';
                else if (tool === 'pan') wbContainer.style.cursor = 'grab';
                else wbContainer.style.cursor = 'crosshair';
            }
        });
    });

    // Brush size switching
    document.querySelectorAll('.wb-size-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const size = parseInt(btn.dataset.size, 10);
            if (!size) return;
            document.querySelectorAll('.wb-size-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            wbBrushSize = size;
        });
    });

    // Color Swatches
    document.querySelectorAll('.wb-color-swatch').forEach(swatch => {
        swatch.addEventListener('click', (e) => {
            document.querySelectorAll('.wb-color-swatch').forEach(s => s.classList.remove('active'));
            const target = e.currentTarget || e.target;
            target.classList.add('active');
            wbDrawColor = target.dataset.color;
            if (wbCustomColor) wbCustomColor.value = wbDrawColor;
            if (wbCustomColorPreview) wbCustomColorPreview.style.background = wbDrawColor;
        });
    });

    // Custom Color input
    if (wbCustomColor) {
        wbCustomColor.addEventListener('input', (e) => {
            document.querySelectorAll('.wb-color-swatch').forEach(s => s.classList.remove('active'));
            wbDrawColor = e.target.value;
            if (wbCustomColorPreview) wbCustomColorPreview.style.background = wbDrawColor;
        });
    }

    // Theme selector
    if (wbThemeSelect) {
        wbThemeSelect.addEventListener('change', (e) => {
            setWbTheme(e.target.value, true);
        });
    }

    // Undo / Redo
    if (btnWbUndo) btnWbUndo.addEventListener('click', () => undoWb(true));
    if (btnWbRedo) btnWbRedo.addEventListener('click', () => redoWb(true));

    // Export PNG
    if (btnWbExport) btnWbExport.addEventListener('click', exportWbPNG);

    // Clear Whiteboard
    if (btnClearWhiteboard) {
        btnClearWhiteboard.addEventListener('click', () => {
            if (!isHost && (!myPermissions || !myPermissions.whiteboard)) {
                showToast("Whiteboard permission required.", "warning");
                return;
            }
            cyberConfirm("Are you sure you want to clear the entire whiteboard for all users?", "CLEAR WHITEBOARD").then(ok => {
                if (ok) clearWhiteboard(true);
            });
        });
    }

    // Keyboard Shortcuts for Whiteboard
    window.addEventListener('keydown', (e) => {
        if (!whiteboardModal || whiteboardModal.classList.contains('hidden')) return;
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

        if (e.code === 'Space' && !e.repeat) {
            e.preventDefault();
            isWbSpacePressed = true;
            if (wbContainer) wbContainer.classList.add('panning');
        } else if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
            e.preventDefault();
            if (e.shiftKey) redoWb(true);
            else undoWb(true);
        } else if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) {
            e.preventDefault();
            redoWb(true);
        } else if (e.key === '+' || e.key === '=') {
            e.preventDefault();
            setWbZoom(wbZoom * 1.25);
        } else if (e.key === '-' || e.key === '_') {
            e.preventDefault();
            setWbZoom(wbZoom / 1.25);
        } else if (e.key === '0') {
            e.preventDefault();
            resetWbZoom();
        }
    });

    window.addEventListener('keyup', (e) => {
        if (e.code === 'Space') {
            isWbSpacePressed = false;
            if (wbContainer && wbActiveTool !== 'pan') {
                wbContainer.classList.remove('panning', 'panning-active');
            }
        }
    });

    if (btnCloseWhiteboard) {
        btnCloseWhiteboard.addEventListener('click', () => {
            if (whiteboardModal) whiteboardModal.classList.add('hidden');
            if (wbPermissionsPopover) wbPermissionsPopover.classList.add('hidden');
            if (wbFloatingTextInput) wbFloatingTextInput.classList.add('hidden');
        });
    }

    if (btnWbPermissions && wbPermissionsPopover) {
        btnWbPermissions.addEventListener('click', (e) => {
            e.stopPropagation();
            wbPermissionsPopover.classList.toggle('hidden');
            if (!wbPermissionsPopover.classList.contains('hidden')) {
                renderWbGuestList();
            }
        });
        wbPermissionsPopover.addEventListener('click', (e) => e.stopPropagation());
        document.addEventListener('click', (e) => {
            if (wbPermissionsPopover && !wbPermissionsPopover.classList.contains('hidden') && wbHostControls && !wbHostControls.contains(e.target)) {
                wbPermissionsPopover.classList.add('hidden');
            }
        });
    }

    if (btnWbAllowAll) {
        btnWbAllowAll.addEventListener('click', () => {
            const activeConns = connections.filter(c => c.open && c.isAuthenticated);
            activeConns.forEach(c => {
                if (!c.permissions) c.permissions = {
    upload: false, chat: true, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false
};
                c.permissions.whiteboard = true;
                c.send({ type: 'GUEST_PERMISSIONS', permissions: c.permissions });
                c.send({ type: 'WHITEBOARD_INVITE', hostName: (typeof getMyAlias === 'function' ? getMyAlias() : 'Host') });
                if (wbCanvas && wbCanvas.width > 0) {
                    c.send({ 
                        type: 'WHITEBOARD_SYNC', 
                        image: wbCanvas.toDataURL(),
                        theme: currentWbTheme 
                    });
                }
            });
            renderWbGuestList();
            if (currentRadarGuestId) {
                const rWb = document.getElementById('radar-perm-whiteboard');
                if (rWb) rWb.checked = true;
            }
            showToast("Whiteboard access granted to all guests", "success");
        });
    }

    if (btnWbRevokeAll) {
        btnWbRevokeAll.addEventListener('click', () => {
            const activeConns = connections.filter(c => c.open && c.isAuthenticated);
            activeConns.forEach(c => {
                if (!c.permissions) c.permissions = {
    upload: false, chat: true, delete: false, edit: false, whiteboard: false, scratchpad: false, cyberboard: false
};
                c.permissions.whiteboard = false;
                c.send({ type: 'GUEST_PERMISSIONS', permissions: c.permissions });
                c.send({ type: 'WHITEBOARD_REVOKED' });
            });
            renderWbGuestList();
            if (currentRadarGuestId) {
                const rWb = document.getElementById('radar-perm-whiteboard');
                if (rWb) rWb.checked = false;
            }
            showToast("Whiteboard access revoked for all guests", "info");
        });
    }

    function getPos(e) {
        const rect = wbCanvas.getBoundingClientRect();
        let clientX = e.clientX;
        let clientY = e.clientY;
        if (e.touches && e.touches.length > 0) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else if (e.changedTouches && e.changedTouches.length > 0) {
            clientX = e.changedTouches[0].clientX;
            clientY = e.changedTouches[0].clientY;
        }
        const scaleX = rect.width ? (wbCanvas.width / rect.width) : 1;
        const scaleY = rect.height ? (wbCanvas.height / rect.height) : 1;
        return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
    }

    let wbTextPendingX = 0;
    let wbTextPendingY = 0;
    let wbTextInputOpenedAt = 0;

    // Pointer event handling
    function onDown(e) {
        if (!isHost && (!myPermissions || !myPermissions.whiteboard)) {
            showToast("Whiteboard permission required.", "warning");
            return;
        }

        if (e.touches && e.touches.length === 2) {
            isDrawing = false;
            isDrawingShape = false;
            if (wbOverlayCtx) wbOverlayCtx.clearRect(0, 0, wbOverlayCanvas.width, wbOverlayCanvas.height);
            wbInitialTouchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
            wbInitialZoom = wbZoom;
            isWbPanning = false;
            return;
        }

        if (wbActiveTool === 'pan' || isWbSpacePressed || e.button === 1) {
            isWbPanning = true;
            wbStartPanX = wbPanX;
            wbStartPanY = wbPanY;
            const clientX = (e.touches && e.touches.length > 0) ? e.touches[0].clientX : e.clientX;
            const clientY = (e.touches && e.touches.length > 0) ? e.touches[0].clientY : e.clientY;
            wbStartMouseX = clientX;
            wbStartMouseY = clientY;
            if (wbContainer) wbContainer.classList.add('panning-active');
            return;
        }

        const pos = getPos(e);

        if (wbActiveTool === 'text') {
            if (!wbFloatingTextInput) return;
            e.preventDefault();
            e.stopPropagation();

            const stage = document.getElementById('whiteboard-stage');
            const stageW = (stage && stage.clientWidth) ? stage.clientWidth : wbCanvas.width;
            const stageH = (stage && stage.clientHeight) ? stage.clientHeight : wbCanvas.height;
            const stageX = (pos.x / wbCanvas.width) * stageW;
            const stageY = (pos.y / wbCanvas.height) * stageH;

            // If input is already open with text, commit previous text first
            if (!wbFloatingTextInput.classList.contains('hidden') && wbFloatingTextInput.value.trim()) {
                const prevText = wbFloatingTextInput.value.trim();
                saveWbState(true);
                commitText(wbTextPendingX, wbTextPendingY, prevText, wbDrawColor, wbBrushSize, true);
                wbFloatingTextInput.value = '';
            }

            wbTextPendingX = pos.x;
            wbTextPendingY = pos.y;

            wbFloatingTextInput.style.left = stageX + 'px';
            wbFloatingTextInput.style.top = stageY + 'px';
            wbFloatingTextInput.style.color = wbDrawColor;
            wbFloatingTextInput.style.borderColor = wbDrawColor;
            wbFloatingTextInput.style.caretColor = wbDrawColor;
            wbFloatingTextInput.value = '';
            wbFloatingTextInput.classList.remove('hidden');

            wbTextInputOpenedAt = Date.now();
            setTimeout(() => {
                wbFloatingTextInput.focus();
            }, 30);

            const commitAndClose = () => {
                const text = wbFloatingTextInput.value.trim();
                wbFloatingTextInput.classList.add('hidden');
                wbFloatingTextInput.onkeydown = null;
                wbFloatingTextInput.onblur = null;
                if (text) {
                    saveWbState(true);
                    commitText(wbTextPendingX, wbTextPendingY, text, wbDrawColor, wbBrushSize, true);
                    wbFloatingTextInput.value = '';
                }
            };

            wbFloatingTextInput.onkeydown = (ke) => {
                if (ke.key === 'Enter') {
                    ke.preventDefault();
                    commitAndClose();
                } else if (ke.key === 'Escape') {
                    ke.preventDefault();
                    wbFloatingTextInput.value = '';
                    wbFloatingTextInput.classList.add('hidden');
                }
            };

            wbFloatingTextInput.onblur = () => {
                if (Date.now() - wbTextInputOpenedAt < 350) return; // Prevent premature hide on open
                commitAndClose();
            };
            return;
        }

        if (wbActiveTool === 'laser') {
            isDrawing = true;
            handleLaserPoint(pos.x, pos.y, wbDrawColor, typeof getMyAlias === 'function' ? getMyAlias() : 'You');
            emitLaserPoint(pos.x, pos.y);
            return;
        }

        const isShape = ['line', 'arrow', 'rect', 'circle'].includes(wbActiveTool);
        if (isShape) {
            isDrawingShape = true;
            shapeStartX = pos.x;
            shapeStartY = pos.y;
            return;
        }

        // Pen, glow, highlighter, eraser
        saveWbState(true);
        isDrawing = true;
        lastX = pos.x;
        lastY = pos.y;
        drawLine(pos.x, pos.y, pos.x + 0.1, pos.y + 0.1, wbDrawColor, wbBrushSize, wbActiveTool, true);
    }

    function emitLaserPoint(x, y) {
        const now = Date.now();
        if (now - lastLaserEmitTime < 35) return; // 30fps throttle
        lastLaserEmitTime = now;
        const w = wbCanvas.width;
        const h = wbCanvas.height;
        if (!w || !h) return;

        const payload = {
            type: 'WHITEBOARD_LASER',
            x: x / w, y: y / h,
            color: wbDrawColor,
            peerName: typeof getMyAlias === 'function' ? getMyAlias() : 'Peer'
        };

        if (isHost) {
            connections.forEach(c => {
                if (c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                    c.send(payload);
                }
            });
        } else if (hostConnection && hostConnection.open) {
            hostConnection.send(payload);
        }
    }

    function onMove(e) {
        if (e.touches && e.touches.length === 2 && wbInitialTouchDist > 0) {
            const dist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
            if (dist > 0 && wbContainer) {
                const rect = wbContainer.getBoundingClientRect();
                const midX = ((e.touches[0].clientX + e.touches[1].clientX) / 2) - rect.left;
                const midY = ((e.touches[0].clientY + e.touches[1].clientY) / 2) - rect.top;
                setWbZoom(wbInitialZoom * (dist / wbInitialTouchDist), midX, midY);
            }
            return;
        }

        if (isWbPanning) {
            const clientX = (e.touches && e.touches.length > 0) ? e.touches[0].clientX : e.clientX;
            const clientY = (e.touches && e.touches.length > 0) ? e.touches[0].clientY : e.clientY;
            wbPanX = wbStartPanX + (clientX - wbStartMouseX);
            wbPanY = wbStartPanY + (clientY - wbStartMouseY);
            applyWbTransform();
            return;
        }

        const pos = getPos(e);

        if (wbActiveTool === 'laser' && isDrawing) {
            handleLaserPoint(pos.x, pos.y, wbDrawColor, typeof getMyAlias === 'function' ? getMyAlias() : 'You');
            emitLaserPoint(pos.x, pos.y);
            return;
        }

        if (isDrawingShape && wbOverlayCtx) {
            wbOverlayCtx.clearRect(0, 0, wbOverlayCanvas.width, wbOverlayCanvas.height);
            drawShapeOnCtx(wbOverlayCtx, wbActiveTool, shapeStartX, shapeStartY, pos.x, pos.y, wbDrawColor, wbBrushSize, true);
            return;
        }

        if (!isDrawing) return;
        drawLine(lastX, lastY, pos.x, pos.y, wbDrawColor, wbBrushSize, wbActiveTool, true);
        lastX = pos.x;
        lastY = pos.y;
    }

    function onUp(e) {
        if (isWbPanning) {
            isWbPanning = false;
            if (wbContainer) wbContainer.classList.remove('panning-active');
            return;
        }
        if (e && e.touches && e.touches.length < 2) {
            wbInitialTouchDist = 0;
        }

        if (isDrawingShape) {
            isDrawingShape = false;
            const pos = getPos(e);
            if (wbOverlayCtx) wbOverlayCtx.clearRect(0, 0, wbOverlayCanvas.width, wbOverlayCanvas.height);
            saveWbState(true);
            commitShape(wbActiveTool, shapeStartX, shapeStartY, pos.x, pos.y, wbDrawColor, wbBrushSize, wbActiveTool, true);
            return;
        }

        if (!isDrawing) return;
        isDrawing = false;
    }

    // Whiteboard Image Stamping System
    const btnWbStamp = document.getElementById('btn-wb-stamp');
    const wbStampFileInput = document.getElementById('wb-stamp-file-input');
    const wbStampDropOverlay = document.getElementById('wb-stamp-drop-overlay');

    window.stampImageOnWhiteboard = function(dataUrl, targetX, targetY, normW = null, normH = null, emit = true) {
        if (!wbCtx || !wbCanvas) return;
        const safeDataUrl = sanitizeWhiteboardImageUrl(dataUrl);
        if (!safeDataUrl) return;
        if (emit && !isHost && (!myPermissions || !myPermissions.whiteboard)) {
            showToast("Whiteboard permission required.", "warning");
            return;
        }
        initWbCanvasResolution();
        const img = new Image();
        img.onload = () => {
            saveWbState(true);
            let drawX, drawY, drawW, drawH;
            if (normW !== null && normH !== null) {
                drawX = targetX * wbCanvas.width;
                drawY = targetY * wbCanvas.height;
                drawW = normW * wbCanvas.width;
                drawH = normH * wbCanvas.height;
            } else {
                const maxW = wbCanvas.width * 0.70;
                const maxH = wbCanvas.height * 0.70;
                let scale = Math.min(maxW / img.width, maxH / img.height);
                if (scale > 1) scale = 1;
                drawW = img.width * scale;
                drawH = img.height * scale;
                drawX = Math.max(10, Math.min(wbCanvas.width - drawW - 10, targetX - drawW / 2));
                drawY = Math.max(10, Math.min(wbCanvas.height - drawH - 10, targetY - drawH / 2));
            }

            wbCtx.imageSmoothingEnabled = true;
            wbCtx.imageSmoothingQuality = 'high';
            wbCtx.drawImage(img, drawX, drawY, drawW, drawH);

            if (emit) {
                showToast("🖼️ Image stamped onto whiteboard!", "success");
                const payload = {
                    type: 'WHITEBOARD_STAMP',
                    image: safeDataUrl,
                    x: drawX / wbCanvas.width,
                    y: drawY / wbCanvas.height,
                    w: drawW / wbCanvas.width,
                    h: drawH / wbCanvas.height
                };
                if (isHost) {
                    connections.forEach(c => {
                        if (c.open && c.isAuthenticated && c.permissions && c.permissions.whiteboard) {
                            safeSend(c, payload);
                        }
                    });
                } else if (hostConnection && hostConnection.open) {
                    safeSend(hostConnection, payload);
                }
            }
        };
        img.src = safeDataUrl;
    };

    if (btnWbStamp && wbStampFileInput) {
        btnWbStamp.addEventListener('click', () => wbStampFileInput.click());
        wbStampFileInput.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (file && file.type.startsWith('image/')) {
                const reader = new FileReader();
                reader.onload = (re) => stampImageOnWhiteboard(re.target.result, WB_VIRTUAL_WIDTH / 2, WB_VIRTUAL_HEIGHT / 2);
                reader.readAsDataURL(file);
            }
            wbStampFileInput.value = '';
        });
    }

    if (wbContainer) {
        let wbDragCounter = 0;
        wbContainer.addEventListener('dragenter', (e) => {
            e.preventDefault();
            e.stopPropagation();
            wbDragCounter++;
            if (wbStampDropOverlay) wbStampDropOverlay.classList.remove('hidden');
        });
        wbContainer.addEventListener('dragleave', (e) => {
            e.preventDefault();
            e.stopPropagation();
            wbDragCounter--;
            if (wbDragCounter <= 0 && wbStampDropOverlay) {
                wbStampDropOverlay.classList.add('hidden');
                wbDragCounter = 0;
            }
        });
        wbContainer.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        });
        wbContainer.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            wbDragCounter = 0;
            if (wbStampDropOverlay) wbStampDropOverlay.classList.add('hidden');
            if (e.dataTransfer && e.dataTransfer.files) {
                const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
                if (files.length > 0) {
                    const pos = getPos(e);
                    const reader = new FileReader();
                    reader.onload = (re) => stampImageOnWhiteboard(re.target.result, pos.x, pos.y);
                    reader.readAsDataURL(files[0]);
                }
            }
        });
    }

    window.addEventListener('paste', (e) => {
        if (!whiteboardModal || whiteboardModal.classList.contains('hidden')) return;
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.clipboardData && e.clipboardData.items) {
            for (const item of e.clipboardData.items) {
                if (item.type.startsWith('image/')) {
                    const blob = item.getAsFile();
                    if (blob) {
                        const reader = new FileReader();
                        reader.onload = (re) => stampImageOnWhiteboard(re.target.result, WB_VIRTUAL_WIDTH / 2, WB_VIRTUAL_HEIGHT / 2);
                        reader.readAsDataURL(blob);
                        break;
                    }
                }
            }
        }
    });

    wbCanvas.addEventListener('mousedown', onDown);
    wbCanvas.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    
    wbCanvas.addEventListener('touchstart', (e) => { e.preventDefault(); onDown(e); }, { passive: false });
    wbCanvas.addEventListener('touchmove', (e) => { e.preventDefault(); onMove(e); }, { passive: false });
    window.addEventListener('touchend', onUp);
    window.addEventListener('touchcancel', onUp);

    if (wbFloatingTextInput) {
        wbFloatingTextInput.addEventListener('mousedown', (e) => e.stopPropagation());
        wbFloatingTextInput.addEventListener('pointerdown', (e) => e.stopPropagation());
        wbFloatingTextInput.addEventListener('click', (e) => e.stopPropagation());
        wbFloatingTextInput.addEventListener('touchstart', (e) => e.stopPropagation());
    }

    // Zoom & Pan Toolbar and HUD Controls
    const btnWbZoomIn = document.getElementById('btn-wb-zoom-in');
    const btnWbZoomOut = document.getElementById('btn-wb-zoom-out');
    const btnWbZoomReset = document.getElementById('btn-wb-zoom-reset');
    const btnWbHudZoomIn = document.getElementById('btn-wb-hud-zoom-in');
    const btnWbHudZoomOut = document.getElementById('btn-wb-hud-zoom-out');
    const wbHudZoomLevel = document.getElementById('wb-hud-zoom-level');
    const btnWbHudPan = document.getElementById('btn-wb-hud-pan');

    if (btnWbZoomIn) btnWbZoomIn.addEventListener('click', () => setWbZoom(wbZoom * 1.25));
    if (btnWbZoomOut) btnWbZoomOut.addEventListener('click', () => setWbZoom(wbZoom / 1.25));
    if (btnWbZoomReset) btnWbZoomReset.addEventListener('click', resetWbZoom);

    if (btnWbHudZoomIn) btnWbHudZoomIn.addEventListener('click', () => setWbZoom(wbZoom * 1.25));
    if (btnWbHudZoomOut) btnWbHudZoomOut.addEventListener('click', () => setWbZoom(wbZoom / 1.25));
    if (wbHudZoomLevel) wbHudZoomLevel.addEventListener('click', resetWbZoom);

    if (btnWbHudPan) {
        btnWbHudPan.addEventListener('click', () => {
            const panBtn = document.getElementById('btn-wb-tool-pan');
            if (wbActiveTool === 'pan') {
                const penBtn = document.querySelector('.wb-tool-btn[data-tool="pen"]');
                if (penBtn) penBtn.click();
            } else if (panBtn) {
                panBtn.click();
            }
        });
    }

    // Mouse wheel cursor-centered zoom
    if (wbContainer) {
        wbContainer.addEventListener('wheel', (e) => {
            if (!whiteboardModal || whiteboardModal.classList.contains('hidden')) return;
            e.preventDefault();
            const rect = wbContainer.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;
            const factor = e.deltaY < 0 ? 1.15 : 0.87;
            setWbZoom(wbZoom * factor, mouseX, mouseY);
        }, { passive: false });
    }
}
