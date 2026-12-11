'use strict';

// P0 follow-up: If another tab holds an IndexedDB open, Burn Server must not
// claim success. It must show a storage warning and leave the blocked database
// visible.

const { launchBrowser, appUrl, boot, createChecks, realPageErrors } = require('./lib');

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();

    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(String(error)));

        await page.goto(appUrl('burnblock'), { waitUntil: 'domcontentloaded' });
        await boot(page);
        await page.waitForSelector('#host-view:not(.hidden)');
        await page.waitForTimeout(1000);

        // Keep this database open to simulate another tab holding storage.
        await page.evaluate(() => new Promise((resolve, reject) => {
            const request = indexedDB.open('BurnLockDB', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('locks');
            request.onsuccess = () => { window.__burnLockDB = request.result; resolve(); };
            request.onerror = () => reject(request.error);
        }));

        await page.click('#btn-burn');
        await page.waitForSelector('#cyber-dialog-modal:not(.hidden)');
        await page.fill('#cyber-dialog-input', '0');
        await page.click('#btn-cyber-confirm');
        await page.waitForTimeout(2600);

        const state = await page.evaluate(async () => ({
            warning: !!document.getElementById('burn-storage-warning'),
            warningText: document.getElementById('burn-storage-warning')?.textContent || '',
            dbs: (await indexedDB.databases()).map((db) => db.name)
        }));

        checks.ok('Blocked deletion shows warning', state.warning, state.warningText);
        checks.ok('Blocked database is not reported as purged', state.dbs.includes('BurnLockDB'), JSON.stringify(state.dbs));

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
