'use strict';

// P0: Burn Server must clear localforage, localStorage, sessionStorage, and
// every IndexedDB database, and it must show the burned screen.

const { launchBrowser, appUrl, boot, createChecks, realPageErrors } = require('./lib');

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();

    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(String(error)));

        await page.goto(appUrl('burnserver'), { waitUntil: 'domcontentloaded' });
        await boot(page);
        await page.waitForSelector('#host-view:not(.hidden)');
        await page.waitForTimeout(1200);

        await page.setInputFiles('#file-input', [{
            name: 'secret.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('secret')
        }]);
        await page.waitForTimeout(900);

        // Leave a share inbox record behind, as a real session would.
        await page.evaluate(() => new Promise((resolve, reject) => {
            const request = indexedDB.open('LocalCastShareDB', 1);
            request.onupgradeneeded = () => {
                if (!request.result.objectStoreNames.contains('shares')) {
                    request.result.createObjectStore('shares');
                }
            };
            request.onsuccess = () => {
                const db = request.result;
                const tx = db.transaction('shares', 'readwrite');
                tx.objectStore('shares').put([new File(['residue'], 'shared-residue.txt')], 'pending_files');
                tx.oncomplete = () => { db.close(); resolve(); };
                tx.onerror = () => reject(tx.error);
            };
            request.onerror = () => reject(request.error);
        }));

        await page.evaluate(() => {
            localStorage.setItem('localcast_alias', 'PersistMe');
            localStorage.setItem('localcast_theme', 'matrix');
            localStorage.setItem('localcast_avatar', 'x');
            localStorage.setItem('other_key', 'y');
        });

        await page.evaluate(async () => {
            const root = await navigator.storage.getDirectory();
            await root.getFileHandle('lc_dl_test_123.tmp', { create: true });
            await root.getFileHandle('unrelated.tmp', { create: true });
        });
        await page.click('#btn-burn');
        await page.waitForSelector('#cyber-dialog-modal:not(.hidden)');
        await page.fill('#cyber-dialog-input', '0');
        await page.click('#btn-cyber-confirm');
        await page.waitForTimeout(4500);

        const state = await page.evaluate(async () => {
            const dbNames = (await indexedDB.databases()).map((db) => db.name);
            let shareCount = null;
            if (dbNames.includes('LocalCastShareDB')) {
                shareCount = await new Promise((resolve) => {
                    const request = indexedDB.open('LocalCastShareDB');
                    request.onsuccess = () => {
                        const db = request.result;
                        try {
                            const tx = db.transaction('shares', 'readonly');
                            const query = tx.objectStore('shares').get('pending_files');
                            query.onsuccess = () => { resolve((query.result || []).length); db.close(); };
                            query.onerror = () => resolve(-1);
                        } catch (error) {
                            db.close();
                            resolve(-2);
                        }
                    };
                    request.onerror = () => resolve(-3);
                });
            }
            return {
                screen: document.body.innerText.slice(0, 500),
                local: [...Object.keys(localStorage)],
                session: [...Object.keys(sessionStorage)],
                dbNames,
                shareCount
            };
        });

        const files = await page.evaluate(async () => {
            const names = [];
            for await (const name of (await navigator.storage.getDirectory()).keys()) names.push(name);
            return names;
        });
        checks.ok('Only Local-Cast temporary downloads removed', files.includes('unrelated.tmp') && !files.includes('lc_dl_test_123.tmp'));
        checks.ok('Burn screen shown', state.screen.includes('SERVER BURNED'), state.screen.replace(/\n/g, ' '));
        checks.ok('All localStorage keys removed', state.local.length === 0, state.local.join(','));
        checks.ok('Session storage cleared', state.session.length === 0, state.session.join(','));
        checks.ok('Share inbox removed', !state.dbNames.includes('LocalCastShareDB') || state.shareCount === 0, 'dbs=' + JSON.stringify(state.dbNames) + ' shareCount=' + state.shareCount);
        checks.ok('App databases removed', !state.dbNames.includes('LocalCast') && !state.dbNames.includes('swarmChunks'), JSON.stringify(state.dbNames));

        const pageErrors = realPageErrors(errors);
        checks.ok('No page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)));
        console.log('STATE', JSON.stringify(state));
    } finally {
        await browser.close();
    }

    checks.finish();
})().catch((error) => {
    console.error('FATAL', error);
    process.exit(1);
});
