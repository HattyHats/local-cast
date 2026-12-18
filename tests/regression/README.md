# P0 Regression Tests

These tests check the five P0 fixes and their follow-up findings:

1. Python code isolation (sandboxed Pyodide worker)
2. Vault encryption when files or folders move across a vault boundary
3. Host burn-limit consumption on every host download path
4. Burn Server storage cleanup, including blocked-deletion reporting
5. Guest delete inside an unlocked vault
6. Bulk ZIP downloads exclude burn-protected files
7. Asset version, service-worker cache, and offline shell consistency

## Requirements

- Node.js 18 or newer
- Playwright with a Chrome or Chromium browser
- Python 3 (used by the test runner to serve the app)

The tests use Playwright from `PLAYWRIGHT_PATH`, from a normal `playwright`
package, or from a sibling `node_modules` folder. They use Google Chrome when
it is installed. Otherwise, Playwright uses its own browser.

The Python test downloads Pyodide and the guest-delete test uses the PeerJS
signaling broker by default. Set LOCALCAST_LOCAL_RTC=1 to run guest deletion
over a real local data channel with test signaling. The rtc-transfer test
always uses this local setup. It covers chat and byte-for-byte downloads
without exercising PeerJS or an external relay. Python still requires Pyodide.

## Run all tests

```bash
node tests/regression/run-all.js
```

The runner starts `server.py` on a free port bound to `127.0.0.1`, runs every
`*.test.js` file, prints one summary line per file, stops the server, and exits
with code 1 if any test fails. Downloads go to a unique run folder in the
system temp directory. Server output goes to `server.log` in that folder.

## Run selected tests

```bash
node tests/regression/run-all.js python
node tests/regression/run-all.js vault burn
```

The arguments are substring filters on the file names.

## Run one test against an existing server

Start the app server first:

```bash
python3 server.py 8888
```

Then run a test file directly:

```bash
LOCALCAST_URL=http://127.0.0.1:8888/index.html node tests/regression/vault-move.test.js
```

## Environment variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `LOCALCAST_URL` | App page URL | `http://127.0.0.1:8888/index.html` |
| `LOCALCAST_TEST_DOWNLOADS` | Base folder for run downloads; a unique `run-<timestamp>` subfolder is used | `<temp>/localcast-regression-downloads` |
| `PLAYWRIGHT_PATH` | Path to the Playwright package | auto-detect |
| `CHROME_PATH` | Path to a Chrome/Chromium binary | auto-detect |
| `PYTHON` | Python command for the runner | `python3` |
| `LOCALCAST_TEST_TIMEOUT_MS` | Per-test timeout | `180000` |

## Notes

- The page loads third-party ad scripts. Their sandboxed iframes can log
  storage access errors. The tests ignore that known external noise, but they
  still fail on Local-Cast page errors.
- `version-cache.test.js` reads `index.html` and `sw.js` and checks that the
  served versions and cache name match. It does not hardcode a release number.
- The ZIP tests open the downloaded archives and check that burn-protected
  entries are absent and normal entries are present.
- The tests use a fresh browser context per case. They do not change project
  data or files outside the temp download folder.
