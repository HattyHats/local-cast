// =========================================================================
// Local-Cast Module: In-Browser Code Runner & CLI Execution (js/code-runner.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// =========================================================================
// FEATURE 1: LIVE IN-BROWSER CODE RUNNER (QUICKPAD & HACKER CLI)
// =========================================================================

const btnPadRun = document.getElementById('btn-pad-run');
const padConsoleDrawer = document.getElementById('pad-console-drawer');
const padConsoleOutput = document.getElementById('pad-console-output');
const padConsoleRuntimeBadge = document.getElementById('pad-console-runtime-badge');
const padConsoleExecTime = document.getElementById('pad-console-exec-time');
const padConsoleBroadcast = document.getElementById('pad-console-broadcast');
const btnPadConsoleClear = document.getElementById('btn-pad-console-clear');
const btnPadConsoleClose = document.getElementById('btn-pad-console-close');

let pyodideInstance = null;
let pyodideLoadingPromise = null;
let activeJsWorker = null;

function appendPadConsoleLine(text, level = 'log', metaPrefix = '') {
    if (!padConsoleOutput) return;
    if (padConsoleDrawer && padConsoleDrawer.classList.contains('hidden')) {
        padConsoleDrawer.classList.remove('hidden');
    }
    const line = document.createElement('div');
    line.className = `pad-console-line ${level}`;
    const timestamp = new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    line.textContent = `[${timestamp}]${metaPrefix ? ' ' + metaPrefix : ''} ${text}`;
    padConsoleOutput.appendChild(line);
    padConsoleOutput.scrollTop = padConsoleOutput.scrollHeight;
}

function broadcastPadCodeOutput(fileName, runtime, lines, execMs) {
    if (!padConsoleBroadcast || !padConsoleBroadcast.checked) return;
    const senderName = (typeof getMyAlias === 'function') ? getMyAlias() : (isHost ? 'Host' : guestAlias);
    const payload = {
        type: 'PAD_CODE_OUTPUT',
        sender: senderName,
        fileName,
        runtime,
        lines,
        execMs
    };
    if (isHost) {
        connections.forEach(c => {
            if (c.open && c.isAuthenticated && c.permissions && c.permissions.scratchpad) {
                safeSend(c, payload);
            }
        });
    } else if (hostConnection && hostConnection.open) {
        safeSend(hostConnection, payload);
    }
}

function handleRemotePadCodeOutput(data) {
    if (!data || !Array.isArray(data.lines)) return;
    if (padConsoleDrawer && padConsoleDrawer.classList.contains('hidden')) {
        padConsoleDrawer.classList.remove('hidden');
    }
    if (padConsoleRuntimeBadge && data.runtime) {
        padConsoleRuntimeBadge.textContent = `${data.runtime} • ${data.sender || 'PEER'}`;
    }
    if (padConsoleExecTime && typeof data.execMs === 'number') {
        padConsoleExecTime.textContent = `(${data.execMs}ms by ${data.sender || 'Peer'})`;
    }
    appendPadConsoleLine(`⚡ ${data.sender || 'Peer'} executed ${data.fileName || 'script'} (${data.runtime || 'SANDBOX'}):`, 'remote');
    data.lines.forEach(item => {
        appendPadConsoleLine(item.text, item.level === 'error' ? 'error' : (item.level === 'warn' ? 'warn' : 'remote'), `[${data.sender || 'Peer'}]`);
    });
}

