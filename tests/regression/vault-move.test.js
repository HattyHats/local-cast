'use strict';

// P0: Moving a file into a vault must encrypt it. Moving it out must decrypt it.

const { launchBrowser, appUrl, boot, createChecks, realPageErrors } = require('./lib');

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();

    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(String(error)));

        await page.goto(appUrl('vaultmove'), { waitUntil: 'domcontentloaded' });
        await boot(page);
        await page.waitForSelector('#host-view:not(.hidden)');
        await page.waitForTimeout(1200);

        await page.click('#btn-new-folder');
        await page.waitForSelector('#create-folder-modal:not(.hidden)');
        await page.fill('#create-folder-name', 'VaultMoveAudit');
        await page.check('input[name="folder-security-type"][value="vault"]');
        await page.fill('#create-folder-vault-pass', 'movepass123');
        await page.click('#btn-confirm-create-folder');
        await page.waitForTimeout(900);

        const vault = await page.evaluate(() => {
            const node = vfs.root.children.find((child) => child.name === 'VaultMoveAudit');
            return node ? { id: node.id, isVault: node.isVault, unlocked: !!unlockedVaults[node.id] } : null;
        });
        checks.ok('Secure vault created and unlocked', !!vault && vault.isVault && vault.unlocked, JSON.stringify(vault));

        await page.setInputFiles('#file-input', [{
            name: 'move-secret.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('MOVED SECRET 99')
        }]);
        await page.waitForTimeout(1000);

        const file = await page.evaluate(() => {
            const node = vfs.root.children.find((child) => child.name === 'move-secret.txt');
            return { id: node.id, encrypted: !!node.isEncrypted };
        });
        checks.ok('Plain file starts unencrypted', file.encrypted === false, JSON.stringify(file));

        const moved = await page.evaluate(async ({ fileId, vaultId }) => {
            return await moveNode(fileId, vaultId);
        }, { fileId: file.id, vaultId: vault.id });
        await page.waitForTimeout(800);

        const inside = await page.evaluate(async (fileId) => {
            const node = vfs.findNode(fileId);
            const blob = await getDecryptedFileObj(node);
            return {
                encrypted: !!node.isEncrypted,
                salt: !!node.salt,
                iv: !!node.iv,
                text: await blob.text(),
                parent: node.parent.name,
                size: node.size
            };
        }, file.id);

        checks.ok('Move into vault encrypts file', moved && inside.encrypted && inside.salt && inside.iv, JSON.stringify({ moved, encrypted: inside.encrypted, size: inside.size }));
        checks.ok('Encrypted vault file decrypts to original', inside.text === 'MOVED SECRET 99', JSON.stringify(inside.text));

        const rootId = await page.evaluate(() => vfs.root.id);
        const movedOut = await page.evaluate(async ({ fileId, targetId }) => {
            return await moveNode(fileId, targetId);
        }, { fileId: file.id, targetId: rootId });
        await page.waitForTimeout(800);

        const outside = await page.evaluate(async (fileId) => {
            const node = vfs.findNode(fileId);
            const blob = await getDecryptedFileObj(node);
            return { encrypted: !!node.isEncrypted, text: await blob.text(), parent: node.parent.id };
        }, file.id);

        checks.ok('Move out of vault decrypts file', movedOut && outside.encrypted === false && outside.text === 'MOVED SECRET 99', JSON.stringify(outside));

        const pageErrors = realPageErrors(errors);
        checks.ok('No page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)));
    } finally {
        await browser.close();
    }

    checks.finish();
})().catch((error) => {
    console.error('FATAL', error);
    process.exit(1);
});
