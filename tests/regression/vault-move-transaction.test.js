'use strict';

// P0 follow-up: If one child fails to rekey during a vault move, every child
// that was already rekeyed must go back to its original state.

const { launchBrowser, appUrl, boot, createChecks, realPageErrors } = require('./lib');

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();

    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(String(error)));

        await page.goto(appUrl('vaultsnapshot'), { waitUntil: 'domcontentloaded' });
        await boot(page);
        await page.waitForSelector('#host-view:not(.hidden)');
        await page.waitForTimeout(1200);

        async function createFolder(name, type = 'standard') {
            await page.click('#btn-new-folder');
            await page.waitForSelector('#create-folder-modal:not(.hidden)');
            await page.fill('#create-folder-name', name);
            await page.check('input[name="folder-security-type"][value="' + type + '"]');
            if (type === 'vault') await page.fill('#create-folder-vault-pass', 'snappass123');
            await page.click('#btn-confirm-create-folder');
            await page.waitForTimeout(800);
        }

        await createFolder('SnapVault', 'vault');
        await createFolder('BrokenBundle', 'standard');

        const ids = await page.evaluate(() => ({
            vault: vfs.root.children.find((child) => child.name === 'SnapVault').id,
            bundle: vfs.root.children.find((child) => child.name === 'BrokenBundle').id
        }));

        await page.dblclick('.file-item[data-id="' + ids.bundle + '"]');
        await page.waitForTimeout(500);
        await page.setInputFiles('#file-input', [
            { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('FIRST') },
            { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('SECOND') }
        ]);
        await page.waitForTimeout(1400);

        const childIds = await page.evaluate((bundleId) => {
            const bundle = vfs.findNode(bundleId);
            return {
                first: bundle.children.find((child) => child.name === 'first.txt').id,
                second: bundle.children.find((child) => child.name === 'second.txt').id
            };
        }, ids.bundle);

        // Make the second child look encrypted with invalid key material, so
        // its rekey fails after the first child was rekeyed successfully.
        await page.evaluate((childId) => {
            const node = vfs.findNode(childId);
            node.isEncrypted = true;
            node.salt = new Uint8Array(16);
            node.iv = new Uint8Array(12);
        }, childIds.second);

        const result = await page.evaluate(async ({ bundleId, vaultId }) => {
            return await moveNode(bundleId, vaultId);
        }, { bundleId: ids.bundle, vaultId: ids.vault });

        const state = await page.evaluate(async ({ bundleId, firstId, secondId }) => {
            const bundle = vfs.findNode(bundleId);
            const first = bundle && bundle.children.find((child) => child.id === firstId);
            const second = bundle && bundle.children.find((child) => child.id === secondId);
            let text = null;
            if (first && !first.isEncrypted) text = await (await getDecryptedFileObj(first)).text();
            return {
                resultParent: bundle && bundle.parent && bundle.parent.id,
                firstExists: !!first,
                firstEncrypted: !!(first && first.isEncrypted),
                firstText: text,
                secondEncrypted: !!(second && second.isEncrypted)
            };
        }, { bundleId: ids.bundle, firstId: childIds.first, secondId: childIds.second });

        checks.ok('Failed folder rekey returns false', result === false, 'returned=' + result);
        checks.ok('Failed rekey leaves bundle in root', state.resultParent === 'root', JSON.stringify(state));
        checks.ok('Earlier child was rolled back to plaintext', state.firstExists && !state.firstEncrypted && state.firstText === 'FIRST', JSON.stringify(state));
        checks.ok('Failing child state was preserved', state.secondEncrypted === true, JSON.stringify(state));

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