function runJavaScriptInWorker(code, timeoutMs = 5000) {
    return new Promise((resolve) => {
        if (activeJsWorker) {
            try { activeJsWorker.cleanup(true); } catch (e) {}
            activeJsWorker = null;
        }
        const startTime = performance.now();
        const logs = [];
        const MAX_JS_LOGS = 500;
        let logTruncated = false;
        let settled = false;
        const runToken = 'lc_js_' + Math.random().toString(36).slice(2) + '_' + Date.now();

        // Execute collaborator JS inside an opaque-origin sandboxed iframe
        // (sandbox="allow-scripts" WITHOUT allow-same-origin) + strict CSP so it
        // has ZERO access to Local-Cast's indexedDB, localStorage, cookies, DOM, or network.
        const iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.setAttribute('aria-hidden', 'true');
        iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;';

        const innerScript = `
            const TOKEN = ${JSON.stringify(runToken)};
            const MAX_LOGS = ${MAX_JS_LOGS};
            let sentLogs = 0;
            let activeWorker = null;
            let workerUrl = null;

            function postOut(msg) {
                try { parent.postMessage(Object.assign({ token: TOKEN }, msg), '*'); } catch (e) {}
            }
            function formatVal(v) {
                if (v === undefined) return 'undefined';
                if (v === null) return 'null';
                if (typeof v === 'object') {
                    try { return JSON.stringify(v, null, 2); } catch (e) { return String(v); }
                }
                return String(v);
            }
            function emitLog(level, text) {
                if (sentLogs < MAX_LOGS) {
                    sentLogs++;
                    postOut({ type: 'log', level, text });
                } else if (sentLogs === MAX_LOGS) {
                    sentLogs++;
                    postOut({ type: 'log', level: 'warn', text: '[Output truncated at ' + MAX_LOGS + ' lines]' });
                }
            }
            function cleanupInner() {
                if (activeWorker) {
                    try { activeWorker.terminate(); } catch (e) {}
                    activeWorker = null;
                }
                if (workerUrl) {
                    try { URL.revokeObjectURL(workerUrl); } catch (e) {}
                    workerUrl = null;
                }
            }

            async function runDirect(code) {
                const sendLog = (level, args) => emitLog(level, args.map(formatVal).join(' '));
                console.log = (...args) => sendLog('log', args);
                console.info = (...args) => sendLog('log', args);
                console.warn = (...args) => sendLog('warn', args);
                console.error = (...args) => sendLog('error', args);
                try {
                    const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
                    const fn = new AsyncFunction(code);
                    const result = await fn();
                    if (result !== undefined) sendLog('log', ['↵ Return:', result]);
                } catch (err) {
                    sendLog('error', [err && err.stack ? err.stack : String(err)]);
                }
                postOut({ type: 'done' });
            }

            window.addEventListener('message', (e) => {
                if (!e.data || e.data.token !== TOKEN) return;
                if (e.data.type === 'terminate') {
                    cleanupInner();
                    return;
                }
                if (e.data.type !== 'run') return;
                const userCode = String(e.data.code || '');
                // Prefer a Blob Worker inside this opaque-origin iframe so infinite
                // loops stay off the UI thread and can be terminated by watchdog.
                try {
                    const workerSrc = \`
                        const MAX_W_LOGS = ${MAX_JS_LOGS};
                        let wLogs = 0;
                        const formatVal = (v) => {
                            if (v === undefined) return 'undefined';
                            if (v === null) return 'null';
                            if (typeof v === 'object') {
                                try { return JSON.stringify(v, null, 2); } catch (e) { return String(v); }
                            }
                            return String(v);
                        };
                        const sendLog = (level, args) => {
                            if (wLogs < MAX_W_LOGS) {
                                wLogs++;
                                self.postMessage({ type: 'log', level, text: args.map(formatVal).join(' ') });
                            } else if (wLogs === MAX_W_LOGS) {
                                wLogs++;
                                self.postMessage({ type: 'log', level: 'warn', text: '[Output truncated at ' + MAX_W_LOGS + ' lines]' });
                            }
                        };
                        console.log = (...args) => sendLog('log', args);
                        console.info = (...args) => sendLog('log', args);
                        console.warn = (...args) => sendLog('warn', args);
                        console.error = (...args) => sendLog('error', args);
                        self.onmessage = async (ev) => {
                            try {
                                const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
                                const fn = new AsyncFunction(ev.data.code);
                                const result = await fn();
                                if (result !== undefined) sendLog('log', ['↵ Return:', result]);
                                self.postMessage({ type: 'done' });
                            } catch (err) {
                                sendLog('error', [err && err.stack ? err.stack : String(err)]);
                                self.postMessage({ type: 'done' });
                            }
                        };
                    \`;
                    const blob = new Blob([workerSrc], { type: 'application/javascript' });
                    workerUrl = URL.createObjectURL(blob);
                    activeWorker = new Worker(workerUrl);
                    activeWorker.onmessage = (wev) => {
                        const msg = wev.data;
                        if (!msg) return;
                        if (msg.type === 'log') {
                            emitLog(msg.level, msg.text);
                        } else if (msg.type === 'done') {
                            cleanupInner();
                            postOut({ type: 'done' });
                        }
                    };
                    activeWorker.onerror = (werr) => {
                        cleanupInner();
                        emitLog('error', (werr && werr.message) ? werr.message : 'Worker runtime error');
                        postOut({ type: 'done' });
                    };
                    activeWorker.postMessage({ code: userCode });
                } catch (workerErr) {
                    cleanupInner();
                    runDirect(userCode);
                }
            });
            postOut({ type: 'ready' });
        `;

        iframe.srcdoc = '<!DOCTYPE html><html><head><meta charset="utf-8">' +
            '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\' blob:; worker-src blob:; connect-src \'none\'; img-src \'none\'; frame-src \'none\';">' +
            '</head><body><script>' + innerScript.replace(/<\/script/gi, '<\\/script') + '<' + '/script></body></html>';

        let watchdog = null;
        const onMessage = (e) => {
            if (e.source !== iframe.contentWindow || !e.data || e.data.token !== runToken) return;
            const msg = e.data;
            if (msg.type === 'ready') {
                try {
                    iframe.contentWindow.postMessage({ type: 'run', token: runToken, code }, '*');
                } catch (err) {
                    logs.push({ level: 'error', text: 'Sandbox launch failed: ' + err.message });
                    runner.cleanup(false);
                }
            } else if (msg.type === 'log') {
                if (logs.length < MAX_JS_LOGS) {
                    logs.push({ level: msg.level, text: String(msg.text ?? '') });
                } else if (!logTruncated) {
                    logTruncated = true;
                    logs.push({ level: 'warn', text: `[Output truncated at ${MAX_JS_LOGS} lines]` });
                }
            } else if (msg.type === 'done') {
                runner.cleanup(false);
            }
        };

        const runner = {
            cleanup(superseded = false) {
                if (settled) return;
                settled = true;
                if (watchdog) {
                    clearTimeout(watchdog);
                    watchdog = null;
                }
                window.removeEventListener('message', onMessage);
                try {
                    if (iframe.contentWindow) {
                        iframe.contentWindow.postMessage({ type: 'terminate', token: runToken }, '*');
                    }
                } catch (e) {}
                if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
                if (activeJsWorker === runner) activeJsWorker = null;
                if (superseded) {
                    resolve({ logs: [{ level: 'warn', text: 'Execution superseded by new run.' }], execMs: 0 });
                } else {
                    resolve({ logs, execMs: Math.round(performance.now() - startTime) });
                }
            }
        };

        activeJsWorker = runner;
        window.addEventListener('message', onMessage);
        watchdog = setTimeout(() => {
            logs.push({ level: 'error', text: `⏱️ Execution terminated: Exceeded ${timeoutMs / 1000}s sandbox timeout (infinite loop protection).` });
            runner.cleanup(false);
        }, timeoutMs);

        document.body.appendChild(iframe);
    });
}

