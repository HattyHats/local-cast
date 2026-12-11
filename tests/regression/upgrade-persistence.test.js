'use strict';

// User-data guard: existing QuickPad notes and VFS files must survive a
// cache clear, a service-worker reset, and a reload.

const { launchBrowser, closeBrowser, finishAndExit, appUrl, boot, createChecks, realPageErrors } = require('./lib');

const NOTE = 'PERSISTED-NOTE-2026';
const FILE = 'persist-me.txt';
const FILE_CONTENT = 'PERSISTED-FILE';

async function readVfsFile(page, name) {
    return page.evaluate(async (fileName) => {
        const node = vfs.root.children.find((child) => child.name === fileName);
        if (!node || !node.fileObj) return null;
        if (typeof node.fileObj.text === 'function') return node.fileObj.text();
        return new Response(node.fileObj).text();
    }, name);
}

async function waitForVfsSave(page, name, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const names = await page.evaluate(async () => {
            const root = await localforage.getItem('vfs_root');
            return root && root.children ? root.children.map((child) => child.name) : [];
        });
        if (names.includes(name)) return true;
        await page.waitForTimeout(200);
    }
    return false;
}

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();
    let closeOutcome = 'closed';

    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(String(error)));

        try {
            await page.goto(appUrl('persist'), { waitUntil: 'domcontentloaded' });
            await boot(page);
            await page.waitForSelector('#host-view:not(.hidden)', { timeout: 15000 });
            await page.waitForTimeout(1000);

            // Type the note so the app's own save path runs.
            await page.evaluate(() => window.openQuickPadModal());
            await page.waitForSelector('#scratchpad-modal:not(.hidden)', { timeout: 10000 });
            await page.fill('#pad-editor', NOTE);
            const noteSaved = await page.waitForFunction((note) => {
                const raw = localStorage.getItem('localcast_native_pad');
                if (!raw) return false;
                try {
                    const saved = JSON.parse(raw);
                    return !!(saved.files && saved.files[0] && saved.files[0].content === note);
                } catch (error) {
                    return false;
                }
            }, NOTE, { timeout: 5000 }).then(() => true).catch(() => false);
            checks.ok('QuickPad saves the note before reload', noteSaved, 'key=localcast_native_pad');
            await page.click('#btn-close-scratchpad');

            await page.setInputFiles('#file-input', {
                name: FILE,
                mimeType: 'text/plain',
                buffer: Buffer.from(FILE_CONTENT)
            });
            await page.waitForFunction(
                (name) => vfs.root.children.some((child) => child.name === name),
                FILE,
                { timeout: 10000 }
            ).catch(() => {});
            const fileBefore = await page.evaluate((name) => vfs.root.children.some((child) => child.name === name), FILE);
            checks.ok('File is in the VFS before reload', fileBefore, 'exists=' + fileBefore);

            const contentBefore = await readVfsFile(page, FILE);
            checks.ok('File content is correct before reload', contentBefore === FILE_CONTENT, JSON.stringify(contentBefore));

            // Let the normal 250ms VFS auto-save complete.
            const autoSaved = await waitForVfsSave(page, FILE);
            checks.ok('VFS changes are saved before reload', autoSaved, '');

            const cacheState = await page.evaluate(async () => {
                const registrations = await navigator.serviceWorker.getRegistrations();
                await Promise.all(registrations.map((registration) => registration.unregister()));
                const keys = await caches.keys();
                await Promise.all(keys.map((key) => caches.delete(key)));
                return { registrations: registrations.length, caches: await caches.keys() };
            });
            checks.ok('Service-worker caches are cleared before reload', cacheState.caches.length === 0, JSON.stringify(cacheState));

            await page.reload({ waitUntil: 'domcontentloaded' });
            await boot(page);
            await page.waitForSelector('#host-view:not(.hidden)', { timeout: 15000 });
            await page.waitForTimeout(800);

            const noteAfter = await page.evaluate(() => {
                const raw = localStorage.getItem('localcast_native_pad');
                const saved = raw ? JSON.parse(raw) : null;
                return saved && saved.files && saved.files[0] ? saved.files[0].content : null;
            });
            checks.ok('QuickPad note survives reload', noteAfter === NOTE, JSON.stringify(noteAfter));

            await page.evaluate(() => window.openQuickPadModal());
            await page.waitForSelector('#scratchpad-modal:not(.hidden)', { timeout: 10000 });
            const editorValue = await page.inputValue('#pad-editor');
            checks.ok('QuickPad opens with the saved note', editorValue === NOTE, JSON.stringify(editorValue));

            await page.waitForFunction(
                (name) => vfs.root.children.some((child) => child.name === name),
                FILE,
                { timeout: 10000 }
            ).catch(() => {});
            const contentAfter = await readVfsFile(page, FILE);
            checks.ok('File content survives reload', contentAfter === FILE_CONTENT, JSON.stringify(contentAfter));

            const pageErrors = realPageErrors(errors);
            checks.ok('No page errors', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 3)));
        } finally {
            await context.close().catch(() => {});
        }
    } finally {
        closeOutcome = await closeBrowser(browser);
    }

    finishAndExit(checks, closeOutcome);
})().catch((error) => {
    console.error('FATAL', error);
    process.exit(1);
});
