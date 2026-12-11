'use strict';

// P0: The batch-move UI must use the async vault-aware move path.

const { launchBrowser, appUrl, boot, createChecks, realPageErrors } = require('./lib');

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();

    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(String(error)));

        await page.goto(appUrl('vaultui'), { waitUntil: 'domcontentloaded' });
        await boot(page);
        await page.waitForSelector('#host-view:not(.hidden)');
        await page.waitForTimeout(1200);

        await page.click('#btn-new-folder');
        await page.waitForSelector('#create-folder-modal:not(.hidden)');
        await page.fill('#create-folder-name', 'BatchVault');
        await page.check('input[name="folder-security-type"][value="vault"]');
        await page.fill('#create-folder-vault-pass', 'batchpass123');
        await page.click('#btn-confirm-create-folder');
        await page.waitForTimeout(800);

        await page.setInputFiles('#file-input', [{
            name: 'batch-move.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('BATCH MOVED')
        }]);
        await page.waitForTimeout(1000);

        const ids = await page.evaluate(() => ({
            vault: vfs.root.children.find((child) => child.name === 'BatchVault').id,
            file: vfs.root.children.find((child) => child.name === 'batch-move.txt').id
        }));

        await page.click('#btn-select-mode-host');
        await page.click('.file-item[data-id="' + ids.file + '"]');
        await page.click('#btn-batch-move');
        await page.waitForSelector('#batch-move-modal:not(.hidden)');
        await page.locator('#batch-move-folder-list button', { hasText: 'BatchVault' }).click();
        await page.waitForTimeout(1600);

        const state = await page.evaluate(async (fileId) => {
            const node = vfs.findNode(fileId);
            return {
                parent: node && node.parent && node.parent.name,
                encrypted: !!(node && node.isEncrypted),
                text: await (await getDecryptedFileObj(node)).text()
            };
        }, ids.file);

        checks.ok('Batch move into vault uses async encryption', state.parent === 'BatchVault' && state.encrypted && state.text === 'BATCH MOVED', JSON.stringify(state));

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