// Isolated Python 3 WASM Sandbox (Opaque-origin iframe + Web Worker + 5s timeout)
// Never runs Pyodide in the host window, preventing DOM/storage leaks and UI hangs.
let activePythonSandbox = null;

function runPythonInWasm(code, onStatus, timeoutMs = 5000, loadTimeoutMs = 30000) {
    return new Promise((resolve) => {
        if (activePythonSandbox) {
            try { activePythonSandbox.cleanup(true); } catch (e) {}
            activePythonSandbox = null;
        }
        const startTime = performance.now();
        const logs = [];
        const MAX_PY_LOGS = 400;
        let logTruncated = false;
        let settled = false;
        const runToken = 'py_' + Math.random().toString(36).slice(2) + '_' + Date.now();

        if (onStatus) onStatus('Booting isolated Python 3 WebAssembly sandbox (Pyodide)...');

        const iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none;';

        const pyodideBase = 'https://cdn.jsdelivr.net/pyodide/v0.25.0/full/';
        const innerScript = `
            const TOKEN = ${JSON.stringify(runToken)};
            const PY_BASE = ${JSON.stringify(pyodideBase)};
            const postOut = (payload) => {
                try { window.parent.postMessage(Object.assign({ token: TOKEN }, payload), '*'); } catch (e) {}
            };
            let activeWorker = null;
            let workerUrl = null;
            const cleanupInner = () => {
                if (activeWorker) { try { activeWorker.terminate(); } catch (e) {} activeWorker = null; }
                if (workerUrl) { try { URL.revokeObjectURL(workerUrl); } catch (e) {} workerUrl = null; }
            };
            window.addEventListener('message', (e) => {
                const data = e.data;
                if (!data || data.token !== TOKEN) return;
                if (data.type === 'terminate') { cleanupInner(); return; }
                if (data.type !== 'run') return;

                try {
                    const workerSrc = \`
                        const PY_BASE = \${JSON.stringify(PY_BASE)};
                        let pyodide = null;
                        self.onmessage = async (ev) => {
                            try {
                                try {
                                    importScripts(PY_BASE + 'pyodide.js');
                                    pyodide = await loadPyodide({ indexURL: PY_BASE });
                                } catch (error) {
                                    throw new Error('Failed to load Python runtime. Check your connection and access to cdn.jsdelivr.net, then retry.');
                                }
                                pyodide.setStdout({ batched: (s) => self.postMessage({ type: 'log', level: 'log', text: String(s) }) });
                                pyodide.setStderr({ batched: (s) => self.postMessage({ type: 'log', level: 'error', text: String(s) }) });
                                self.postMessage({ type: 'loaded' });
                                const result = await pyodide.runPythonAsync(ev.data.code);
                                if (result !== undefined && result !== null) {
                                    self.postMessage({ type: 'log', level: 'log', text: '↵ Return: ' + String(result) });
                                }
                                self.postMessage({ type: 'done' });
                            } catch (err) {
                                self.postMessage({ type: 'log', level: 'error', text: (err && err.message) ? err.message : String(err) });
                                self.postMessage({ type: 'done' });
                            }
                        };
                    \`;
                    const blob = new Blob([workerSrc], { type: 'application/javascript' });
                    workerUrl = URL.createObjectURL(blob);
                    activeWorker = new Worker(workerUrl);
                    activeWorker.onmessage = (wev) => {
                        const msg = wev.data;
                        if (!msg) return;
                        if (msg.type === 'loaded') {
                            postOut({ type: 'loaded' });
                        } else if (msg.type === 'log') {
                            postOut({ type: 'log', level: msg.level, text: msg.text });
                        } else if (msg.type === 'done') {
                            cleanupInner();
                            postOut({ type: 'done' });
                        }
                    };
                    activeWorker.onerror = (werr) => {
                        cleanupInner();
                        postOut({ type: 'log', level: 'error', text: 'Failed to load Python runtime: ' + ((werr && werr.message) || 'Worker error') });
                        postOut({ type: 'done' });
                    };
                    activeWorker.postMessage({ code: data.code });
                } catch (err) {
                    cleanupInner();
                    postOut({ type: 'log', level: 'error', text: 'Failed to load Python runtime: ' + (err && err.message ? err.message : String(err)) });
                    postOut({ type: 'done' });
                }
            });
            postOut({ type: 'ready' });
        `;

        iframe.srcdoc = '<!DOCTYPE html><html><head><meta charset="utf-8">' +
            '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\' \'wasm-unsafe-eval\' blob: https://cdn.jsdelivr.net; worker-src blob:; connect-src https://cdn.jsdelivr.net;">' +
            '</head><body><script>' + innerScript.replace(/<\/script/gi, '<\\/script') + '<' + '/script></body></html>';

        let execWatchdog = null;
        let loadWatchdog = null;

        const runner = {
            cleanup(superseded = false) {
                if (settled) return;
                settled = true;
                if (execWatchdog) { clearTimeout(execWatchdog); execWatchdog = null; }
                if (loadWatchdog) { clearTimeout(loadWatchdog); loadWatchdog = null; }
                window.removeEventListener('message', onMessage);
                try {
                    if (iframe.contentWindow) {
                        iframe.contentWindow.postMessage({ type: 'terminate', token: runToken }, '*');
                    }
                } catch (e) {}
                if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
                if (activePythonSandbox === runner) activePythonSandbox = null;
                if (superseded) {
                    resolve({ logs: [{ level: 'warn', text: 'Execution superseded by new run.' }], execMs: 0 });
                } else {
                    resolve({ logs, execMs: Math.round(performance.now() - startTime) });
                }
            }
        };

        const onMessage = (e) => {
            if (e.source !== iframe.contentWindow || !e.data || e.data.token !== runToken) return;
            const msg = e.data;
            if (msg.type === 'ready') {
                try {
                    iframe.contentWindow.postMessage({ type: 'run', token: runToken, code }, '*');
                } catch (err) {
                    logs.push({ level: 'error', text: 'Failed to load Python runtime: ' + err.message });
                    runner.cleanup(false);
                }
            } else if (msg.type === 'loaded') {
                if (loadWatchdog) { clearTimeout(loadWatchdog); loadWatchdog = null; }
                // Start the 5s execution timeout strictly AFTER Pyodide finishes loading!
                execWatchdog = setTimeout(() => {
                    logs.push({ level: 'error', text: `⏱️ Execution terminated: Exceeded the ${Math.round(timeoutMs / 1000)}s sandbox timeout (infinite loop protection).` });
                    runner.cleanup(false);
                }, timeoutMs);
            } else if (msg.type === 'log') {
                if (logs.length < MAX_PY_LOGS) {
                    logs.push({ level: msg.level || 'log', text: String(msg.text ?? '') });
                } else if (!logTruncated) {
                    logTruncated = true;
                    logs.push({ level: 'warn', text: `[Output truncated at ${MAX_PY_LOGS} lines]` });
                }
            } else if (msg.type === 'done') {
                runner.cleanup(false);
            }
        };

        activePythonSandbox = runner;
        window.addEventListener('message', onMessage);
        loadWatchdog = setTimeout(() => {
            logs.push({ level: 'error', text: 'Python runtime load timed out. Check internet connection and retry.' });
            runner.cleanup(false);
        }, loadTimeoutMs);

        document.body.appendChild(iframe);
    });
}

