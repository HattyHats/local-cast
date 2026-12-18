'use strict';

// Release smoke test: the served asset versions must match index.html and
// sw.js, and the offline app shell must still boot from the cache.
// Versions are read from the project files, so a release bump does not need a
// test edit.

const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT, launchBrowser, appUrl, boot, createChecks, realPageErrors } = require('./lib');

function readVersionInfo() {
    const html = fs.readFileSync(path.join(PROJECT_ROOT, 'index.html'), 'utf8');
    const swSource = fs.readFileSync(path.join(PROJECT_ROOT, 'sw.js'), 'utf8');

    const appVersion = html.match(/app\.js\?v=(\d+)/)?.[1];
    const swVersion = html.match(/sw\.js\?v=(\d+)/)?.[1];
    const cacheName = swSource.match(/CACHE_NAME\s*=\s*['"]([^'"]+)['"]/)?.[1];

    return { appVersion, swVersion, cacheName };
}

(async () => {
    const checks = createChecks();
    const versionInfo = readVersionInfo();
    checks.ok('index.html has an app version', !!versionInfo.appVersion, JSON.stringify(versionInfo));
    checks.ok('index.html has a service-worker version', !!versionInfo.swVersion, JSON.stringify(versionInfo));
    checks.ok('sw.js has a cache name', !!versionInfo.cacheName, JSON.stringify(versionInfo));

    const browser = await launchBrowser();
    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(String(error)));

        await page.goto(appUrl('version'), { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(500);
        await boot(page);
        await page.waitForSelector('#host-view:not(.hidden)');
        await page.waitForTimeout(1200);

        const src = await page.evaluate(() => document.querySelector('script[src^="app.js"]')?.getAttribute('src'));
        checks.ok('Served app version matches index.html', src === 'app.js?v=' + versionInfo.appVersion, src);

        const registration = await page.evaluate(async () => {
            const ready = await navigator.serviceWorker.ready;
            await new Promise((resolve) => setTimeout(resolve, 700));
            return {
                script: ready.active && ready.active.scriptURL,
                caches: await caches.keys()
            };
        });

        const config = await page.evaluate(() => ({ version: LC_CONFIG.ASSET_VERSION, cache: LC_CONFIG.CACHE_NAME }));
        checks.ok('Runtime assets match the release', String(config.version) === versionInfo.appVersion &&
            versionInfo.appVersion === versionInfo.swVersion && config.cache === versionInfo.cacheName, JSON.stringify(config));
        const expectedSwSuffix = 'sw.js?v=' + versionInfo.swVersion;
        checks.ok('Service worker version matches index.html', (registration.script || '').includes(expectedSwSuffix), registration.script);
        checks.ok('Cache name matches sw.js', registration.caches.includes(versionInfo.cacheName), registration.caches.join(','));
        checks.ok('Cache name matches service-worker version', versionInfo.cacheName === 'localcast-v' + versionInfo.swVersion, versionInfo.cacheName + ' vs localcast-v' + versionInfo.swVersion);

        await context.setOffline(true);
        await page.reload({ waitUntil: 'domcontentloaded' });
        const offlineBoot = await page.waitForSelector('#host-view:not(.hidden)', { timeout: 15000 })
            .then(() => true)
            .catch(() => false);
        await context.setOffline(false);

        checks.ok('Offline shell still boots', offlineBoot);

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
