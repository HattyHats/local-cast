# 🌐 LOCAL-CAST v4.0 // Verified Peer-to-Peer File Sharing & Decentralized WebOS

[![Version](https://img.shields.io/badge/Version-v4.0-35E69B.svg)](https://local-cast.org)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![WebRTC](https://img.shields.io/badge/WebRTC-Peer--to--Peer-00f0ff.svg)](https://webrtc.org/)
[![Cryptography](https://img.shields.io/badge/Crypto-AES--GCM--256%20%7C%20ECDH%20P--256-39ff14.svg)](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API)
[![Biometrics](https://img.shields.io/badge/Biometrics-WebAuthn%20%7C%20FIDO2-ff007f.svg)](https://developer.mozilla.org/en-US/docs/Web/API/Web_Authentication_API)
[![Screen Share](https://img.shields.io/badge/Screen%20Share-P2P%201080p30-b026ff.svg)](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Capture_API)
[![PWA](https://img.shields.io/badge/PWA-Installable%20%26%20Share%20Target-yellow.svg)](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps)
[![WebGL](https://img.shields.io/badge/3D%20Engine-Three.js-00f0ff.svg)](https://threejs.org/)

**Local-Cast** is a serverless, zero-storage, browser-native operating system engineered for decentralized file sharing, swarm torrent distribution, multi-sig secure vaults, real-time code execution, collaborative project boards, synchronized media watch parties, multiplayer gaming, low-latency screen sharing, and 3D spatial cyberspace telemetry. 

Built entirely with standard web primitives (WebRTC DataChannels, WebRTC MediaStreams, Web Crypto API, WebAuthn, Web Workers, WebAssembly, IndexedDB, Three.js, and PWA Service Workers), Local-Cast requires **no accounts**, **no central application servers**, and **no cloud file database**. “Zero-storage” means no server-side file storage: the app intentionally keeps your VFS and transfer cache in local IndexedDB/localStorage, and sends files peer-to-peer over encrypted tunnels. The page does load third-party Google Fonts and ad scripts (Affizy/TinyAdz); those requests are not analytics telemetry, but they are external network requests.

---

## Guided transfers

Start with **Send** to add files and get an invite, or **Receive** to join someone’s invite. Pairing and file arrival are shown separately. If a connection stalls, Local-Cast explains what to try next; the full diagnostics and Advanced view are still available.

## ⚡ Core Architectural Capabilities

### 🚀 1. Decentralized Swarm Torrents (P2P BitTorrent Mesh)
* **High-Throughput 60 KB Chunking:** Files are divided into 60 KB application chunks (`60 * 1024` bytes) and pipelined through a 2 MB WebRTC DataChannel buffer for high throughput with bounded memory use.
* **True Multi-Peer Chunk Stitching & RAM Seeder Cache (v3.5):** Up to 12 concurrent chunk requests are fetched across the Host and connected Guest peers simultaneously. When any Guest finishes downloading a file, it automatically caches the assembled file in a bounded 150 MB LRU RAM Seeder Cache (`seededSwarmFiles`) and advertises full bitfield availability (`SWARM_HAVES`) to both direct mesh peers and via Host relay—multiplying room bandwidth as more peers join.
* **Live Bitfield Chunk Matrix:** A real-time visual grid displays the exact status of every individual chunk (`pending`, `downloading`, `cached`) as it streams across the mesh.
* **Resumable IndexedDB Cache:** Chunks are saved locally in an indexed database (`swarmChunks`). If a connection is interrupted, transfers resume instantly from the last received chunk without restarting.
* **Real-Time Swarm Telemetry:** Live active peer source counters (`⚡ N Swarm Sources`), dynamic ETA calculations, and download speed rate trackers.

### 🔐 2. Multi-Sig "Nuclear" Vaults & Network-Zero-Knowledge Security
* **Consensus Voting Protocol:** Mark confidential folders as "Nuclear Vaults". Unlocking requires dynamic cryptographic authorization and a synchronized quorum vote from connected peers.
* **Dynamic Quorum Threshold:** Automatically configures a 1-approval quorum for 2-peer rooms (Host + Guest), or allows the Host to select a custom $M$-of-$N$ threshold for larger mesh swarms.
* **Dynamic PIN & Enter-Key Authorization:** Quick PIN-protected access with synchronized voting prompts across the mesh and Enter-key submission.
* **Biometric Hardware Authentication (WebAuthn / Passkeys):** Use Touch ID, Face ID, Windows Hello, or a FIDO2 key as a local convenience gate for password-secured folders and vaults. The password is encrypted locally under a WebAuthn credential-derived key; because this is not a PRF/secret-bearing assertion, treat biometrics as convenience rather than protection from a same-origin script compromise.
* **60-Second Security Countdown:** Authorization requests feature a synchronized 60-second countdown timer. If quorum is not met, the request automatically expires.
* **Session Cache Re-Arming:** Toggling or re-locking vaults triggers a synchronized `NUCLEAR_VAULT_RESET` broadcast, invalidating cached authorization tokens across all peers so vaults re-lock securely.
* **AES-GCM-256 + ECDH P-256:** Cryptographic keys are derived in volatile browser RAM using PBKDF2-SHA256 (100,000 iterations). Files are encrypted locally *before* transmission or storage.

### 🌐 3. Cyberspace Network Operations Center (NOC)
* **3D Spatial Visualizer:** Step into an interactive Three.js WebGL cyberspace grid where connected peers float as holographic spheres with status rings.
* **Live Transfer Energy Lasers:** Active file transfers and swarm chunk exchanges emit luminous energy particle beams shooting dynamically between sender and receiver nodes in real-time 3D space.
* **Adaptive Hardware Scaling:** Dynamically caps device pixel ratios (DPR) and disables expensive post-processing on mobile/low-power hardware, cutting battery draw and boosting framerates by up to 85%.

### 🔥 4. Burn Protocol & Honey-Pot Countermeasures
* **Burn / Self-Destruct Protocol — Download Limits & Timers (v3.6):** Configure files or folders to self-destruct after a custom download count (`1 DL`, `3 DLs`, `5 DLs`, custom) or countdown timer (`1m`–`1h`, custom) — or both at once — with live ticking explorer badges and automatic Host VFS + P2P Swarm chunk cache purging.
* **Honey-Pot Traps:** Right-click any folder to designate it as an active decoy honey-pot. Unauthorized access attempts log silent strikes. After 3 strikes, the intruder is permanently disconnected and their browser UI is locked down.
* **Dead Drops (Invisible Folders):** Conceal sensitive folders from guest view completely. Reveal them exclusively in the Host terminal with `/deaddrop`.
* **Emergency Burn Notice ("Burn Server"):** One-click panic button that severs all WebRTC channels, wipes cryptographic keys from RAM, and purges IndexedDB storage with zero forensic traces.

### 🕹️ 5. P2P Swarm Arcade, Watch Party Theater, CyberBoard & Code Sandbox
* **P2P Collaborative CyberBoard — Kanban & Data Tables (v3.5):**
  * Dual-view workspace combining a 4-column **Kanban Board** (`📥 To Do`, `⚡ In Progress`, `🔍 Review`, `✅ Done`) and an interactive **Spreadsheet Data Table** view.
  * Supports priority badges (`HIGH`, `MED`, `LOW`), `@Assignee` pills, custom `#tags`, instant search filtering, desktop drag-and-drop, touch-friendly mobile `◀` / `▶` column controls, one-click **JSON / CSV Export & Import**, and granular **Host Guest Access Control**.
* **QuickPad + Live Code Execution Sandbox (v3.5):**
  * Built directly into Local-Cast with 100% serverless, zero-cloud WebRTC synchronization, multi-tab file management, live multiplayer cursors, line numbers, and Markdown live preview.
  * **In-Browser JS & Python WASM Runner:** Execute JavaScript/TypeScript inside an opaque-origin sandboxed iframe + Web Worker (with `connect-src 'none'` CSP and 5s infinite-loop protection) or Python (`.py`) via on-demand **Pyodide WebAssembly** directly from QuickPad (`⚡ RUN CODE` / <kbd>Ctrl+Enter</kbd>) or from the CLI Terminal (`run <filename>`), with optional P2P console output broadcasting to collaborators.
* **P2P Watch Party Theater & Live Reactions (v3.5):**
  * Right-click any video or audio file (`🍿 Start Watch Party`) or click `🍿 WATCH PARTY` inside the Media Player to open the media across all connected peers simultaneously.
  * Synchronizes Play, Pause, Seek (with 0.65s drift tolerance), and Playback Speed (`0.5x`–`2x`) across the swarm, complete with a `⚡ RESYNC ALL` button and floating real-time emoji reactions (`🔥`, `😂`, `🤯`, `❤️`, `👏`, `🍿`, `🚀`, `💀`).
* **Real-Time Multiplayer Gaming:** 60 FPS low-latency <strong style="color: #39ff14;">Cyber-Pong</strong> (synchronized paddle physics), <strong style="color: #00f0ff;">Holo-Chess</strong> (powered by chess.js with full FEN network synchronization), and classic <strong style="color: #ff007f;">Neon-Tac-Toe</strong>.
* **Retro NES 8-bit Emulator:** Play classic ROMs in-browser with 60 FPS local emulation and 30 FPS canvas streaming broadcasted to all connected guests over WebRTC.
* **Collaborative P2P Whiteboard (Infinite Canvas):** 
  * Real-time synchronized canvas with multi-user vector drawing, touch/stylus support, and color palette selection.
  * **Zoom & Pan Navigation:** Smooth cursor-centered mouse wheel zoom, Spacebar hold-to-pan, on-canvas Quick Zoom HUD, and pinch-to-zoom multi-touch gestures (`25%` to `500%` zoom range).
  * **Drag-and-Drop Image Stamping:** Drop or paste images directly onto the canvas with real-time peer distribution and coordinate lock.
  * **Persistent Laser Beacons & Text Annotations:** Real-time pointer trails with solid peer nameplate badges and inline vector text placement.
  * **Host Access Control:** Granular individual guest switches, one-click "Allow All", admission dialogs, and instant canvas state synchronization.
* **Low-Latency P2P Screen Sharing:** Broadcast your desktop, application window, or browser tab directly to connected peers over hardware-accelerated WebRTC media streams at up to 1080p30. Supports Picture-in-Picture (PiP), full-screen viewer, and optional system audio with zero intermediary servers.
* **Swarm Jukebox:** Synchronized room-wide audio streaming of MP3/WAV tracks broadcast directly across the mesh.

### 🗂️ 6. Multi-File Selection & Batch Operations
* **Flexible Selection Controls:** Select multiple files and folders at once using desktop modifiers (<kbd>Ctrl+Click</kbd> / <kbd>Cmd+Click</kbd>, <kbd>Shift+Click</kbd> range selection) or mobile on-screen checkmark badges and a dedicated Multi-Select mode toggle.
* **Cyber Floating Batch Actions Bar:** Slides up dynamically when items are selected with live counters:
  * **`SELECT ALL`** — Instantly select all files and folders in the current directory.
  * **`MOVE TO...`** — Interactive modal directory picker to batch relocate selected items into any destination folder.
  * **`DOWNLOAD`** — Automatically bundles selected files into a single `.zip` archive on Host or triggers batch downloads on Guest.
  * **`DELETE`** — Safely batch deletes selected items across Host VFS and authorized Guest connections with a single confirmation modal.
* **Batch Drag & Drop:** Dragging any selected file carries all selected items together and moves them into any folder.
* **Context Menu Batch Sync:** Right-clicking any selected file dynamically updates the context menu to show `Delete (N items)`.

### 📡 7. Proximity Radar, Comm-Links & Real-Time Voice Masking (v3.2)
* **2D Proximity Radar:** Visualizes connected peers with real-time signal strength, round-trip ping, and role indicators.
* **Encrypted Whisper Channels:** 1-on-1 private messaging channels with per-leg AES-GCM encryption. Guest↔guest whispers are relayed through the host, which decrypts and re-encrypts them, so the host can read that relayed content.
* **Untraceable Real-Time Voice Masking:** Browser-native DSP audio engine built with the Web Audio API (`AudioContext`, `createScriptProcessor`, circular buffers, and dual Hann-windowed granular pitch shifters). Scrambles vocal timbre, harmonic formants, and biometric identifiers in real time before transmission across WebRTC:
  * 🤖 **ROBOTIC:** Cyborg vocoder synthesizer with carrier-frequency ring modulation and wave-folding saturation.
  * 👹 **DEEP BRUTE:** -7.5 semitone granular drop with 1-pole low-pass resonance filter and warm bass saturation.
  * ⚡ **HIGH CIPHER:** +6.5 semitone high-frequency scramble and treble formant shift.
  * 👤 **ANONYMOUS:** Witness-protection style pitch drop with 8.5 Hz tremolo wobble and non-linear distortion.
  * 📻 **RADIO COMM:** Tactical walkie-talkie bandpass filtering (500 Hz – 2.8 kHz) with diode overdrive clipping.
  * 👻 **PHANTOM:** Dual-detuned ethereal slapback echo with 50ms delay line.
  * 🗣️ **NATURAL:** Clean unmasked audio pass-through.
* **Live Headphone Preview & Animated VU Meter:** Real-time microphone test modal with animated volume VU meter to audition disguises before placing a call.
* **Live Mid-Call Switching & Software Mute:** Change disguises dynamically on the fly during active calls without renegotiating WebRTC, plus instantaneous software/hardware audio mute controls.
* **Serverless WebRTC Audio Calls:** Peer-to-peer audio transmission directly between browsers with zero intermediate audio servers or storage.

### 📶 8. QR LAN Invites
* **QR Room Invites:** The AirGap panel generates a QR code containing a room invite and can scan one to join. The current implementation still uses the PeerJS signaling broker, so the initial room handshake requires internet access; after the DataChannel opens, file traffic is direct peer-to-peer.

### 📱 9. Mobile PWA & Native OS Share Target
* **Progressive Web App (PWA):** Installable directly to iOS, Android, macOS, Windows, and Linux home screens.
* **OS-Level Share Integration:** On browsers that support the installed Web Share Target, send files from the system Share menu to your Local-Cast library. Multiple batches stay queued until the library saves them. If local storage is full, free some space and reopen Local-Cast to retry.
* **Zero-Delay Touch Optimization:** Integrated `touch-action: manipulation` eliminating 300ms tap delays, fluid 3-column mobile file grids, iOS momentum scrolling, and viewport-safe dialogs.

### 📁 10. Native Folder Ingestion & Resumable Swarm Transfers (v3.1)
* **Native Directory Hierarchy Upload:** Ingest complete local directory trees with arbitrary nesting depth using native browser directory upload (`webkitdirectory`). Local-Cast mirrors folder structures automatically on the Host and across authorized peers, including empty directory nodes.
* **Interrupted Transfer Auto-Resume:** Download progress is tracked with persistent bitfield segment caching in IndexedDB. If a network drops or a browser reloads, transfers resume instantly with a `⚡ RESUME` indicator.
* **Proximity Radar & Cyberspace Seamless Dual-Mode:** Toggle effortlessly between 2D Proximity Radar and full-screen 3D spatial Cyberspace with instant camera alignment and zero memory leaks.
* **1-Click Instant Guest Onboarding:** Auto-generated cyberpunk handles and unique SVG emoji avatars remove all friction for new guests joining the swarm.
* **Streamlined UI & Compact Sidebar:** Ergonomic 2-column actions toolbar with integrated QuickPad note-taking, responsive folder navigation ("Up One Level" breadcrumbs), and inline real-time transfer progress indicators.

### 🚀 11. Vanity Room Codes, Live Telemetry & `.lcroom` Snapshots (v3.6)
* **Vanity Room Codes & Join Modal:** Hosts can set custom short room codes (e.g., `HATTY-7`) in the Share modal, and peers on any device can connect via the header **`JOIN ROOM`** modal by entering a short code, Peer ID, or invite link.
* **Encrypted `.lcroom` Workspace Snapshots:** Export and restore your entire Virtual File System, QuickPad tabs, and CyberBoard Kanban cards in one click as an optional AES-GCM encrypted `.lcroom` archive.
* **Inline PDF Viewer & Live Activity Log:** Preview `.pdf` documents directly inside the in-app viewer on both Host and Guest, and inspect real-time room events inside the collapsible Session Telemetry Activity Feed.
* **First-Time Empty Drop Zone & Guest Ad Placement:** Intuitive empty-folder drop zone with quick actions plus responsive Desktop/Mobile layout optimizations for Host and Guest views.

---

## 🛠️ Technical Specifications

| Component | Implementation Details |
| :--- | :--- |
| **Release Version** | v4.0 (Verified SHA-256 Transfers, State-Safe Decryption, Optional TURN Relay & Diagnostics, Privacy Center & Storage Manager, Lazy Loading, Simple/Advanced Modes, Modular Static Architecture) |
| **Transport Layer** | WebRTC DataChannels (SCTP over DTLS/UDP) & MediaStreams (SRTP) |
| **Network Topology** | P2P Swarm Mesh with deterministic initiator connection pairing & Host bitfield relay |
| **Chunk Size** | 60 KB (`61440` bytes) application chunks with 2 MB pipelined buffer |
| **P2P Flow Control** | Event-driven `bufferedamountlow` threshold gating (2 MB pipelined buffer window) + coalesced 100ms `SWARM_HAVES` |
| **Swarm Seeder Cache** | 150 MB LRU in-memory Blob cache (`seededSwarmFiles`) + IndexedDB `localforage` chunk store |
| **Code Execution Sandbox** | Opaque-origin sandboxed iframe + Web Worker (JS/TS with strict CSP & 5s watchdog) + Pyodide v0.25.0 WebAssembly (Python) |
| **Collaborative Workspace** | QuickPad (multi-tab editor + live cursors), CyberBoard (Kanban + Spreadsheet Table), Infinite Whiteboard |
| **Storage Serialization** | Debounced IndexedDB persistence (250ms) and coalesced tree broadcasts (150ms) |
| **Parallel Concurrency** | Up to 12 concurrent chunk request streams per download across multiple peers |
| **Folder Upload Engine** | Native recursive folder upload (`webkitdirectory`) with full directory tree preservation |
| **Resumable Transfers** | Bitfield chunk piece caching with automatic resume recovery |
| **Symmetric Encryption** | AES-GCM-256 (hardware-accelerated Web Crypto API) |
| **Key Derivation** | PBKDF2-SHA256 (100,000 iterations, unique salt per vault) |
| **Asymmetric Key Exchange** | ECDH P-256 for ephemeral volatile session key agreements |
| **Biometric Security** | WebAuthn / FIDO2 convenience unlock (Touch ID, Face ID, Windows Hello) |
| **Screen Sharing** | Hardware-downscaled 1080p30 (`getDisplayMedia` with 1.8 Mbps sender bitrate cap and `maintain-resolution` tuning for non-congested multi-peer broadcasting) |
| **Whiteboard Engine** | Dual-canvas HTML5 Canvas 2D with hardware-accelerated CSS stage transforms (25%-500% zoom, 30 FPS laser throttle) |
| **Batch File Engine** | Multi-node VFS transaction engine with JSZip batch archive packaging |
| **Local Storage Engine** | IndexedDB (`localcast_db` for files/folders, `swarmChunks` for torrent pieces) |
| **3D Cyberspace Engine** | Three.js WebGL with dynamic hardware-tier DPR scaling & Proximity Radar dual-mode switching |
| **Multiplayer Sync** | Watch Party Theater (0.65s drift sync + emoji reactions), FEN notation (Chess), 60 FPS delta-time (Pong), canvas stream (NES) |
| **QR Discovery** | Room-invite QR code (signaling-broker handshake) |

---

## 🚀 Getting Started

### Option A: Local Development Server
1. Clone or download the repository:
   ```bash
   git clone https://github.com/your-username/local-cast.git
   cd local-cast
   ```
2. Start the lightweight local HTTP server:
   ```bash
   python3 server.py
   # Or using Node.js:
   # npx serve .
   ```
3. Run the automated regression test suite (Node.js 18+ + Chrome/Chromium + Playwright):
   ```bash
   node tests/regression/run-all.js
   ```
4. Open your browser and navigate to:
   ```text
   http://127.0.0.1:8888
   ```

### Modular Static Architecture (`js/`)
Local-Cast remains 100% static-hostable with zero build step required:
* `js/config.js` — Centralized configuration, transfer states, pinned CDN dependencies
* `js/lazy-loader.js` — On-demand loader for optional libraries (QRCode, Html5Qrcode, Chess.js, JSZip, JSNES, Three.js)
* `js/encryption.js` — Incremental FIPS 180-4 SHA-256 hashing & chunk size verification
* `js/settings.js` — User preferences (Simple/Advanced mode, themes, device name, boot mode, TURN & cache limits)
* `js/archive.js` - Offline ZIP32 export when JSZip cannot load
* `js/storage.js` — Storage quota checks, OPFS streaming download writer, cache manager, forensic Burn Server purge
* `js/network.js` — WebRTC ICE/TURN config, Direct vs. Relayed detection, connection diagnostics & room expiration
* `js/transfers.js` — Transfer state machine, live speed sparkline graph, ETA & persistent transfer history
* `js/swarm.js` — Verified `SwarmDownloader` with chunk validation, auto-retry, incremental SHA-256, and password-retry decryption
* `js/vault.js` — Transactional vault-boundary rekeying with atomic rollback and burn-policy checks
* `js/ads.js` — Non-duplicating advertisement manager (Affizy, Hatty's News, TinyAdz) with ad-blocker tolerance
* `js/privacy.js` — Privacy Center & interactive Local Storage Manager
* `js/ui.js` — Quick Transfer Hero, Settings, Diagnostics, Transfer History, and Service Worker update guard
* `js/shortcuts.js` — Keyboard shortcut help panel (`?`) and folder-filter focus shortcut (`/`)
* `js/explorer.js` — Host and guest file explorer rendering, quick folder filter, sorting, file-kind icons, size/folder counts, breadcrumbs, and explorer keyboard/selection accessibility
* Feature modules (classic shared-scope scripts loaded before `app.js`): `js/voice-masking.js`, `js/markdown.js`, `js/whiteboard.js`, `js/screen-intercom.js`, `js/privacy-inspector.js`, `js/themes.js`, `js/background-animation.js`, `js/cli.js`, `js/jukebox.js`, `js/arcade.js`, `js/code-runner.js`, `js/watch-party.js`, `js/cyberboard.js`
* `app.js` & `plugins.js` — Application orchestration, VFS, and 3D/arcade plugins

### Option B: Static Cloud Deployment
Because Local-Cast is 100% client-side, you can host it on any static hosting platform with zero configuration:
* **GitHub Pages**
* **Cloudflare Pages**
* **Vercel**
* **Netlify**

*(Note: WebRTC voice calls, screen sharing, and PWA Share Target require HTTPS when deployed to a public domain.)*

---

## 🔒 Security & Privacy Transparency

### Local at-rest storage
Vault passwords and the host session password are kept in this browser's IndexedDB/localStorage so a host can reopen the workspace after reload. They are never sent to a cloud server, but they are readable by another script running on the same origin. Use a dedicated browser profile for high-risk rooms, and treat “zero-knowledge” as applying to the network/server path, not to same-origin code.

### Content Privacy vs. Network Anonymity
* **Content is encrypted per leg:** Direct host↔guest file chunks and whispers are encrypted client-side with AES-GCM-256 using per-peer keys derived over ECDH P-256 before transmission; screen share and voice calls use WebRTC's SRTP/DTLS transport encryption. Guest↔guest whispers and swarm chunks relayed through the host are decrypted and re-encrypted by the host, so the host can read that relayed content. The privacy inspector shows a key-derived safety phrase per peer — compare it out-of-band to rule out a man-in-the-middle. Intermediate signaling brokers, ISPs, and eavesdroppers cannot inspect or decrypt direct transfers or whispers.
* **Network Layer is Direct Peer-to-Peer:** Because WebRTC establishes direct device-to-device socket connections (eliminating centralized proxy bottlenecks), connected peers exchange network packets directly. Any peer you directly connect with can view your public IP address using standard networking inspection tools (identical to BitTorrent or direct VoIP calls). 
* **Recommendation:** If you require IP address masking when connecting with untrusted strangers, use a trusted **VPN** before establishing a session.

---

## 💡 Keyboard Shortcuts & Pro Tips

* **`?`** — Open or close the in-app keyboard shortcut help panel from anywhere outside a text field.
* **`/`** — Jump to the folder filter box in the active explorer. Use it to narrow the current folder by name; <kbd>Esc</kbd> clears the filter.
* **Explorer File Filter & Sort** — Sort by name, type, size, newest or oldest (your choice is saved), see file sizes and type icons, and filter the current folder without leaving it.
* **Explorer Keyboard Navigation** — Arrow keys move focus, <kbd>Home</kbd>/<kbd>End</kbd> jump to the first or last item, <kbd>Enter</kbd> opens, <kbd>Space</kbd> selects, and <kbd>Shift+F10</kbd> (or the Menu key) opens the item action menu.
* **`/deaddrop`** — Type into the host search bar to reveal all concealed Dead Drop folders.
* **`Enter` Key** — Quickly submits passwords in Vault prompts, Nuclear PIN dialogs, and voting authorization screens.
* **Right-Click Context Menu** — Right-click any file or folder to access quick actions: *Make Nuclear Vault*, *Toggle Dead Drop*, *Set Honey-Pot*, *Burn on Download*, *Move*, or *Delete*.
* **Multi-File Selection** — Hold <kbd>Ctrl</kbd> / <kbd>Cmd</kbd> and click to toggle multiple files; hold <kbd>Shift</kbd> to select a range of files. Use the floating bottom bar to batch move, delete, or zip.
* **Whiteboard Navigation** — Hold <kbd>Spacebar</kbd> to pan the canvas; scroll mouse wheel to zoom in/out; press <kbd>+</kbd>/<kbd>=</kbd> to zoom in, <kbd>-</kbd>/<kbd>_</kbd> to zoom out, and <kbd>0</kbd> to reset zoom to 100%.
* **Whiteboard History** — <kbd>Ctrl+Z</kbd> / <kbd>Cmd+Z</kbd> to undo, <kbd>Ctrl+Y</kbd> / <kbd>Cmd+Shift+Z</kbd> to redo.
* **CLI Terminal** — Press <kbd>`</kbd> or <kbd>~</kbd> (outside a text field) to toggle the terminal.
* **QuickPad** — <kbd>Tab</kbd> / <kbd>Shift+Tab</kbd> indent or outdent code; <kbd>Ctrl+Enter</kbd> / <kbd>Cmd+Enter</kbd> runs the active tab.
* **Pong (Arcade)** — <kbd>↑</kbd>/<kbd>W</kbd> and <kbd>↓</kbd>/<kbd>S</kbd> move your paddle.
* **Burn Server** — Click the red **BURN SERVER** button in the Host Server Actions panel for instantaneous zero-trace cryptographic purging of all keys, channels, and IndexedDB caches.

---

## 📄 License
This project is open-source and released under the **GNU General Public License v3.0 (GPL-3.0)**. See [`LICENSE`](LICENSE) for full terms.

