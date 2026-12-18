// =========================================================================
// Local-Cast Module: Hacker CLI Terminal (js/cli.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// --- HACKER CLI TERMINAL ---
const cliTerminal = document.getElementById('cli-terminal');
const cliInput = document.getElementById('cli-input');
const cliOutput = document.getElementById('cli-output');
const btnCloseCli = document.getElementById('btn-close-cli');
let cliCurrentDirId = 'root';

function printCli(text, color = '#39ff14') {
    if (!cliOutput) return;
    const span = document.createElement('span');
    span.style.color = color;
    span.innerText = text;
    cliOutput.appendChild(span);
    cliOutput.scrollTop = cliOutput.scrollHeight;
}

if (cliTerminal) {
    document.addEventListener('keydown', (e) => {
        if (e.key === '~' || e.key === '`') {
            const activeEl = document.activeElement;
            const tag = activeEl ? activeEl.tagName : '';
            if (activeEl && (tag === 'INPUT' || tag === 'TEXTAREA' || activeEl.isContentEditable) && activeEl !== cliInput) {
                return;
            }
            e.preventDefault();
            if (cliTerminal.classList.contains('hidden')) {
                cliTerminal.classList.remove('hidden');
                cliTerminal.style.display = 'flex';
                cliInput.focus();
                if (cliOutput.innerHTML === '') {
                    printCli('LOCAL-CAST // TERMINAL INITIALIZED', 'var(--neon-blue)');
                    printCli('Type "help" for a list of commands.', 'var(--text-muted)');
                }
            } else {
                cliTerminal.classList.add('hidden');
                cliTerminal.style.display = 'none';
            }
        }
    });

    if (btnCloseCli) {
        btnCloseCli.addEventListener('click', () => {
            cliTerminal.classList.add('hidden');
            cliTerminal.style.display = 'none';
        });
    }

    if (cliInput) {
        cliInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                const val = cliInput.value.trim();
                if (!val) return;
                cliInput.value = '';
                printCli('> ' + val, '#fff');
                
                const args = val.split(' ');
                const cmd = args[0].toLowerCase();
                
                try {
                    if (cmd === 'help') {
                        printCli('LOCAL-CAST TERMINAL COMMANDS:', 'var(--neon-blue)');
                        printCli('  ls           - List contents of current directory');
                        printCli('  cd <id>      - Change directory (or "cd .." to go up)');
                        printCli('  mkdir <name> - Create a new folder (Host only)');
                        printCli('  rm <id>      - Delete a file/folder (Host only)');
                        printCli('  run <name>   - Execute a QuickPad or VFS script (.js / .py)');
                        printCli('  js <code>    - Execute inline JavaScript in Web Worker sandbox');
                        printCli('  py <code>    - Execute inline Python 3 in Pyodide WASM sandbox');
                        printCli('  board        - Open P2P Collaborative CyberBoard (Kanban & Table)');
                        printCli('  swarm        - Display P2P Swarm Torrenting bitfield & cache stats');
                        printCli('  peers        - List connected peers');
                        printCli('  kick <id>    - Kick a connected peer (Host only)');
                        printCli('  whoami       - Print user identity & peer ID');
                        printCli('  clear        - Clear terminal output');
                    } else if (cmd === 'clear') {
                        cliOutput.innerHTML = '';
                    } else if (cmd === 'peers') {
                        if (isHost) {
                            if (!connections.length) {
                                printCli('No connected peers.', 'var(--text-muted)');
                            } else {
                                printCli('CONNECTED PEERS (' + connections.length + '):', 'var(--neon-blue)');
                                connections.forEach(c => {
                                    const alias = (c.profile && c.profile.name) ? c.profile.name : 'Guest';
                                    printCli('  ' + c.peer + ' [' + alias + ']', 'var(--neon-green)');
                                });
                            }
                        } else {
                            printCli('Host: ' + (hostConnection ? hostConnection.peer : 'Disconnected'), 'var(--neon-blue)');
                        }
                    } else if (cmd === 'kick') {
                        if (!isHost) {
                            printCli('Error: Only Host can kick peers.', 'var(--neon-red)');
                        } else {
                            const target = args[1];
                            if (!target) {
                                printCli('Usage: kick <peerId>', 'var(--text-muted)');
                            } else {
                                const conn = connections.find(c => c.peer === target || c.peer.startsWith(target));
                                if (conn) {
                                    try { conn.send({ type: 'KICK' }); } catch(e) {}
                                    try { conn.close(); } catch(e) {}
                                    printCli('Kicked peer: ' + conn.peer, 'var(--neon-green)');
                                } else {
                                    printCli('Peer not found: ' + target, 'var(--neon-red)');
                                }
                            }
                        }
                    } else if (cmd === 'whoami') {
                        printCli('ALIAS: ' + (typeof profile !== 'undefined' && profile.name ? profile.name : (typeof guestAlias !== 'undefined' ? guestAlias : 'HOST')), 'var(--neon-purple)');
                        printCli('ID: ' + (peer ? peer.id : 'N/A'), 'var(--neon-purple)');
                    } else if (cmd === 'ls') {
                        const findVfsNode = (id) => isHost ? vfs.findNode(id) : (id === 'root' ? clientVFS : findClientNode(clientVFS, id));
                        const currentDir = findVfsNode(cliCurrentDirId);
                        const children = (currentDir && currentDir.children) ? currentDir.children : [];
                        if (children.length === 0) {
                            printCli('  (empty directory)', 'var(--text-muted)');
                        } else {
                            children.forEach(c => {
                                const icon = c.type === 'folder' ? '[DIR]' : '     ';
                                printCli('  ' + icon + ' ' + c.id.substring(0,6) + '... | ' + c.name);
                            });
                        }
                    } else if (cmd === 'mkdir') {
                        if (!isHost) {
                            printCli('Error: Only Host can use mkdir in CLI currently.', 'var(--neon-red)');
                        } else {
                            const name = args.slice(1).join(' ') || 'New Folder';
                            const currentDir = vfs.findNode(cliCurrentDirId);
                            if (currentDir) {
                                const newFolder = {
                                    id: 'folder_' + Math.random().toString(36).substr(2, 9),
                                    name: name,
                                    type: 'folder',
                                    children: [],
                                    size: 0,
                                    createdAt: Date.now(),
                                    isVault: false
                                };
                                vfs.addNode(currentDir, newFolder);
                                saveVFSToDB();
                                renderHostExplorer();
                                broadcastTree();
                                printCli('Created directory: ' + name, 'var(--neon-green)');
                            }
                        }
                    } else if (cmd === 'cd') {
                        const findVfsNode = (id) => isHost ? vfs.findNode(id) : (id === 'root' ? clientVFS : findClientNode(clientVFS, id));
                        const targetId = args[1];
                        if (!targetId || targetId === '..') {
                            if (cliCurrentDirId === 'root') {
                                printCli('Already at root.', 'var(--neon-red)');
                            } else {
                                const current = findVfsNode(cliCurrentDirId);
                                cliCurrentDirId = (current && current.parent) ? current.parent.id : 'root';
                                printCli('Directory changed.');
                            }
                        } else {
                            const currentDir = findVfsNode(cliCurrentDirId);
                            const target = (currentDir && currentDir.children) ? currentDir.children.find(n => n.id === targetId || n.name === targetId) : null;
                            if (target && target.type === 'folder') {
                                cliCurrentDirId = target.id;
                                printCli('Changed directory to ' + target.name);
                            } else {
                                printCli('Directory not found.', 'var(--neon-red)');
                            }
                        }
                    } else if (cmd === 'rm') {
                        if (!isHost) {
                            printCli('Error: Only Host can rm in CLI currently.', 'var(--neon-red)');
                        } else {
                            const targetId = args[1];
                            if (targetId) {
                                const node = vfs.findNode(targetId);
                                if (node && node.parent) {
                                    node.parent.children = node.parent.children.filter(c => c.id !== targetId);
                                    saveVFSToDB();
                                    renderHostExplorer();
                                    broadcastTree();
                                    printCli('Item deleted: ' + (node.name || targetId), 'var(--neon-green)');
                                } else {
                                    printCli('Target not found or cannot delete root.', 'var(--neon-red)');
                                }
                            } else {
                                printCli('Missing target ID.', 'var(--neon-red)');
                            }
                        }
                    } else if (cmd === 'js') {
                        const code = val.slice(3).trim();
                        if (!code) {
                            printCli('Usage: js <javascript_code>', 'var(--neon-red)');
                        } else if (typeof executeCliCodeSnippet === 'function') {
                            executeCliCodeSnippet('js', code);
                        }
                    } else if (cmd === 'py') {
                        const code = val.slice(3).trim();
                        if (!code) {
                            printCli('Usage: py <python_code>', 'var(--neon-red)');
                        } else if (typeof executeCliCodeSnippet === 'function') {
                            executeCliCodeSnippet('py', code);
                        }
                    } else if (cmd === 'run') {
                        const targetName = args.slice(1).join(' ').trim();
                        if (!targetName) {
                            printCli('Usage: run <filename.js | filename.py>', 'var(--neon-red)');
                        } else if (typeof executeCliFile === 'function') {
                            executeCliFile(targetName);
                        }
                    } else if (cmd === 'board' || cmd === 'cyberboard') {
                        if (typeof openCyberboardModal === 'function') {
                            openCyberboardModal();
                            printCli('Opened CyberBoard.', 'var(--neon-green)');
                        }
                    } else if (cmd === 'swarm') {
                        printCli('⚡ P2P SWARM TORRENT ENGINE STATUS:', 'var(--neon-blue)');
                        printCli('  Direct Swarm Mesh Peers: ' + (typeof swarmConnections !== 'undefined' ? swarmConnections.length : 0));
                        printCli('  Known Remote Bitfields:  ' + (typeof swarmBitfields !== 'undefined' ? swarmBitfields.size : 0));
                        printCli('  Local Bitfields Tracked: ' + (typeof localFileBitfields !== 'undefined' ? localFileBitfields.size : 0));
                        printCli('  RAM Seeded Files Cache:  ' + (typeof seededSwarmFiles !== 'undefined' ? seededSwarmFiles.size : 0));
                    } else {
                        printCli('Command not found: ' + cmd, 'var(--neon-red)');
                    }
                } catch (err) {
                    printCli('Error executing command: ' + err.message, 'var(--neon-red)');
                }
            }
        });
    }
}
