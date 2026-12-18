'use strict';

// P0: Python must run isolated from the host page DOM and storage, and an
// infinite loop must stop at the 5s sandbox timeout.

const { launchBrowser, appUrl, boot, createChecks, realPageErrors } = require('./lib');

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();

    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(String(error)));

        await page.goto(appUrl('python'), { waitUntil: 'domcontentloaded' });
        await boot(page);
        await page.waitForSelector('#host-view:not(.hidden)');
        await page.waitForTimeout(1200);

        await page.evaluate(() => window.openQuickPadModal());
        await page.waitForSelector('#scratchpad-modal:not(.hidden)');

        const code = [
            'import js',
            'print("py=" + str(2+2))',
            'try:',
            '    print("parent_title=" + js.parent.document.title)',
            'except Exception as e:',
            '    print("parent_blocked=" + type(e).__name__)',
            'try:',
            '    print("frame_title=" + js.document.title)',
            'except Exception as e:',
            '    print("frame_blocked=" + type(e).__name__)',
            'print("isolation_done")'
        ].join('\n');

        await page.evaluate((source) => createPadTab('isolation.py', source), code);
        await page.waitForTimeout(400);
        await page.click('#btn-pad-run');

        let output = '';
        for (let i = 0; i < 45; i++) {
            await page.waitForTimeout(1000);
            output = await page.locator('#pad-console-output').innerText().catch(() => '');
            if (output.includes('isolation_done') || /timed out|Failed to load/i.test(output)) break;
        }
        console.log('PY_OUTPUT', output.replace(/\n/g, ' | ').slice(-700));

        checks.ok('Python normal output works', output.includes('py=4'), output.match(/py=4/)?.[0] || 'missing');
        checks.ok('Python cannot read host title', !output.includes('Local-Cast'), output.includes('Local-Cast') ? 'HOST TITLE LEAKED' : 'no host title');
        checks.ok('Python parent DOM access blocked', output.includes('parent_blocked='), output.match(/parent_blocked=\w+/)?.[0] || 'missing');

        await page.evaluate((source) => createPadTab('loop.py', source), 'while True:\n    pass');
        await page.waitForTimeout(300);
        await page.evaluate(() => {
            window.__pythonSandboxTiming = { loadedAt: null };
            window.addEventListener('message', (event) => {
                const data = event.data;
                if (data && data.type === 'loaded' && window.__pythonSandboxTiming.loadedAt === null) {
                    window.__pythonSandboxTiming.loadedAt = Date.now();
                }
            });
        });
        const startTime = Date.now();
        await page.click('#btn-pad-run');

        // Each run downloads Pyodide from the internet. The app starts its 5s
        // timer only after that load, so allow up to 30s for the message.
        let timeoutOutput = '';
        let timeoutSeenAt = 0;
        for (let i = 0; i < 30; i++) {
            await page.waitForTimeout(1000);
            timeoutOutput = await page.locator('#pad-console-output').innerText().catch(() => '');
            if (/exceeded the 5s sandbox timeout/i.test(timeoutOutput)) {
                timeoutSeenAt = Date.now();
                break;
            }
            if (/Python runtime load timed out|Failed to load Python runtime/i.test(timeoutOutput)) break;
        }
        const responsive = await page.evaluate(() => 1 + 1);
        const timing = await page.evaluate(() => window.__pythonSandboxTiming || { loadedAt: null });
        const afterLoadMs = timing.loadedAt && timeoutSeenAt ? timeoutSeenAt - timing.loadedAt : null;
        const stopDetail = 'afterLoad=' + (afterLoadMs === null ? 'missing' : Math.round(afterLoadMs / 1000) + 's') +
            ' total=' + Math.round((Date.now() - startTime) / 1000) + 's' +
            ' output=' + timeoutOutput.replace(/\n/g, ' | ').slice(-160);

        checks.ok('Python infinite loop stops at 5s', afterLoadMs !== null && afterLoadMs >= 4000 && afterLoadMs <= 8000, stopDetail);
        checks.ok('Page stays responsive after timeout', responsive === 2, '1+1=' + responsive);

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
