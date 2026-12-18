'use strict';

const { launchBrowser, appUrl, boot, realPageErrors } = require('./lib');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const localRtc = require('./local-rtc');

(async () => {
    const browser = await launchBrowser(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns']);
    try {
        const host = await (await browser.newContext()).newPage();
        const guest = await (await browser.newContext()).newPage();
        const errors = [];
        for (const page of [host, guest]) page.on('pageerror', e => errors.push(e.message));
        await localRtc(host.context(), () => guest);
        await localRtc(guest.context(), () => host);
        await guest.addInitScript(() => localStorage.setItem('localcast_alias', 'Receiver'));
        await host.goto(appUrl('sender'));
        await boot(host);
        await host.waitForFunction(() => window.peer?.open);
        const room = await host.evaluate(() => peer.id);
        await guest.goto(appUrl('receiver') + '&room=' + room);
        await boot(guest);
        await host.waitForFunction(() => connections.some(c => c.open && c.isAuthenticated));
        for (const [from, to, msg] of [[host, guest, 'From host'], [guest, host, 'From receiver']]) {
            await from.evaluate(text => {
                document.getElementById('chat-input').value = text;
                document.getElementById('btn-send-chat').click();
            }, msg);
            await to.waitForFunction(text => document.getElementById('chat-messages').textContent.includes(text), msg, { timeout: 6000 });
        }
        console.log('PASS | Chat in both directions');
        for (const size of [123456, 0]) {
            const name = 'payload-' + size + '.bin';
            const buffer = Buffer.alloc(size, 57);
            await host.setInputFiles('#file-input', { name, mimeType: 'application/octet-stream', buffer });
            const node = await guest.waitForFunction(n => clientVFS?.children.find(f => f.name === n)?.id, name);
            const id = await node.jsonValue();
            const [download] = await Promise.all([
                guest.waitForEvent('download', { timeout: 15000 }),
                guest.evaluate(key => startSwarmDownload(key), id)
            ]);
            assert.equal(download.suggestedFilename(), name);
            assert.ok(buffer.equals(fs.readFileSync(await download.path())));
            console.log('PASS | Local WebRTC download matched all bytes:', size);
        }
        assert.deepEqual(realPageErrors(errors), []);
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });


