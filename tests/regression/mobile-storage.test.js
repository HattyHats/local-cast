'use strict';

const { launchBrowser, appUrl, boot } = require('./lib');
const assert = require('node:assert/strict');

(async () => {
    const browser = await launchBrowser();
    try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.setDefaultTimeout(6000);
        await page.route('**/localforage.min.js', route => route.abort());
        await page.goto(appUrl('mobile'));
        await boot(page);
        await page.waitForSelector('#host-view:not(.hidden)');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.click('#btn-mode-advanced');
        await page.waitForSelector('body.ui-mode-advanced');
        await page.click('#btn-mode-simple');
        await page.click('#btn-hero-settings');
        await page.fill('#setting-device-name', 'Mobile');
        await page.selectOption('#setting-theme', 'light');
        await page.check('#setting-direct-only');
        assert.ok(await page.isDisabled('#setting-turn-url'));
        await page.click('#btn-save-settings');
        await page.reload();
        await boot(page);
        await page.click('#btn-hero-settings');
        assert.equal(await page.inputValue('#setting-device-name'), 'Mobile');
        assert.equal(await page.inputValue('#setting-theme'), 'light');
        await page.fill('#setting-device-name', '');
        await page.click('#btn-save-settings');
        assert.equal(await page.evaluate(() => localStorage.getItem('localcast_alias')), null);
        console.log('PASS | Mobile layout, modes, theme, identity and connection settings');
        await page.click('#btn-open-diagnostics');
        await page.click('#btn-close-diagnostics');
        await page.click('#btn-hero-history');
        await page.click('#btn-clear-transfer-history');
        await page.click('#btn-close-transfer-history');
        const results = await page.evaluate(async () => {
            const ok = [];
            ok.push(!getRoomDestination('https://invalid.example') && !!getRoomDestination('Room_42'));
            const fileObj = new File(['saved'], 'note.txt');
            const file = { type: 'file', id: 'file_test', name: fileObj.name, size: fileObj.size, fileObj };
            const root = await serializeVfsNodeForSnapshot({ type: 'folder', id: 'root', name: 'Home', children: [file] });
            const restore = () => importWorkspaceSnapshot(new File([JSON.stringify({
                magic: 'LOCALCAST_ROOM_V1', payload: { vfsRoot: root }
            })], 'test.lcroom'));
            await restore();
            ok.push(await vfs.root.children[0]?.fileObj.text() === 'saved');
            ok.push(vfs.root.children[0]?.sha256 === await computeSha256Hex(fileObj));
            const old = vfs.root;
            const alert = window.cyberAlert;
            let warning = '';
            window.cyberAlert = async message => { warning = message; };
            root.children[0].fileDataB64 = btoa('wrong');
            await restore();
            window.cyberAlert = alert;
            ok.push(vfs.root === old && warning.includes('Checksum mismatch'));
            const set = localforage.setItem;
            try {
                let release;
                localforage.setItem = () => new Promise(resolve => { release = resolve; });
                const first = saveVFSToDB(true);
                const second = saveVFSToDB();
                release();
                ok.push(await first);
                localforage.setItem = async () => { throw Error('storage full'); };
                ok.push(await second === false);
            } finally { localforage.setItem = set; }
            return ok;
        });
        assert.deepEqual(results, Array(6).fill(true));
        assert.deepEqual(errors, []);
        console.log('PASS | Diagnostics, history, room validation, snapshot restore, corruption rejection and overlapping saves');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
