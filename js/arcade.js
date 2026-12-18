// =========================================================================
// Local-Cast Module: P2P Arcade (Tic-Tac-Toe, Pong, Chess) (js/arcade.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// --- P2P ARCADE ---
const arcadeLobbyModal = document.getElementById('arcade-lobby-modal');
const btnCloseArcadeLobby = document.getElementById('btn-close-arcade-lobby');
const btnArcadeGames = document.querySelectorAll('.btn-arcade-game');
const arcadeLobbyTargetName = document.getElementById('arcade-lobby-target-name');

const arcadeModal = document.getElementById('arcade-modal');
const btnCloseArcade = document.getElementById('btn-close-arcade');
const arcadeGameTitle = document.getElementById('arcade-game-title');
const btnArcadeReset = document.getElementById('btn-arcade-reset');
const arcadeStatus = document.getElementById('arcade-status');

// Tic-Tac-Toe
const ticTacToeBoard = document.getElementById('tic-tac-toe-board');
const tttCells = document.querySelectorAll('.ttt-cell');
let arcadeBoard = ['', '', '', '', '', '', '', '', ''];

// Pong
const pongCanvas = document.getElementById('pong-canvas');
let pongCtx = null;
if (pongCanvas) pongCtx = pongCanvas.getContext('2d');
let pongState = {
    ballX: 300, ballY: 200, ballVX: 5, ballVY: 5,
    hostPaddleY: 150, guestPaddleY: 150,
    score1: 0, score2: 0,
    active: false, loopId: null
};
let myPongPaddle = 'host'; // 'host' or 'guest'

// Chess
const chessBoardEl = document.getElementById('chess-board');
let chessGame = null;
let myChessColor = 'w';
let selectedChessSquare = null;

// Global Arcade State
let currentGameType = null; // 'tictactoe', 'pong', 'chess'
let myArcadeMark = 'X'; // used for TTT and also side assignment (host/guest)
let currentArcadeTurn = 'X';
let arcadeOpponentId = null;
let arcadeOpponentAlias = 'Opponent';
let isArcadeActive = false;

function renderArcadeBoard() {
    tttCells.forEach((cell, idx) => {
        cell.innerText = arcadeBoard[idx];
        cell.style.color = arcadeBoard[idx] === 'X' ? 'var(--neon-pink)' : 'var(--neon-blue)';
    });
    
    if (checkArcadeWin('X')) {
        arcadeStatus.innerText = myArcadeMark === 'X' ? 'YOU WIN!' : (arcadeOpponentAlias + ' WINS!');
    } else if (checkArcadeWin('O')) {
        arcadeStatus.innerText = myArcadeMark === 'O' ? 'YOU WIN!' : (arcadeOpponentAlias + ' WINS!');
    } else if (!arcadeBoard.includes('')) {
        arcadeStatus.innerText = 'DRAW!';
    } else {
        arcadeStatus.innerText = currentArcadeTurn === myArcadeMark ? 'YOUR TURN' : (arcadeOpponentAlias + "'S TURN");
    }
}

function checkArcadeWin(mark) {
    const wins = [
        [0,1,2], [3,4,5], [6,7,8], // rows
        [0,3,6], [1,4,7], [2,5,8], // cols
        [0,4,8], [2,4,6]           // diags
    ];
    return wins.some(combo => combo.every(idx => arcadeBoard[idx] === mark));
}

function openArcade(gameType, opponentId, mark, opponentAlias = 'Opponent') {
    currentGameType = gameType;
    arcadeOpponentId = opponentId;
    arcadeOpponentAlias = opponentAlias;
    myArcadeMark = mark;
    isArcadeActive = true;
    if (pongState) {
        pongState.active = false;
        if (pongState.loopId) {
            cancelAnimationFrame(pongState.loopId);
            pongState.loopId = null;
        }
    }
    
    // Hide all boards first (including NES emulator if open)
    if (typeof window.stopSwarmEmulator === 'function') window.stopSwarmEmulator();
    const emuContainer = document.getElementById('emulator-container');
    if (emuContainer) emuContainer.classList.add('hidden');
    if (btnArcadeReset) btnArcadeReset.classList.remove('hidden');
    ticTacToeBoard.classList.add('hidden');
    pongCanvas.classList.add('hidden');
    chessBoardEl.classList.add('hidden');
    
    if (gameType === 'tictactoe') {
        arcadeGameTitle.innerText = 'NEON-TAC-TOE';
        arcadeBoard = ['', '', '', '', '', '', '', '', ''];
        currentArcadeTurn = 'X';
        ticTacToeBoard.classList.remove('hidden');
        renderArcadeBoard();
    } else if (gameType === 'pong') {
        arcadeGameTitle.innerText = 'CYBER-PONG';
        pongCanvas.classList.remove('hidden');
        myPongPaddle = (mark === 'X' ? 'host' : 'guest'); // X is inviter, O is invitee
        startPong();
    } else if (gameType === 'chess') {
        arcadeGameTitle.innerText = 'HOLO-CHESS';
        chessBoardEl.classList.remove('hidden');
        myChessColor = (mark === 'X' ? 'w' : 'b'); // X is inviter (white), O is invitee (black)
        startChess();
    }
    
    if (arcadeModal) arcadeModal.classList.remove('hidden');
}

// ----------------------------------------------------
// PONG LOGIC
// ----------------------------------------------------
function startPong() {
    if (pongState && pongState.loopId) {
        cancelAnimationFrame(pongState.loopId);
    }
    pongState = {
        ballX: 300, ballY: 200, ballVX: 5, ballVY: 5,
        hostPaddleY: 150, guestPaddleY: 150,
        score1: 0, score2: 0,
        active: true, loopId: null
    };
    arcadeStatus.innerText = 'USE UP/DOWN ARROWS, MOUSE OR TOUCH';
    
    if (!window._pongKeyHandlerAttached) {
        window._pongKeyHandlerAttached = true;
        window.addEventListener('keydown', (e) => {
            if (!pongState || !pongState.active || currentGameType !== 'pong') return;
            if (!arcadeModal || arcadeModal.classList.contains('hidden')) return;
            if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
                e.preventDefault();
                if (myPongPaddle === 'host') pongState.hostPaddleY = Math.max(0, pongState.hostPaddleY - 22);
                else pongState.guestPaddleY = Math.max(0, pongState.guestPaddleY - 22);
                sendPongMove();
            } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
                e.preventDefault();
                if (myPongPaddle === 'host') pongState.hostPaddleY = Math.min(300, pongState.hostPaddleY + 22);
                else pongState.guestPaddleY = Math.min(300, pongState.guestPaddleY + 22);
                sendPongMove();
            }
        });
    }

    pongCanvas.onmousemove = (e) => {
        if(!pongState.active) return;
        const rect = pongCanvas.getBoundingClientRect();
        const scaleY = rect.height ? (pongCanvas.height / rect.height) : 1;
        const y = (e.clientY - rect.top) * scaleY - 50; // 50 is half paddle height
        if (myPongPaddle === 'host') pongState.hostPaddleY = Math.max(0, Math.min(300, y));
        else pongState.guestPaddleY = Math.max(0, Math.min(300, y));
        sendPongMove();
    };
    pongCanvas.ontouchmove = (e) => {
        if(!pongState.active) return;
        e.preventDefault();
        const rect = pongCanvas.getBoundingClientRect();
        const scaleY = rect.height ? (pongCanvas.height / rect.height) : 1;
        const y = (e.touches[0].clientY - rect.top) * scaleY - 50;
        if (myPongPaddle === 'host') pongState.hostPaddleY = Math.max(0, Math.min(300, y));
        else pongState.guestPaddleY = Math.max(0, Math.min(300, y));
        sendPongMove();
    };
    
    if (myPongPaddle === 'host') {
        // Host runs the physics loop
        pongState.loopId = requestAnimationFrame(pongPhysicsLoop);
    } else {
        // Guest just renders
        pongState.loopId = requestAnimationFrame(pongRenderLoop);
    }
}

function sendPongMove() {
    const moveData = { type: 'ARCADE_MOVE', gameType: 'pong', paddleY: myPongPaddle === 'host' ? pongState.hostPaddleY : pongState.guestPaddleY };
    sendArcadeData(moveData);
}

