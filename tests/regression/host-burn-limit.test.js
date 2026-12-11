'use strict';

// P0: Host context-menu downloads must consume burn limits. A file with a
// 1-download limit is removed on the first download. A file with a 2-download
// limit stays after the first download and is removed after the second.

const fs = require('fs');
const { launchBrowser, closeBrowser, finishAndExit, appUrl, boot, createChecks, downloadPath, realPageErrors } = require('./lib');

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();
    let closeOutcome = 'closed';

    try {
        const context = await browser.newContext({
            viewport: { width: 1440, height: 900 },
            acceptDownloads: true
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(String(error)));

        await page.goto(appUrl('hostburn'), { waitUntil: 'domcontentloaded' });
        await boot(page);
        await page.waitForSelector('#host-view:not(.hidden)');
        await page.waitForTimeout(1200);

        await page.setInputFiles('#file-input', [
            { name: 'one-dl.txt', mimeType: 'text/plain', buffer: Buffer.from('ONE') },
            { name: 'two-dl.txt', mimeType: 'text/plain', buffer: Buffer.from('TWO') }
        ]);
        await page.waitForTimeout(1200);

        const oneId = await page.evaluate(() => vfs.root.children.find((child) => child.name === 'one-dl.txt').id);
        const twoId = await page.evaluate(() => vfs.root.children.find((child) => child.name === 'two-dl.txt').id);

        async function arm(fileId, maxDownloads) {
            await page.click('.file-item[data-id="' + fileId + '"]', { button: 'right' });
            await page.waitForSelector('#context-menu:not(.hidden)');
            await page.click('#ctx-burn');
            await page.waitForSelector('#burn-protocol-modal:not(.hidden)');
            await page.fill('#burn-max-downloads-input', String(maxDownloads));
            await page.fill('#burn-timer-minutes-input', '0');
            await page.click('#btn-arm-burn-protocol');
            await page.waitForTimeout(600);
        }

        async function hostDownload(fileId, targetPath) {
            const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
            await page.click('.file-item[data-id="' + fileId + '"]', { button: 'right' });
            await page.waitForSelector('#context-menu:not(.hidden)');
            await page.click('#ctx-download');
            const download = await downloadPromise;
            await download.saveAs(targetPath);
            await page.waitForTimeout(900);
        }

        await arm(oneId, 1);
        await arm(twoId, 2);

        const onePath = downloadPath('host-burn-one.txt');
        await hostDownload(oneId, onePath);
        const oneGone = await page.evaluate((fileId) => !vfs.findNode(fileId), oneId);
        checks.ok('Host 1-DL download removes file', oneGone, 'exists=' + !oneGone);
        checks.ok('Host 1-DL download content correct', fs.readFileSync(onePath, 'utf8') === 'ONE', fs.readFileSync(onePath, 'utf8'));

        await hostDownload(twoId, downloadPath('host-burn-two-1.txt'));
        const afterOne = await page.evaluate((fileId) => {
            const node = vfs.findNode(fileId);
            return node
                ? { exists: true, count: node.burnDownloadsCount, max: node.burnMaxDownloads }
                : { exists: false };
        }, twoId);
        checks.ok('Host 2-DL first download keeps file', afterOne.exists && afterOne.count === 1, JSON.stringify(afterOne));

        await hostDownload(twoId, downloadPath('host-burn-two-2.txt'));
        const afterTwo = await page.evaluate((fileId) => !!vfs.findNode(fileId), twoId);
        checks.ok('Host 2-DL second download removes file', !afterTwo, 'exists=' + afterTwo);

        const pageErrors = realPageErrors(errors);
        checks.ok('No page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)));
    } finally {
        closeOutcome = await closeBrowser(browser);
    }

    finishAndExit(checks, closeOutcome);
})().catch((error) => {
    console.error('FATAL', error);
    process.exit(1);
});
