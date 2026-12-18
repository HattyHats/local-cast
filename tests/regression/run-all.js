'use strict';

// Run every Local-Cast regression test against a fresh local server.
// Usage:
//   node tests/regression/run-all.js            run all tests
//   node tests/regression/run-all.js python     run files whose name contains "python"
//   node tests/regression/run-all.js burn vault run several name filters

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');

const REGRESSION_DIR = __dirname;
const PROJECT_ROOT = path.resolve(REGRESSION_DIR, '../..');
const DOWNLOAD_ROOT = process.env.LOCALCAST_TEST_DOWNLOADS
    || path.join(os.tmpdir(), 'localcast-regression-downloads');
const TEST_TIMEOUT_MS = Number(process.env.LOCALCAST_TEST_TIMEOUT_MS || 180000);
const RUN_STAMP = new Date().toISOString().replace(/[:.]/g, '-');
const DOWNLOAD_DIR = path.join(DOWNLOAD_ROOT, 'run-' + RUN_STAMP);
const SERVER_LOG = path.join(DOWNLOAD_DIR, 'server.log');

const filters = process.argv.slice(2);
const allTests = fs.readdirSync(REGRESSION_DIR)
    .filter((file) => file.endsWith('.test.js'))
    .sort();
const selectedTests = filters.length
    ? allTests.filter((file) => filters.some((filter) => file.includes(filter)))
    : allTests;

if (selectedTests.length === 0) {
    console.error(`No test file matches: ${filters.join(', ')}`);
    process.exit(1);
}

function getFreePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.unref();
        probe.on('error', reject);
        probe.listen(0, '127.0.0.1', () => {
            const { port } = probe.address();
            probe.close(() => resolve(port));
        });
    });
}

function waitForServer(url, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    return new Promise((resolve, reject) => {
        function attempt() {
            http.get(url, (response) => {
                response.resume();
                if (response.statusCode === 200) resolve();
                else retry(new Error(`HTTP ${response.statusCode}`));
            }).on('error', retry);
        }
        function retry(error) {
            if (Date.now() > deadline) {
                reject(new Error(`Server did not start: ${error.message}`));
                return;
            }
            setTimeout(attempt, 200);
        }
        attempt();
    });
}

function runTest(file, env) {
    return new Promise((resolve) => {
        const child = spawn(process.execPath, [path.join(REGRESSION_DIR, file)], {
            cwd: PROJECT_ROOT,
            env,
            stdio: 'inherit'
        });
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            console.error(`TIMEOUT: ${file} exceeded ${TEST_TIMEOUT_MS}ms`);
            try { child.kill('SIGKILL'); } catch (error) {}
        }, TEST_TIMEOUT_MS);

        child.on('exit', (code, signal) => {
            clearTimeout(timer);
            resolve({ file, code: (timedOut || signal) ? 1 : (code || 0) });
        });
        child.on('error', (error) => {
            clearTimeout(timer);
            console.error(`Could not start ${file}: ${error.message}`);
            resolve({ file, code: 1 });
        });
    });
}

(async () => {
    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
    const serverLogFd = fs.openSync(SERVER_LOG, 'w');

    const port = await getFreePort();
    const url = `http://127.0.0.1:${port}/index.html`;
    const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const server = spawn(python, ['server.py', String(port), '127.0.0.1'], {
        cwd: PROJECT_ROOT,
        stdio: ['ignore', serverLogFd, serverLogFd]
    });

    let serverExited = false;
    server.on('exit', () => { serverExited = true; });

    function stopServer() {
        if (!serverExited) {
            try { server.kill('SIGTERM'); } catch (error) {}
        }
    }

    process.on('SIGINT', () => {
        stopServer();
        process.exit(130);
    });

    try {
        await Promise.race([
            waitForServer(url),
            new Promise((_, reject) => server.once('error', reject))
        ]);
        console.log(`Local-Cast test server: ${url}`);
        console.log(`Downloads: ${DOWNLOAD_DIR}`);
        console.log(`Server log: ${SERVER_LOG}`);
        console.log(`Running ${selectedTests.length} test file(s)\n`);

        const env = {
            ...process.env,
            LOCALCAST_URL: url,
            LOCALCAST_TEST_DOWNLOADS: DOWNLOAD_DIR
        };

        const results = [];
        for (const file of selectedTests) {
            console.log(`\n=== ${file} ===`);
            const result = await runTest(file, env);
            results.push(result);
            console.log(`=== ${file}: ${result.code === 0 ? 'PASS' : 'FAIL'} ===`);
        }

        const failed = results.filter((result) => result.code !== 0);
        console.log('\n========================================');
        console.log(`${results.length - failed.length}/${results.length} test files passed`);
        if (failed.length > 0) {
            console.log('Failed: ' + failed.map((result) => result.file).join(', '));
            process.exitCode = 1;
        }
        console.log('========================================');
    } finally {
        stopServer();
        try { fs.closeSync(serverLogFd); } catch (error) {}
    }
})().catch((error) => {
    console.error('FATAL', error);
    console.error('Server log: ' + SERVER_LOG);
    process.exit(1);
});