function sendArcadeData(data) {
    const payload = (data && typeof data === 'object' && !data.fromId && typeof peer !== 'undefined' && peer && peer.id)
        ? { ...data, fromId: peer.id }
        : data;
    if (isHost) {
        const opponent = connections.find(c => c.peer === arcadeOpponentId && c.open && c.isAuthenticated);
        if (opponent) safeSend(opponent, payload);
    } else {
        if (hostConnection && hostConnection.open) {
            if (arcadeOpponentId === hostConnection.peer) {
                safeSend(hostConnection, payload);
            } else {
                safeSend(hostConnection, { type: 'ARCADE_RELAY', targetId: arcadeOpponentId, data: payload });
            }
        }
    }
}

function pongPhysicsLoop() {
    if (!pongState.active) return;
    
    pongState.ballX += pongState.ballVX;
    pongState.ballY += pongState.ballVY;
    
    // Top/Bottom bounce
    if (pongState.ballY <= 0) {
        pongState.ballY = 0;
        pongState.ballVY = Math.abs(pongState.ballVY);
    } else if (pongState.ballY >= 390) {
        pongState.ballY = 390;
        pongState.ballVY = -Math.abs(pongState.ballVY);
    }
    
    // Paddle bounce (Host is Left, Guest is Right)
    // Left paddle
    if (pongState.ballX <= 20 && pongState.ballX >= 10 && pongState.ballY + 10 >= pongState.hostPaddleY && pongState.ballY <= pongState.hostPaddleY + 100) {
        pongState.ballVX = Math.abs(pongState.ballVX);
        pongState.ballVY = (pongState.ballY - (pongState.hostPaddleY + 50)) * 0.1;
    }
    // Right paddle
    if (pongState.ballX >= 570 && pongState.ballX <= 580 && pongState.ballY + 10 >= pongState.guestPaddleY && pongState.ballY <= pongState.guestPaddleY + 100) {
        pongState.ballVX = -Math.abs(pongState.ballVX);
        pongState.ballVY = (pongState.ballY - (pongState.guestPaddleY + 50)) * 0.1;
    }
    
    // Scoring
    if (pongState.ballX < 0) { pongState.score2++; resetPongBall(); }
    if (pongState.ballX > 600) { pongState.score1++; resetPongBall(); }
    
    // Sync to guest at a stable rate (we can sync every frame or every few frames. For local p2p, every frame is usually fine if network is good, otherwise we'd decouple. Let's do every frame for now).
    sendArcadeData({ 
        type: 'ARCADE_MOVE', gameType: 'pong_sync', 
        ballX: pongState.ballX, ballY: pongState.ballY, 
        ballVX: pongState.ballVX, ballVY: pongState.ballVY,
        score1: pongState.score1, score2: pongState.score2,
        hostPaddleY: pongState.hostPaddleY // also sync host paddle so guest sees it
    });
    
    renderPong();
    pongState.loopId = requestAnimationFrame(pongPhysicsLoop);
}

function pongRenderLoop() {
    if (!pongState.active) return;
    renderPong();
    pongState.loopId = requestAnimationFrame(pongRenderLoop);
}

function resetPongBall() {
    pongState.ballX = 300;
    pongState.ballY = 200;
    pongState.ballVX = (Math.random() > 0.5 ? 5 : -5);
    pongState.ballVY = (Math.random() * 6) - 3;
}

function renderPong() {
    if (!pongCtx) return;
    pongCtx.fillStyle = '#000';
    pongCtx.fillRect(0, 0, 600, 400);
    
    pongCtx.fillStyle = '#39ff14';
    pongCtx.fillRect(10, pongState.hostPaddleY, 10, 100);
    pongCtx.fillRect(580, pongState.guestPaddleY, 10, 100);
    
    // Ball is 10x10
    pongCtx.fillRect(pongState.ballX, pongState.ballY, 10, 10);
    
    pongCtx.font = '24px monospace';
    pongCtx.fillText(pongState.score1, 150, 50);
    pongCtx.fillText(pongState.score2, 450, 50);
    
    // Center line
    for(let i=0; i<400; i+=20) {
        pongCtx.fillRect(299, i, 2, 10);
    }
}

