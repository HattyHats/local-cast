'use strict';

// P0 follow-up: Bulk ZIP creation must leave burn-protected files out of the
// archive and must not consume their download counters.

const { launchBrowser, closeBrowser, finishAndExit, appUrl, boot, createChecks, downloadPath, realPageErrors, zipEntries } = require('./lib');

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();
    let closeOutcome = 'closed';

    try {
        async function arm(page, fileId) {
            await page.click('.file-item[data-id="' + fileId + '"]', { button: 'right' });
            await page.waitForSelector('#context-menu:not(.hidden)');
            await page.click('#ctx-burn');
            await page.waitForSelector('#burn-protocol-modal:not(.hidden)');
            await page.fill('#burn-max-downloads-input', '1');
            await page.fill('#burn-timer-minutes-input', '0');
            await page.click('#btn-arm-burn-protocol');
            await page.waitForTimeout(600);
        }

        // Download All.
        {
            const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', (error) => errors.push(String(error)));

            await page.goto(appUrl('zipall'), { waitUntil: 'domcontentloaded' });
            await boot(page);
            await page.waitForSelector('#host-view:not(.hidden)');
            await page.waitForTimeout(1200);

            await page.setInputFiles('#file-input', [
                { name: 'burn-all.txt', mimeType: 'text/plain', buffer: Buffer.from('ZIPBURN') },
                { name: 'keep-all.txt', mimeType: 'text/plain', buffer: Buffer.from('KEEP') }
            ]);
            await page.waitForTimeout(1200);

            const ids = await page.evaluate(() => Object.fromEntries(
                vfs.root.children.filter((child) => child.type === 'file').map((child) => [child.name, child.id])
            ));
            await arm(page, ids['burn-all.txt']);

            const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
            await page.evaluate(() => document.getElementById('btn-download-all-host').click());
            const download = await downloadPromise;
            await download.saveAs(downloadPath('download-all.zip'));
            await page.waitForTimeout(1200);

            const state = await page.evaluate((fileId) => {
                const node = vfs.findNode(fileId);
                return node ? { exists: true, count: node.burnDownloadsCount || 0 } : { exists: false };
            }, ids['burn-all.txt']);

            checks.ok('Download All ZIP leaves burn file untouched', state.exists && state.count === 0, JSON.stringify(state));

            const allEntries = zipEntries(downloadPath('download-all.zip'));
            checks.ok('Download All ZIP omits burn file', !allEntries.some((name) => name.endsWith('burn-all.txt')), JSON.stringify(allEntries));
            checks.ok('Download All ZIP includes keep file', allEntries.some((name) => name.endsWith('keep-all.txt')), JSON.stringify(allEntries));

            const pageErrors = realPageErrors(errors);
            checks.ok('Download All: no page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 4)));
            await context.close();
        }

        // Batch ZIP.
        {
            const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', (error) => errors.push(String(error)));

            await page.goto(appUrl('zipbatch'), { waitUntil: 'domcontentloaded' });
            await boot(page);
            await page.waitForSelector('#host-view:not(.hidden)');
            await page.waitForTimeout(1000);

            await page.setInputFiles('#file-input', [
                { name: 'batch-burn.txt', mimeType: 'text/plain', buffer: Buffer.from('BURNBATCH') },
                { name: 'batch-keep.txt', mimeType: 'text/plain', buffer: Buffer.from('KEEPBATCH') }
            ]);
            await page.waitForTimeout(1200);

            const ids = await page.evaluate(() => Object.fromEntries(
                vfs.root.children.filter((child) => child.type === 'file').map((child) => [child.name, child.id])
            ));
            await arm(page, ids['batch-burn.txt']);

            await page.click('#btn-select-mode-host');
            await page.click('.file-item[data-id="' + ids['batch-burn.txt'] + '"]');
            await page.click('.file-item[data-id="' + ids['batch-keep.txt'] + '"]');
            const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
            await page.click('#btn-batch-download');
            const download = await downloadPromise;
            await download.saveAs(downloadPath('batch.zip'));
            await page.waitForTimeout(800);

            const exists = await page.evaluate((fileId) => !!vfs.findNode(fileId), ids['batch-burn.txt']);
            checks.ok('Batch ZIP excludes burn file and leaves it intact', exists, 'exists=' + exists);

            const batchEntries = zipEntries(downloadPath('batch.zip'));
            checks.ok('Batch ZIP omits burn file', !batchEntries.some((name) => name.endsWith('batch-burn.txt')), JSON.stringify(batchEntries));
            checks.ok('Batch ZIP includes keep file', batchEntries.some((name) => name.endsWith('batch-keep.txt')), JSON.stringify(batchEntries));

            const pageErrors = realPageErrors(errors);
            checks.ok('Batch: no page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 4)));
            await context.close();
        }

        // Folder ZIP.
        {
            const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', (error) => errors.push(String(error)));

            await page.goto(appUrl('zipfolder'), { waitUntil: 'domcontentloaded' });
            await boot(page);
            await page.waitForSelector('#host-view:not(.hidden)');
            await page.waitForTimeout(1000);

            await page.click('#btn-new-folder');
            await page.waitForSelector('#create-folder-modal:not(.hidden)');
            await page.fill('#create-folder-name', 'ZipFolder');
            await page.click('#btn-confirm-create-folder');
            await page.waitForTimeout(800);

            const folderId = await page.evaluate(() => vfs.root.children.find((child) => child.name === 'ZipFolder').id);
            await page.dblclick('.file-item[data-id="' + folderId + '"]');
            await page.waitForTimeout(500);

            await page.setInputFiles('#file-input', [
                { name: 'folder-burn.txt', mimeType: 'text/plain', buffer: Buffer.from('BURNFOLDER') },
                { name: 'folder-keep.txt', mimeType: 'text/plain', buffer: Buffer.from('KEEPFOLDER') }
            ]);
            await page.waitForTimeout(1200);

            const childIds = await page.evaluate((folder) => Object.fromEntries(
                vfs.findNode(folder).children.filter((child) => child.type === 'file').map((child) => [child.name, child.id])
            ), folderId);
            await arm(page, childIds['folder-burn.txt']);

            await page.evaluate(() => navigateHostExplorer(vfs.root));
            await page.waitForTimeout(400);
            const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
            await page.click('.file-item[data-id="' + folderId + '"]', { button: 'right' });
            await page.waitForSelector('#context-menu:not(.hidden)');
            await page.click('#ctx-download');
            const download = await downloadPromise;
            await download.saveAs(downloadPath('folder.zip'));
            await page.waitForTimeout(800);

            const exists = await page.evaluate((fileId) => !!vfs.findNode(fileId), childIds['folder-burn.txt']);
            checks.ok('Folder ZIP excludes burn file and leaves it intact', exists, 'exists=' + exists);

            const folderEntries = zipEntries(downloadPath('folder.zip'));
            checks.ok('Folder ZIP omits burn file', !folderEntries.some((name) => name.endsWith('folder-burn.txt')), JSON.stringify(folderEntries));
            checks.ok('Folder ZIP includes keep file', folderEntries.some((name) => name.endsWith('folder-keep.txt')), JSON.stringify(folderEntries));

            const pageErrors = realPageErrors(errors);
            checks.ok('Folder: no page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 4)));
            await context.close();
        }
    } finally {
        closeOutcome = await closeBrowser(browser);
    }

    finishAndExit(checks, closeOutcome);
})().catch((error) => {
    console.error('FATAL', error);
    process.exit(1);
});