async function runActivePadCode() {
    if (typeof getActivePadFile !== 'function') return;
    const activeFile = getActivePadFile();
    const code = padEditor ? padEditor.value : (activeFile ? activeFile.content : '');
    const fileName = (activeFile && activeFile.name) ? activeFile.name : 'main.js';
    const lower = fileName.toLowerCase();

    if (padConsoleDrawer) padConsoleDrawer.classList.remove('hidden');

    // Detect language from extension or shebang/heuristics
    const isExplicitJs = /\.(m?js|cjs|ts|jsx|tsx)$/i.test(lower);
    const isPython = lower.endsWith('.py') || (!isExplicitJs && (code.trim().startsWith('#!/usr/bin/env python') || /^def\s+\w+\s*\(|^import\s+\w+|^from\s+\w+\s+import/m.test(code)));
    const isHtml = lower.endsWith('.html') || lower.endsWith('.htm');

    if (isHtml) {
        if (padConsoleRuntimeBadge) padConsoleRuntimeBadge.textContent = 'HTML SANDBOX';
        appendPadConsoleLine(`Rendering live HTML preview for ${fileName}...`, 'system');
        if (padPreviewPane) {
            padPreviewMode = true;
            padPreviewPane.classList.remove('hidden');
            if (padPreviewBtnText) padPreviewBtnText.textContent = 'EDITOR';
            if (btnPadPreview) {
                btnPadPreview.style.borderColor = 'var(--neon-green)';
                btnPadPreview.style.color = 'var(--neon-green)';
            }
            padPreviewPane.innerHTML = '';
            const iframe = document.createElement('iframe');
            iframe.setAttribute('sandbox', 'allow-scripts');
            iframe.style.cssText = 'width:100%; height:100%; border:none; background:#fff; border-radius:4px;';
            iframe.srcdoc = code;
            padPreviewPane.appendChild(iframe);
        }
        return;
    }

    if (isPython) {
        if (padConsoleRuntimeBadge) padConsoleRuntimeBadge.textContent = 'PYTHON 3 WASM';
        appendPadConsoleLine(`▶ Running ${fileName} in Python 3 WASM...`, 'system');
        const { logs, execMs } = await runPythonInWasm(code, (statusMsg) => {
            appendPadConsoleLine(statusMsg, 'system');
        });
        if (padConsoleExecTime) padConsoleExecTime.textContent = `(${execMs}ms)`;
        if (logs.length === 0) {
            appendPadConsoleLine('✓ Execution finished (no stdout output).', 'system');
        } else {
            logs.forEach(item => appendPadConsoleLine(item.text, item.level));
        }
        broadcastPadCodeOutput(fileName, 'PYTHON 3 WASM', logs.length ? logs : [{ level: 'log', text: '(Completed with no output)' }], execMs);
    } else {
        if (padConsoleRuntimeBadge) padConsoleRuntimeBadge.textContent = 'JS WORKER SANDBOX';
        appendPadConsoleLine(`▶ Running ${fileName} in isolated JS Web Worker...`, 'system');
        const { logs, execMs } = await runJavaScriptInWorker(code, 5000);
        if (padConsoleExecTime) padConsoleExecTime.textContent = `(${execMs}ms)`;
        if (logs.length === 0) {
            appendPadConsoleLine('✓ Execution finished (no console output).', 'system');
        } else {
            logs.forEach(item => appendPadConsoleLine(item.text, item.level));
        }
        broadcastPadCodeOutput(fileName, 'JS WORKER', logs.length ? logs : [{ level: 'log', text: '(Completed with no output)' }], execMs);
    }
}

if (btnPadRun) {
    btnPadRun.addEventListener('click', () => runActivePadCode());
}
if (btnPadConsoleClear) {
    btnPadConsoleClear.addEventListener('click', () => {
        if (padConsoleOutput) padConsoleOutput.innerHTML = '';
    });
}
if (btnPadConsoleClose) {
    btnPadConsoleClose.addEventListener('click', () => {
        if (padConsoleDrawer) padConsoleDrawer.classList.add('hidden');
    });
}
// This module loads before app.js, so read the editor element directly here
// (the app.js `padEditor` binding is not initialized yet at load time).
const padEditorEl = document.getElementById('pad-editor');
if (padEditorEl) {
    padEditorEl.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            runActivePadCode();
        }
    });
}

