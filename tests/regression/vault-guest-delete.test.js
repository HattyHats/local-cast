'use strict';

// P0: A guest with delete permission must be able to delete a file inside a
// vault that the guest has unlocked. The old host-only parent.isLocked check
// blocked this path.

const { launchBrowser, appUrl, boot, createChecks, realPageErrors } = require('./lib');

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser([
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream'
    ]);

    try {
        const hostContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const host = await hostContext.newPage();
        const local = process.env.LOCALCAST_LOCAL_RTC === '1';
        if (local) {
            console.log('Using local WebRTC test signaling');
            await require('./local-rtc')(hostContext, () => guest);
        }
        const errors = [];
        host.on('pageerror', (error) => errors.push('host:' + String(error)));

        await host.goto(appUrl('vaultdelete'), { waitUntil: 'domcontentloaded' });
        await boot(host);
        await host.waitForSelector('#host-view:not(.hidden)');
        await host.waitForTimeout(1200);

        await host.waitForFunction(() => window.peer?.open, null, { timeout: 15000 });
        const roomId = await host.evaluate(() => peer.id);

        await host.click('#btn-new-folder');
        await host.waitForSelector('#create-folder-modal:not(.hidden)');
        await host.fill('#create-folder-name', 'DeleteVault');
        await host.check('input[name="folder-security-type"][value="vault"]');
        await host.fill('#create-folder-vault-pass', 'delpass123');
        await host.click('#btn-confirm-create-folder');
        await host.waitForTimeout(900);

        const vault = await host.evaluate(() => {
            const node = vfs.root.children.find((child) => child.name === 'DeleteVault');
            return { id: node.id };
        });

        await host.dblclick('.file-item[data-id="' + vault.id + '"]');
        await host.waitForTimeout(500);
        await host.setInputFiles('#file-input', [{
            name: 'delete-me.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('delete inside vault')
        }]);
        await host.waitForTimeout(1200);

        const file = await host.evaluate(() => {
            const vaultNode = vfs.root.children.find((child) => child.name === 'DeleteVault');
            const node = vaultNode.children.find((child) => child.name === 'delete-me.txt');
            return { id: node.id, encrypted: !!node.isEncrypted, vaultId: vaultNode.id, locked: vaultNode.isLocked };
        });
        checks.ok('Vault file encrypted before test', file.encrypted, JSON.stringify(file));

        const guestContext = await browser.newContext({ viewport: { width: 900, height: 700 } });
        await guestContext.addInitScript(() => localStorage.setItem('localcast_alias', 'DeleteGuest'));
        const guest = await guestContext.newPage();
        if (local) await require('./local-rtc')(guestContext, () => host);
        guest.on('pageerror', (error) => errors.push('guest:' + String(error)));

        await guest.goto(appUrl('vaultdelete-guest') + '&room=' + roomId, { waitUntil: 'domcontentloaded' });
        await boot(guest);
        await guest.waitForSelector('#client-view:not(.hidden)', { timeout: 25000 });
        await guest.waitForTimeout(2200);

        const guestPeerId = await host.evaluate(() => connections[0] && connections[0].peer);
        await host.evaluate((peerId) => {
            openRadarGuestModal(peerId, 'DeleteGuest', '#00f0ff', '');
            const checkbox = document.getElementById('radar-perm-delete');
            checkbox.checked = true;
            checkbox.dispatchEvent(new Event('change', { bubbles: true }));
        }, guestPeerId);
        await host.waitForTimeout(600);

        const permissions = await guest.evaluate(() => ({ ...myPermissions }));
        checks.ok('Delete permission delivered to guest', permissions.delete === true, JSON.stringify(permissions));

        await guest.dblclick('.file-item[data-id="' + vault.id + '"]');
        await guest.waitForSelector('#folder-password-modal:not(.hidden)', { timeout: 5000 });
        await guest.fill('#folder-password-input', 'delpass123');
        await guest.click('#btn-submit-folder-password');
        await guest.waitForTimeout(1200);

        const seesFile = await guest.evaluate((fileId) => !!findClientNode(clientVFS, fileId), file.id);
        checks.ok('Guest sees file after unlocking vault', seesFile);
        if (!seesFile) {
            console.log('GUEST TREE', await guest.evaluate(() => JSON.stringify(clientVFS)));
        }

        await guest.click('.file-item[data-id="' + file.id + '"]', { button: 'right' });
        await guest.waitForSelector('#context-menu:not(.hidden)');
        await guest.click('#ctx-delete');
        await guest.waitForSelector('#cyber-dialog-modal:not(.hidden)', { timeout: 5000 });
        await guest.click('#btn-cyber-confirm');
        await host.waitForTimeout(1500);

        const hostGone = await host.evaluate((fileId) => !vfs.findNode(fileId), file.id);
        const guestGone = await guest.evaluate((fileId) => !findClientNode(clientVFS, fileId), file.id);
        checks.ok('Guest delete removes vault file on host', hostGone, 'exists=' + !hostGone);
        checks.ok('Guest delete removes vault file in guest tree', guestGone, 'exists=' + !guestGone);

        const pageErrors = realPageErrors(errors);
        checks.ok('No page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 4)));
    } finally {
        await browser.close();
    }

    checks.finish();
})().catch((error) => {
    console.error('FATAL', error);
    process.exit(1);
});
