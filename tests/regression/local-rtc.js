'use strict';

// Test-only signaling between two isolated browser contexts. Chrome negotiates
// a real RTCDataChannel. This does not exercise the public PeerJS broker.
module.exports = async function localRtc(context, otherPage) {
    await context.route('**/peerjs.min.js', route => route.abort());
    await context.exposeBinding('rtcSignal', (_, message) =>
        otherPage().evaluate(payload => window.receiveRtcSignal(payload), message));
    await context.addInitScript(() => {
        class Events {
            constructor() { this.handlers = {}; }
            on(key, fn) { (this.handlers[key] ||= []).push(fn); }
            emit(key, value) { for (const fn of this.handlers[key] || []) fn(value); }
        }
        class Link extends Events {
            constructor(id) {
                super();
                this.peer = id;
                this.peerConnection = new RTCPeerConnection({ iceServers: [] });
            }
            attach(channel) {
                this.dataChannel = channel;
                channel.onopen = () => { this.open = true; this.emit('open'); };
                channel.onclose = () => { this.open = false; this.emit('close'); };
                channel.onmessage = e => this.emit('data', JSON.parse(e.data, (_, v) =>
                    v?.rtcBytes ? new Uint8Array(v.rtcBytes).buffer : v));
            }
            send(data) {
                this.dataChannel.send(JSON.stringify(data, (_, v) =>
                    v instanceof ArrayBuffer || ArrayBuffer.isView(v)
                        ? { rtcBytes: [...new Uint8Array(v.buffer || v, v.byteOffset || 0, v.byteLength)] } : v));
            }
            close() { this.peerConnection.close(); }
            async signal(id) {
                const pc = this.peerConnection;
                const ready = new Promise(resolve => {
                    pc.onicecandidate = e => { if (!e.candidate) resolve(); };
                });
                await pc.setLocalDescription();
                await ready;
                await window.rtcSignal({ id, description: pc.localDescription.toJSON() });
            }
        }
        window.Peer = class extends Events {
            constructor(id) {
                super();
                this.id = id;
                window.receiveRtcSignal = async ({ id: remote, description }) => {
                    if (description.type === 'offer') {
                        this.link = new Link(remote);
                        this.link.peerConnection.ondatachannel = e => {
                            this.link.attach(e.channel);
                            this.emit('connection', this.link);
                        };
                    }
                    await this.link.peerConnection.setRemoteDescription(description);
                    if (description.type === 'offer') await this.link.signal(id);
                };
                setTimeout(() => { this.open = true; this.emit('open', id); }, 10);
            }
            connect(remote) {
                const link = this.link = new Link(remote);
                link.attach(link.peerConnection.createDataChannel('localcast'));
                link.signal(this.id);
                return link;
            }
            destroy() { this.destroyed = true; this.link?.close(); }
        };
    });
};