// ----------------------------------------------------
// CHESS LOGIC
// ----------------------------------------------------
async function startChess() {
    if (typeof Chess === 'undefined' && window.LocalCastLazyLoader) {
        if (arcadeStatus) arcadeStatus.innerText = 'Loading Chess engine...';
        try {
            await window.LocalCastLazyLoader.load('chess');
        } catch (err) {
            if (arcadeStatus) arcadeStatus.innerText = 'Chess engine failed to load (offline or blocked).';
            return;
        }
    }
    if (typeof Chess === 'undefined') {
        arcadeStatus.innerText = 'Chess library not loaded!';
        return;
    }
    chessGame = new Chess();
    selectedChessSquare = null;
    arcadeStatus.innerText = myChessColor === 'w' ? 'YOUR TURN (WHITE)' : (arcadeOpponentAlias + "'S TURN (WHITE)");
    renderChess();
}

function renderChess() {
    if (!chessGame || !chessBoardEl) return;
    chessBoardEl.innerHTML = '';
    const board = chessGame.board(); // 8x8 array
    
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            // If playing black, flip the board rendering
            const renderR = myChessColor === 'b' ? 7 - r : r;
            const renderC = myChessColor === 'b' ? 7 - c : c;
            const sq = board[renderR][renderC];
            
            const files = 'abcdefgh';
            const squareName = files[renderC] + (8 - renderR);
            
            const cell = document.createElement('div');
            cell.style.width = '100%';
            cell.style.height = '100%';
            cell.style.display = 'flex';
            cell.style.justifyContent = 'center';
            cell.style.alignItems = 'center';
            cell.style.fontSize = '2rem';
            cell.style.cursor = 'pointer';
            
            const isLight = (renderR + renderC) % 2 === 0;
            cell.style.backgroundColor = isLight ? '#eee' : '#555';
            
            if (selectedChessSquare === squareName) {
                cell.style.backgroundColor = 'var(--neon-pink)';
            }
            
            if (sq) {
                // Map to unicode
                const pieceMap = {
                    'p': '♟', 'n': '♞', 'b': '♝', 'r': '♜', 'q': '♛', 'k': '♚',
                    'P': '♙', 'N': '♘', 'B': '♗', 'R': '♖', 'Q': '♕', 'K': '♔'
                };
                const key = sq.color === 'w' ? sq.type.toUpperCase() : sq.type;
                cell.innerText = pieceMap[key];
                cell.style.color = sq.color === 'w' ? '#fff' : '#000';
                if (sq.color === 'w') cell.style.textShadow = '0 0 2px #000';
            }
            
            cell.addEventListener('click', () => handleChessClick(squareName));
            chessBoardEl.appendChild(cell);
        }
    }
    
    // Check status
    if (chessGame.in_checkmate()) {
        arcadeStatus.innerText = 'CHECKMATE! ' + (chessGame.turn() === myChessColor ? (arcadeOpponentAlias + ' WINS!') : 'YOU WIN!');
    } else if (chessGame.in_draw() || chessGame.in_stalemate()) {
        arcadeStatus.innerText = 'DRAW!';
    } else if (chessGame.in_check()) {
        arcadeStatus.innerText = 'CHECK! ' + (chessGame.turn() === myChessColor ? 'YOUR TURN' : (arcadeOpponentAlias + "'S TURN"));
    } else {
        arcadeStatus.innerText = chessGame.turn() === myChessColor ? 'YOUR TURN' : (arcadeOpponentAlias + "'S TURN");
    }
}

function handleChessClick(square) {
    if (!chessGame || chessGame.turn() !== myChessColor) return; // Not my turn
    
    if (selectedChessSquare) {
        if (selectedChessSquare === square) {
            selectedChessSquare = null;
            renderChess();
            return;
        }
        // Try to move
        const move = chessGame.move({
            from: selectedChessSquare,
            to: square,
            promotion: 'q' // Always promote to queen for simplicity
        });
        
        if (move) {
            // Valid move!
            selectedChessSquare = null;
            renderChess();
            sendArcadeData({ type: 'ARCADE_MOVE', gameType: 'chess', fen: chessGame.fen() });
        } else {
            // Only select another square if it contains one of our own pieces
            const piece = chessGame.get(square);
            selectedChessSquare = (piece && piece.color === myChessColor) ? square : null;
            renderChess();
        }
    } else {
        const piece = chessGame.get(square);
        if (piece && piece.color === myChessColor) {
            selectedChessSquare = square;
            renderChess();
        }
    }
}

function getMyAlias() {
    return (typeof profile !== 'undefined' && profile && profile.name) ? profile.name : ((typeof guestAlias !== 'undefined' && guestAlias) ? guestAlias : 'HOST');
}

