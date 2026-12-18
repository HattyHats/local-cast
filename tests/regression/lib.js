'use strict';

// Shared helpers for the Local-Cast P0 regression tests.
// These tests drive a real Chrome/Chromium browser with Playwright.

const fs = require('fs');
const os = require('os');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '../..');

function loadPlaywright() {
    const candidates = [
        process.env.PLAYWRIGHT_PATH,
        'playwright',
        path.resolve(PROJECT_ROOT, '../node_modules/playwright')
    ].filter(Boolean);

    for (const candidate of candidates) {
        try {
            return require(candidate);
        } catch (error) {
            // Try the next location.
        }
    }
    throw new Error(
        'Playwright was not found. Install it with "npm install playwright" or set PLAYWRIGHT_PATH to the package folder.'
    );
}

const { chromium } = loadPlaywright();

const CHROME_CANDIDATES = [
    process.env.CHROME_PATH,
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
        .filter(Boolean).map(root => path.join(root, 'Google/Chrome/Application/chrome.exe')),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
].filter(Boolean);

function chromeExecutable() {
    return CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate)) || undefined;
}

function appUrl(tag) {
    const base = process.env.LOCALCAST_URL || 'http://127.0.0.1:8888/index.html';
    const separator = base.includes('?') ? '&' : '?';
    return `${base}${separator}e2e=${tag}-${Date.now()}`;
}

const DOWNLOAD_DIR = process.env.LOCALCAST_TEST_DOWNLOADS
    || path.join(os.tmpdir(), 'localcast-regression-downloads');

function downloadPath(name) {
    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
    return path.join(DOWNLOAD_DIR, name);
}

async function launchBrowser(extraArgs = []) {
    return chromium.launch({
        headless: true,
        executablePath: chromeExecutable(),
        args: extraArgs
    });
}

const BROWSER_CLOSE_TIMEOUT_MS = 10000;

// A Chrome shutdown hang must not fail a run where every check passed.
async function closeBrowser(browser, timeoutMs = BROWSER_CLOSE_TIMEOUT_MS) {
    let timer;
    const limit = new Promise((resolve) => {
        timer = setTimeout(() => resolve('timeout'), timeoutMs);
    });
    const closing = browser.close().then(() => 'closed', () => 'closed');
    const outcome = await Promise.race([closing, limit]);
    clearTimeout(timer);

    if (outcome === 'timeout') {
        console.warn(`WARN | browser close did not finish in ${timeoutMs}ms; exiting with the check result`);
    }
    return outcome;
}

// Print the results, then force the process out if the browser close timed out.
function finishAndExit(checks, closeOutcome) {
    checks.finish();
    if (closeOutcome !== 'timeout') return;

    // The Playwright connection can stay open after a hung close.
    const code = process.exitCode || 0;
    const forceExit = setTimeout(() => process.exit(code), 1000);
    process.stdout.write('', () => {
        clearTimeout(forceExit);
        process.exit(code);
    });
}

async function boot(page) {
    // The intro can fade out between Playwright's visibility check and click.
    await page.evaluate(() => document.querySelector('#boot-sequence:not(.inactive) #btn-skip-boot')?.click());
    await page.locator('#boot-sequence').waitFor({ state: 'hidden', timeout: 5000 });
}

function createChecks() {
    const results = [];

    function ok(name, passed, detail = '') {
        results.push({ name, passed: !!passed, detail });
        console.log(`${passed ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
    }

    function finish() {
        const failures = results.filter((result) => !result.passed);
        console.log('FAILURES', JSON.stringify(failures));
        if (failures.length > 0) process.exitCode = 1;
    }

    return { ok, finish };
}

// Read the entry names from a ZIP file. JSZip writes a standard central
// directory, so the archive can be checked without an external unzip tool.
function zipEntries(filePath) {
    const buffer = fs.readFileSync(filePath);
    let eocd = -1;
    const oldest = Math.max(0, buffer.length - 22 - 65535);

    for (let offset = buffer.length - 22; offset >= oldest; offset--) {
        if (buffer.readUInt32LE(offset) === 0x06054b50) {
            eocd = offset;
            break;
        }
    }
    if (eocd < 0) throw new Error('ZIP end-of-central-directory not found: ' + filePath);

    const entryCount = buffer.readUInt16LE(eocd + 10);
    let offset = buffer.readUInt32LE(eocd + 16);
    const entries = [];

    for (let index = 0; index < entryCount; index++) {
        if (buffer.readUInt32LE(offset) !== 0x02014b50) {
            throw new Error('Invalid ZIP central directory entry in ' + filePath);
        }
        const nameLength = buffer.readUInt16LE(offset + 28);
        const extraLength = buffer.readUInt16LE(offset + 30);
        const commentLength = buffer.readUInt16LE(offset + 32);
        entries.push(buffer.toString('utf8', offset + 46, offset + 46 + nameLength));
        offset += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
}

// The page loads third-party ad scripts. Their sandboxed iframes can throw
// storage access errors that are unrelated to Local-Cast. Do not count that
// noise as an app regression, but print what was ignored.
function isIgnorablePageError(text) {
    return /Access is denied for this document/.test(text)
        || /The document is sandboxed and lacks the 'allow-same-origin' flag/.test(text)
        || /Failed to load resource/.test(text)
        || /ERR_BLOCKED_BY_CLIENT|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION/.test(text);
}

function realPageErrors(errors) {
    const ignored = errors.filter((text) => isIgnorablePageError(text));
    if (ignored.length > 0) {
        console.log('IGNORED_PAGE_ERRORS', ignored.length, JSON.stringify(ignored.slice(0, 3)));
    }
    return errors.filter((text) => !isIgnorablePageError(text));
}

module.exports = {
    PROJECT_ROOT,
    appUrl,
    boot,
    createChecks,
    closeBrowser,
    downloadPath,
    finishAndExit,
    launchBrowser,
    realPageErrors,
    zipEntries
};
