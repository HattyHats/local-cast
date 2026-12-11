'use strict';

// P0 follow-up: The media preview modal must consume a burn limit for both
// images and PDFs, not only for context-menu downloads.

const { launchBrowser, closeBrowser, finishAndExit, appUrl, boot, createChecks, downloadPath, realPageErrors } = require('./lib');

const ONE_PIXEL_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl9sAAAAASUVORK5CYII=',
    'base64'
);

const PDF = Buffer.from(
    '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n' +
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\n' +
    'trailer\n<< /Root 1 0 R >>\n%%EOF\n'
);

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();
    let closeOutcome = 'closed';

    try {
        async function arm(page, fileId, maxDownloads = 1) {
            await page.click('.file-item[data-id="' + fileId + '"]', { button: 'right' });
            await page.waitForSelector('#context-menu:not(.hidden)');
            await page.click('#ctx-burn');
            await page.waitForSelector('#burn-protocol-modal:not(.hidden)');
            await page.fill('#burn-max-downloads-input', String(maxDownloads));
            await page.fill('#burn-timer-minutes-input', '0');
            await page.click('#btn-arm-burn-protocol');
            await page.waitForTimeout(600);
        }

        // Image in the media modal.
        {
            const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', (error) => errors.push(String(error)));

            await page.goto(appUrl('burnmedia'), { waitUntil: 'domcontentloaded' });
            await boot(page);
            await page.waitForSelector('#host-view:not(.hidden)');
            await page.waitForTimeout(1200);

            await page.setInputFiles('#file-input', [
                { name: 'burn-image.png', mimeType: 'image/png', buffer: ONE_PIXEL_PNG }
            ]);
            await page.waitForTimeout(1200);
            const imageId = await page.evaluate(() => vfs.root.children.find((child) => child.name === 'burn-image.png').id);

            await arm(page, imageId);
            await page.dblclick('.file-item[data-id="' + imageId + '"]');
            await page.waitForSelector('#media-modal:not(.hidden)', { timeout: 8000 });
            await page.waitForTimeout(500);

            const downloadPromise = page.waitForEvent('download', { timeout: 15000 });
            await page.click('#btn-download-media');
            const download = await downloadPromise;
            await download.saveAs(downloadPath('burn-image.png'));
            await download.delete().catch(() => {});
            await page.waitForTimeout(1000);

            const gone = await page.evaluate((fileId) => !vfs.findNode(fileId), imageId);
            checks.ok('Media modal download consumes 1-DL burn', gone, 'exists=' + !gone);

            const pageErrors = realPageErrors(errors);
            checks.ok('Media: no page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)));
            await context.close();
        }

        // PDF in the media modal.
        {
            const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', (error) => errors.push(String(error)));

            await page.goto(appUrl('burnpdf'), { waitUntil: 'domcontentloaded' });
            await boot(page);
            await page.waitForSelector('#host-view:not(.hidden)');
            await page.waitForTimeout(1000);

            await page.setInputFiles('#file-input', [
                { name: 'burn.pdf', mimeType: 'application/pdf', buffer: PDF }
            ]);
            await page.waitForTimeout(1200);
            const pdfId = await page.evaluate(() => vfs.root.children.find((child) => child.name === 'burn.pdf').id);

            await arm(page, pdfId);
            await page.dblclick('.file-item[data-id="' + pdfId + '"]');
            await page.waitForSelector('#media-modal:not(.hidden)', { timeout: 8000 });
            await page.waitForTimeout(400);

            const downloadPromise = page.waitForEvent('download', { timeout: 15000 });
            await page.click('#btn-download-media');
            const download = await downloadPromise;
            await download.saveAs(downloadPath('burn.pdf'));
            await download.delete().catch(() => {});
            await page.waitForTimeout(1000);

            const gone = await page.evaluate((fileId) => !vfs.findNode(fileId), pdfId);
            checks.ok('PDF modal download consumes 1-DL burn', gone, 'exists=' + !gone);

            const pageErrors = realPageErrors(errors);
            checks.ok('PDF: no page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)));
            await context.close();
        }

        // 2-DL image: one click must consume exactly one count.
        {
            const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', (error) => errors.push(String(error)));

            await page.goto(appUrl('burnmedia2'), { waitUntil: 'domcontentloaded' });
            await boot(page);
            await page.waitForSelector('#host-view:not(.hidden)');
            await page.waitForTimeout(1200);

            await page.setInputFiles('#file-input', [
                { name: 'two-dl-image.png', mimeType: 'image/png', buffer: ONE_PIXEL_PNG }
            ]);
            await page.waitForTimeout(1200);
            const imageId = await page.evaluate(() => vfs.root.children.find((child) => child.name === 'two-dl-image.png').id);

            await arm(page, imageId, 2);
            await page.dblclick('.file-item[data-id="' + imageId + '"]');
            await page.waitForSelector('#media-modal:not(.hidden)', { timeout: 8000 });
            await page.waitForTimeout(500);

            let downloadPromise = page.waitForEvent('download', { timeout: 15000 });
            await page.click('#btn-download-media');
            let download = await downloadPromise;
            await download.saveAs(downloadPath('two-dl-image-1.png'));
            await download.delete().catch(() => {});
            await page.waitForTimeout(900);

            const afterFirst = await page.evaluate((fileId) => {
                const node = vfs.findNode(fileId);
                return node ? { exists: true, count: node.burnDownloadsCount || 0 } : { exists: false };
            }, imageId);
            checks.ok('2-DL media first download counts once', afterFirst.exists && afterFirst.count === 1, JSON.stringify(afterFirst));

            downloadPromise = page.waitForEvent('download', { timeout: 15000 });
            await page.click('#btn-download-media');
            download = await downloadPromise;
            await download.saveAs(downloadPath('two-dl-image-2.png'));
            await download.delete().catch(() => {});
            await page.waitForTimeout(900);

            const gone = await page.evaluate((fileId) => !vfs.findNode(fileId), imageId);
            checks.ok('2-DL media second download removes file', gone, 'exists=' + !gone);

            const pageErrors = realPageErrors(errors);
            checks.ok('2-DL media: no page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)));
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