async function handleArcadeNetwork(data) {
    if (!data || typeof data !== 'object') return;
    const senderId = data.fromId || (!isHost && typeof hostConnection !== 'undefined' && hostConnection ? hostConnection.peer : null);
    const isCurrentOpponent = !!(isArcadeActive && arcadeOpponentId && senderId === arcadeOpponentId);

    if (data.type === 'ARCADE_INVITE') {
        const inviterName = data.fromAlias || (senderId ? senderId.substring(0, 6) : "Peer");
        const gameName = data.gameType === 'pong' ? 'Cyber-Pong' : (data.gameType === 'chess' ? 'Holo-Chess' : 'Neon-Tac-Toe');
        
        const accepted = await cyberConfirm("Arcade match request from " + inviterName + " to play " + gameName + ". Accept challenge?", "P2P ARCADE CHALLENGE");
        if (accepted) {
            if (isHost) {
                const opponent = connections.find(c => c.peer === senderId && c.open && c.isAuthenticated);
                if (opponent) safeSend(opponent, { type: 'ARCADE_ACCEPT', gameType: data.gameType, fromId: peer.id, fromAlias: getMyAlias() });
            } else {
                if (hostConnection && hostConnection.open) safeSend(hostConnection, { type: 'ARCADE_RELAY', targetId: senderId, data: { type: 'ARCADE_ACCEPT', gameType: data.gameType, fromId: peer.id, fromAlias: getMyAlias() } });
            }
            openArcade(data.gameType, senderId, 'O', data.fromAlias || 'Opponent');
        } else {
            if (isHost) {
                const opponent = connections.find(c => c.peer === senderId && c.open && c.isAuthenticated);
                if (opponent) safeSend(opponent, { type: 'ARCADE_DECLINE', fromId: peer.id });
            } else {
                if (hostConnection && hostConnection.open) safeSend(hostConnection, { type: 'ARCADE_RELAY', targetId: senderId, data: { type: 'ARCADE_DECLINE', fromId: peer.id } });
            }
        }
    } else if (data.type === 'ARCADE_ACCEPT') {
        showToast((data.fromAlias || 'Opponent') + " accepted!");
        openArcade(data.gameType, senderId, 'X', data.fromAlias || 'Opponent');
    } else if (data.type === 'ARCADE_DECLINE') {
        if (data.reason === 'closed') {
            if (!isCurrentOpponent) return;
            showToast((arcadeOpponentAlias || 'Opponent') + " left the Arcade match.", "info");
            if (arcadeModal) arcadeModal.classList.add('hidden');
            isArcadeActive = false;
            pongState.active = false;
            if (pongState.loopId) cancelAnimationFrame(pongState.loopId);
            pongState.loopId = null;
        } else {
            await cyberAlert("Arcade match request was declined.", "ARCADE STATUS");
        }
    } else if (data.type === 'ARCADE_MOVE') {
        if (!isCurrentOpponent) return;
        if (data.gameType === 'tictactoe') {
            if (!Array.isArray(data.board) || data.board.length !== 9 || !data.board.every(cell => cell === '' || cell === 'X' || cell === 'O')) return;
            if (data.turn !== 'X' && data.turn !== 'O') return;
            arcadeBoard = data.board.slice();
            currentArcadeTurn = data.turn;
            renderArcadeBoard();
        } else if (data.gameType === 'pong') {
            if (typeof data.paddleY !== 'number' || !Number.isFinite(data.paddleY)) return;
            if (myPongPaddle === 'host') pongState.guestPaddleY = data.paddleY;
            else pongState.hostPaddleY = data.paddleY;
        } else if (data.gameType === 'pong_sync') {
            if (myPongPaddle === 'guest' && typeof data.ballX === 'number' && typeof data.ballY === 'number') {
                pongState.ballX = data.ballX;
                pongState.ballY = data.ballY;
                pongState.ballVX = data.ballVX;
                pongState.ballVY = data.ballVY;
                pongState.score1 = data.score1;
                pongState.score2 = data.score2;
                pongState.hostPaddleY = data.hostPaddleY;
            }
        } else if (data.gameType === 'chess') {
            if (chessGame && typeof data.fen === 'string') {
                try {
                    if (chessGame.load(data.fen)) {
                        selectedChessSquare = null;
                        renderChess();
                    }
                } catch (e) {}
            }
        }
    } else if (data.type === 'ARCADE_RESET') {
        if (!isCurrentOpponent) return;
        if (currentGameType === 'tictactoe') {
            arcadeBoard = ['', '', '', '', '', '', '', '', ''];
            currentArcadeTurn = 'X';
            renderArcadeBoard();
        } else if (currentGameType === 'pong') {
            resetPongBall();
            pongState.score1 = 0;
            pongState.score2 = 0;
        } else if (currentGameType === 'chess') {
            selectedChessSquare = null;
            if (chessGame) chessGame.reset();
            renderChess();
        }
    }
}