async function executeCliCodeSnippet(lang, code) {
    if (lang === 'py') {
        printCli('⚡ Executing Python 3 (Pyodide WASM)...', 'var(--neon-blue)');
        const { logs, execMs } = await runPythonInWasm(code, (msg) => printCli('  ' + msg, 'var(--text-muted)'));
        logs.forEach(l => printCli('  ' + l.text, l.level === 'error' ? 'var(--neon-red)' : 'var(--neon-green)'));
        printCli(`✓ Done in ${execMs}ms`, 'var(--text-muted)');
    } else {
        printCli('⚡ Executing JavaScript (Isolated Web Worker)...', 'var(--neon-blue)');
        const { logs, execMs } = await runJavaScriptInWorker(code, 5000);
        logs.forEach(l => printCli('  ' + l.text, l.level === 'error' ? 'var(--neon-red)' : 'var(--neon-green)'));
        printCli(`✓ Done in ${execMs}ms`, 'var(--text-muted)');
    }
}

async function executeCliFile(targetName) {
    // 1. Check QuickPad tabs first
    if (typeof nativePadState !== 'undefined' && Array.isArray(nativePadState.files)) {
        const padFile = nativePadState.files.find(f => f.name.toLowerCase() === targetName.toLowerCase() || f.id === targetName);
        if (padFile) {
            const isPy = padFile.name.toLowerCase().endsWith('.py');
            await executeCliCodeSnippet(isPy ? 'py' : 'js', padFile.content || '');
            return;
        }
    }
    // 2. Check Host VFS if Host
    if (isHost && vfs) {
        const curDir = vfs.findNode(cliCurrentDirId) || vfs.root;
        const match = (curDir.children || []).find(n => n.type === 'file' && (n.name.toLowerCase() === targetName.toLowerCase() || n.id === targetName)) || vfs.findNode(targetName);
        if (match && match.type === 'file') {
            const blob = await getDecryptedFileObj(match);
            const text = await blob.text();
            const isPy = match.name.toLowerCase().endsWith('.py');
            await executeCliCodeSnippet(isPy ? 'py' : 'js', text);
            return;
        }
    }
    printCli(`File "${targetName}" not found in QuickPad or current directory.`, 'var(--neon-red)');
}