if (btnCloseArcade) {
    btnCloseArcade.addEventListener('click', () => {
        if (typeof window.stopSwarmEmulator === 'function') window.stopSwarmEmulator();
        if (isArcadeActive && arcadeOpponentId) {
            sendArcadeData({ type: 'ARCADE_DECLINE', fromId: peer ? peer.id : null, reason: 'closed' });
        }
        arcadeModal.classList.add('hidden');
        isArcadeActive = false;
        pongState.active = false;
        if (pongState.loopId) cancelAnimationFrame(pongState.loopId);
    });
}

tttCells.forEach((cell, idx) => {
    cell.addEventListener('click', () => {
        if (!isArcadeActive || currentArcadeTurn !== myArcadeMark || arcadeBoard[idx] !== '') return;
        if (checkArcadeWin('X') || checkArcadeWin('O')) return;
        
        arcadeBoard[idx] = myArcadeMark;
        currentArcadeTurn = myArcadeMark === 'X' ? 'O' : 'X';
        renderArcadeBoard();
        
        const moveData = { type: 'ARCADE_MOVE', gameType: 'tictactoe', board: arcadeBoard, turn: currentArcadeTurn };
        sendArcadeData(moveData);
    });
});

if (btnArcadeReset) {
    btnArcadeReset.addEventListener('click', () => {
        const resetData = { type: 'ARCADE_RESET', gameType: currentGameType };
        if (currentGameType === 'tictactoe') {
            arcadeBoard = ['', '', '', '', '', '', '', '', ''];
            currentArcadeTurn = 'X';
            renderArcadeBoard();
        } else if (currentGameType === 'pong') {
            resetPongBall();
            pongState.score1 = 0;
            pongState.score2 = 0;
        } else if (currentGameType === 'chess') {
            selectedChessSquare = null;
            if (chessGame) chessGame.reset();
            renderChess();
        }
        
        sendArcadeData(resetData);
    });
}

if (btnCloseArcadeLobby) {
    btnCloseArcadeLobby.addEventListener('click', () => {
        arcadeLobbyModal.classList.add('hidden');
    });
}

btnArcadeGames.forEach(btn => {
    btn.addEventListener('click', () => {
        const gameType = btn.getAttribute('data-game');
        arcadeLobbyModal.classList.add('hidden');
        
        // Send Invite
        if (!currentRadarGuestId) return;
        if (isHost) {
            const opponent = connections.find(c => c.peer === currentRadarGuestId);
            if (opponent) opponent.send({ type: 'ARCADE_INVITE', gameType: gameType, fromId: peer.id, fromAlias: getMyAlias() });
        } else {
            if (hostConnection) hostConnection.send({ type: 'ARCADE_RELAY', targetId: currentRadarGuestId, data: { type: 'ARCADE_INVITE', gameType: gameType, fromId: peer.id, fromAlias: getMyAlias() } });
        }
        showToast("Arcade Invite sent to " + currentRadarGuestAlias + "!");
        const radarGuestModal = document.getElementById('radar-guest-modal');
        if (radarGuestModal) radarGuestModal.classList.add('hidden');
    });
});

// Add 'Invite to Arcade' to Guest Control Modal
const btnRadarArcade = document.getElementById('btn-radar-arcade');
if (btnRadarArcade) {
    btnRadarArcade.addEventListener('click', () => {
        if (!currentRadarGuestId) return;
        if (arcadeLobbyTargetName) arcadeLobbyTargetName.innerText = currentRadarGuestAlias;
        arcadeLobbyModal.classList.remove('hidden');
    });
}
