'use strict';

// Regression test for the Better File Explorer, Keyboard Shortcut Help, and
// extracted feature modules. Runs against the local static test server.

const fs = require('fs');
const { launchBrowser, appUrl, boot, createChecks, realPageErrors, closeBrowser, finishAndExit, downloadPath, zipEntries } = require('./lib');

const FEATURE_MODULES = [
    'js/archive.js',
    'js/voice-masking.js',
    'js/markdown.js',
    'js/whiteboard.js',
    'js/screen-intercom.js',
    'js/privacy-inspector.js',
    'js/themes.js',
    'js/background-animation.js',
    'js/cli.js',
    'js/jukebox.js',
    'js/arcade.js',
    'js/code-runner.js',
    'js/watch-party.js',
    'js/cyberboard.js',
    'js/explorer.js',
    'js/shortcuts.js'
];

async function seedHostExplorer(page) {
    await page.evaluate(() => {
        const root = window.vfs.root;
        root.children.length = 0;
        root.children.push(
            {
                id: 'folder_a', name: 'ZetaFolder', type: 'folder', parent: root, createdAt: 5000,
                children: [
                    { id: 'x1', name: 'inner.txt', type: 'file', size: 10, createdAt: 1, parent: null },
                    { id: 'x2', name: 'secret.txt', type: 'file', size: 10, createdAt: 2, isHidden: true, parent: null }
                ]
            },
            { id: 'file_a', name: 'alpha-report.md', type: 'file', size: 2048, mime: 'text/markdown', createdAt: 3000, parent: root },
            { id: 'file_b', name: 'beta.js', type: 'file', size: 512, mime: 'application/javascript', createdAt: 1000, parent: root },
            { id: 'file_c', name: 'gamma.png', type: 'file', size: 4096, mime: 'image/png', createdAt: 4000, parent: root }
        );
        root.children[0].children.forEach(ch => { ch.parent = root.children[0]; });
        window.vfs.currentDir = root;
        renderHostExplorer();
    });
    await page.waitForTimeout(120);
}

function readHostGrid(page) {
    return page.evaluate(() => ({
        names: Array.from(document.querySelectorAll('#host-file-grid .file-item .item-name')).map(el => el.textContent.trim()),
        metas: Array.from(document.querySelectorAll('#host-file-grid .file-item .item-meta')).map(el => el.textContent.trim()),
        count: document.getElementById('host-item-count').textContent.trim()
    }));
}

async function runDesktopChecks(browser, checks) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));

    await page.goto(appUrl('explorer-shortcuts'), { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    await boot(page);
    await page.waitForSelector('#host-view:not(.hidden)', { timeout: 10000 });
    await page.waitForTimeout(500);

    // Extracted modules load and work.
    const moduleState = await page.evaluate((moduleList) => {
        const globalsOk = ['renderMarkdownToHtml', 'renderPadPreview', 'openWhiteboardModal', 'openCyberboardModal', 'printCli', 'applyTheme', 'initNetworkBackground', 'openPrivacyInspector', 'openArcade']
            .every(name => typeof window[name] === 'function' || typeof eval('typeof ' + name) === 'string' && eval('typeof ' + name) === 'function');
        const scripts = Array.from(document.querySelectorAll('script[src]')).map(s => s.getAttribute('src').split('?')[0]);
        return {
            globalsOk,
            scriptsLoaded: moduleList.every(src => scripts.includes(src)),
            markdown: renderMarkdownToHtml('# Hello\n\n**bold**').includes('<h1') && renderMarkdownToHtml('**bold**').includes('<strong>'),
            themeWorks: (() => {
                const prev = localStorage.getItem('localcast_theme');
                applyTheme('matrix');
                const ok = document.documentElement.style.getPropertyValue('--neon-blue').trim() !== '';
                applyTheme(prev || 'cyberpunk');
                return ok;
            })()
        };
    }, FEATURE_MODULES);
    checks.ok('Extracted feature modules are loaded and expose their functions', moduleState.scriptsLoaded && moduleState.globalsOk, JSON.stringify(moduleState));
    checks.ok('Extracted markdown and theme modules run', moduleState.markdown && moduleState.themeWorks, JSON.stringify(moduleState));
    checks.ok('No page errors on boot', realPageErrors(errors).length === 0, JSON.stringify(realPageErrors(errors).slice(0, 3)));

    await seedHostExplorer(page);

    // Explorer rendering: folders first, sizes, folder count excludes hidden Dead Drop child, type icons.
    let grid = await readHostGrid(page);
    checks.ok('Default sort puts folders first, then files A-Z', JSON.stringify(grid.names) === JSON.stringify(['ZetaFolder', 'alpha-report.md', 'beta.js', 'gamma.png']), JSON.stringify(grid.names));
    checks.ok('Explorer shows folder count (visible children only) and file sizes', grid.metas.includes('1 item') && grid.metas.includes('2.0 KB') && grid.metas.includes('512 B') && grid.metas.includes('4.0 KB'), JSON.stringify(grid.metas));
    const iconState = await page.evaluate(() => ({
        code: !!document.querySelector('#host-file-grid .file-icon.type-code'),
        image: !!document.querySelector('#host-file-grid .file-icon.type-image'),
        doc: !!document.querySelector('#host-file-grid .file-icon.type-doc')
    }));
    checks.ok('Explorer uses file-kind icons', iconState.code && iconState.image && iconState.doc, JSON.stringify(iconState));

    // Quick filter, clear button, empty state, Escape.
    await page.fill('#host-filter', 'beta');
    await page.waitForTimeout(100);
    grid = await readHostGrid(page);
    checks.ok('Folder quick filter narrows the list and updates the count', JSON.stringify(grid.names) === JSON.stringify(['beta.js']) && grid.count === '1 of 4 shown', JSON.stringify(grid));
    checks.ok('Filter clear button is visible while filtering', await page.evaluate(() => !document.getElementById('host-filter-clear').classList.contains('hidden')));

    await page.fill('#host-filter', 'zzzz');
    await page.waitForTimeout(100);
    const emptyState = await page.evaluate(() => ({
        hasMessage: !!document.querySelector('#host-file-grid .explorer-empty-state'),
        hasClear: !!document.getElementById('host-clear-filter-empty')
    }));
    checks.ok('Filter empty state shows a clear action', emptyState.hasMessage && emptyState.hasClear, JSON.stringify(emptyState));

    await page.click('#host-clear-filter-empty');
    await page.waitForTimeout(100);
    const afterEmptyClear = await page.evaluate(() => ({
        value: document.getElementById('host-filter').value,
        focused: document.activeElement && document.activeElement.id,
        items: document.querySelectorAll('#host-file-grid .file-item').length
    }));
    checks.ok('Empty-state clear resets the filter and returns focus', afterEmptyClear.value === '' && afterEmptyClear.focused === 'host-filter' && afterEmptyClear.items === 4, JSON.stringify(afterEmptyClear));

    await page.fill('#host-filter', 'gamma');
    await page.waitForTimeout(80);
    await page.press('#host-filter', 'Escape');
    await page.waitForTimeout(100);
    const afterEscape = await page.evaluate(() => ({ value: document.getElementById('host-filter').value, items: document.querySelectorAll('#host-file-grid .file-item').length }));
    checks.ok('Escape clears the folder filter', afterEscape.value === '' && afterEscape.items === 4, JSON.stringify(afterEscape));

    // All sort modes keep folders first and order files as expected.
    await page.selectOption('#sort-select-host', 'name-desc');
    await page.waitForTimeout(100);
    grid = await readHostGrid(page);
    checks.ok('Name-desc sort keeps folders first and reverses file order', JSON.stringify(grid.names) === JSON.stringify(['ZetaFolder', 'gamma.png', 'beta.js', 'alpha-report.md']), JSON.stringify(grid.names));
    await page.selectOption('#sort-select-host', 'type');
    await page.waitForTimeout(100);
    grid = await readHostGrid(page);
    checks.ok('Type sort keeps folders first and orders files by extension', JSON.stringify(grid.names) === JSON.stringify(['ZetaFolder', 'beta.js', 'alpha-report.md', 'gamma.png']), JSON.stringify(grid.names));
    await page.selectOption('#sort-select-host', 'size-asc');
    await page.waitForTimeout(100);
    grid = await readHostGrid(page);
    checks.ok('Size-asc sort keeps folders first and orders files smallest first', JSON.stringify(grid.names) === JSON.stringify(['ZetaFolder', 'beta.js', 'alpha-report.md', 'gamma.png']), JSON.stringify(grid.names));
    await page.selectOption('#sort-select-host', 'size-desc');
    await page.waitForTimeout(100);
    grid = await readHostGrid(page);
    checks.ok('Size-desc sort keeps folders first and orders files largest first', JSON.stringify(grid.names) === JSON.stringify(['ZetaFolder', 'gamma.png', 'alpha-report.md', 'beta.js']), JSON.stringify(grid.names));

    // Sort newest/oldest, persistence, and timestamp plumbing.
    await page.selectOption('#sort-select-host', 'newest');
    await page.waitForTimeout(100);
    grid = await readHostGrid(page);
    checks.ok('Newest sort keeps folders first and orders files by createdAt desc', JSON.stringify(grid.names) === JSON.stringify(['ZetaFolder', 'gamma.png', 'alpha-report.md', 'beta.js']), JSON.stringify(grid.names));
    await page.selectOption('#sort-select-host', 'oldest');
    await page.waitForTimeout(100);
    grid = await readHostGrid(page);
    checks.ok('Oldest sort keeps folders first and orders files by createdAt asc', JSON.stringify(grid.names) === JSON.stringify(['ZetaFolder', 'beta.js', 'alpha-report.md', 'gamma.png']), JSON.stringify(grid.names));
    checks.ok('Sort preference is stored in localStorage', await page.evaluate(() => localStorage.getItem('localcast_sort_host') === 'oldest'));

    const timestampState = await page.evaluate(async () => {
        const tree = window.vfs.getTree();
        const cloneStamp = tree.children.find(c => c.id === 'file_a')?.createdAt;
        const serialized = await serializeVfsNodeForSnapshot({
            id: 'file_snap', name: 'snap.txt', type: 'file', size: 3, createdAt: 1234,
            fileObj: new File(['abc'], 'snap.txt', { type: 'text/plain' }), children: []
        });
        const restored = restoreVfsNodeFromSnapshot(serialized, null, Date.now(), false);
        const legacyRestored = restoreVfsNodeFromSnapshot(Object.assign({}, serialized, { createdAt: 0 }), null, 123450, false);
        const legacyNode = { id: 'legacy', name: 'old.txt', type: 'file', size: 1, children: [
            { id: 'legacy_child', name: 'nested.txt', type: 'file', size: 1 }
        ] };
        const backfilled = ensureMissingNodeTimestamps(legacyNode, 999);
        return {
            cloneStamp,
            serializedStamp: serialized.createdAt,
            restoredStamp: restored.createdAt,
            legacyStamp: legacyRestored.createdAt,
            backfill: backfilled && legacyNode.createdAt === 999 && legacyNode.children[0].createdAt === 999
        };
    });
    checks.ok('createdAt survives tree clone, snapshot export/import, and legacy backfill', timestampState.cloneStamp === 3000 && timestampState.serializedStamp === 1234 && timestampState.restoredStamp === 1234 && timestampState.legacyStamp === 123450 && timestampState.backfill, JSON.stringify(timestampState));

    // Navigating folders clears the folder quick filter.
    await page.fill('#host-filter', 'Zeta');
    await page.waitForTimeout(80);
    await page.dblclick('#host-file-grid .file-item[data-id="folder_a"]');
    await page.waitForTimeout(150);
    const afterNavigate = await page.evaluate(() => ({
        filterValue: document.getElementById('host-filter').value,
        names: Array.from(document.querySelectorAll('#host-file-grid .file-item .item-name')).map(el => el.textContent.trim())
    }));
    checks.ok('Folder navigation clears the quick filter and shows the new folder', afterNavigate.filterValue === '' && JSON.stringify(afterNavigate.names) === JSON.stringify(['inner.txt']), JSON.stringify(afterNavigate));
    await page.click('#host-breadcrumbs .crumb[data-id="root"]');
    await page.waitForTimeout(150);

    // Host view toggle and keyboard selection / context menu.
    await page.click('#btn-view-toggle-host');
    await page.waitForTimeout(100);
    const listViewOn = await page.evaluate(() => ({
        cls: document.getElementById('host-file-grid').classList.contains('list-view'),
        stored: localStorage.getItem('localcast_listview') === 'true',
        pressed: document.getElementById('btn-view-toggle-host').getAttribute('aria-pressed')
    }));
    checks.ok('Host view toggle switches to list view and stores the preference', listViewOn.cls && listViewOn.stored && listViewOn.pressed === 'true', JSON.stringify(listViewOn));
    await page.click('#btn-view-toggle-host');
    await page.waitForTimeout(100);
    checks.ok('Host view toggle returns to grid view', await page.evaluate(() => !document.getElementById('host-file-grid').classList.contains('list-view') && localStorage.getItem('localcast_listview') === 'false'));

    await page.locator('#host-file-grid .file-item[data-id="file_b"]').focus();
    await page.keyboard.press(' ');
    await page.waitForTimeout(120);
    const kbSelect = await page.evaluate(() => {
        const item = document.querySelector('#host-file-grid .file-item[data-id="file_b"]');
        return {
            selected: !!item && item.classList.contains('selected'),
            pressed: item ? item.getAttribute('aria-pressed') : null,
            inSet: typeof selectedNodes !== 'undefined' && selectedNodes.has('file_b')
        };
    });
    checks.ok('Space on a focused file toggles selection and aria-pressed', kbSelect.selected && kbSelect.pressed === 'true' && kbSelect.inSet, JSON.stringify(kbSelect));
    await page.keyboard.press('Shift+F10');
    await page.waitForTimeout(150);
    const ctxOpen = await page.evaluate(() => {
        const menu = document.getElementById('context-menu');
        return { open: !!menu && !menu.classList.contains('hidden'), inside: !!menu && menu.contains(document.activeElement) };
    });
    checks.ok('Shift+F10 opens the item context menu and moves focus into it', ctxOpen.open && ctxOpen.inside, JSON.stringify(ctxOpen));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
    checks.ok('Escape closes the item context menu', await page.evaluate(() => document.getElementById('context-menu').classList.contains('hidden')));
    await page.evaluate(() => { selectedNodes.delete('file_b'); renderHostExplorer(); });
    await page.waitForTimeout(100);

    // Keyboard shortcut help.
    await page.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
    await page.keyboard.press('?');
    await page.waitForTimeout(150);
    const scOpen = await page.evaluate(() => {
        const modal = document.getElementById('shortcuts-modal');
        return {
            open: !modal.classList.contains('hidden'),
            groups: modal.querySelectorAll('.shortcut-group').length,
            rows: modal.querySelectorAll('.shortcut-row').length,
            focusedInside: modal.contains(document.activeElement)
        };
    });
    checks.ok('? opens shortcut help with grouped shortcuts and moves focus inside', scOpen.open && scOpen.groups >= 5 && scOpen.rows >= 15 && scOpen.focusedInside, JSON.stringify(scOpen));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    checks.ok('Escape closes shortcut help', await page.evaluate(() => document.getElementById('shortcuts-modal').classList.contains('hidden')));

    await page.click('#btn-shortcuts');
    await page.waitForTimeout(150);
    checks.ok('Header shortcut button opens help', await page.evaluate(() => !document.getElementById('shortcuts-modal').classList.contains('hidden')));
    await page.click('#btn-close-shortcuts-footer');
    await page.waitForTimeout(100);
    checks.ok('Footer close button closes help', await page.evaluate(() => document.getElementById('shortcuts-modal').classList.contains('hidden')));

    await page.keyboard.press('/');
    await page.waitForTimeout(100);
    checks.ok('"/" focuses the host folder filter', await page.evaluate(() => document.activeElement && document.activeElement.id === 'host-filter'));
    await page.keyboard.type('?');
    await page.waitForTimeout(80);
    const typedQuestion = await page.evaluate(() => ({
        modalHidden: document.getElementById('shortcuts-modal').classList.contains('hidden'),
        value: document.getElementById('host-filter').value
    }));
    checks.ok('"?" typed inside an input does not open help', typedQuestion.modalHidden && typedQuestion.value === '?', JSON.stringify(typedQuestion));
    await page.fill('#host-filter', '');
    await page.evaluate(() => { document.activeElement.blur(); });

    const moreSources = await page.evaluate(() => getHostMoreSources().some(el => el.id === 'btn-shortcuts' && el.dataset.moreLabel === 'Keyboard shortcuts'));
    checks.ok('Header More menu source includes Keyboard shortcuts', moreSources);

    // Persisted sort after reload.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    await boot(page);
    await page.waitForSelector('#host-view:not(.hidden)', { timeout: 10000 });
    await page.waitForTimeout(500);
    checks.ok('Sort preference is restored after reload', await page.evaluate(() => document.getElementById('sort-select-host').value === 'oldest'));

    // Client explorer: rendering, filter, sort, view toggle, and keyboard selection.
    await page.evaluate(() => {
        localStorage.removeItem('localcast_sort_client');
        localStorage.setItem('localcast_listview', 'false');
        isListView = false;
        const root = { id: 'client_root', name: 'Home', type: 'folder', children: [] };
        root.children.push(
            { id: 'cfolder', name: 'SharedFolder', type: 'folder', children: [], createdAt: 500, parent: root },
            { id: 'cfile_a', name: 'guest-doc.md', type: 'file', size: 1024, mime: 'text/markdown', createdAt: 1000, parent: root },
            { id: 'cfile_b', name: 'guest-code.js', type: 'file', size: 300, mime: 'application/javascript', createdAt: 2000, parent: root }
        );
        root.children[0].children.push({ id: 'cchild', name: 'inside.txt', type: 'file', size: 5, parent: root.children[0] });
        clientVFS = root;
        clientCurrentDir = root;
        clientSelectedNodes.clear();
        clientSearchQuery = '';
        clientFilterQuery = '';
        isSelectModeClient = false;
        document.getElementById('sort-select-client').value = 'name-asc';
        document.getElementById('client-filter').value = '';
        document.getElementById('client-filter-clear').classList.add('hidden');
        document.getElementById('host-view').classList.add('hidden');
        document.getElementById('client-view').classList.remove('hidden');
        renderClientExplorer();
        syncExplorerChromeA11y();
    });
    await page.waitForTimeout(150);
    const clientInitial = await page.evaluate(() => ({
        names: Array.from(document.querySelectorAll('#client-file-grid .file-item .item-name')).map(el => el.textContent.trim()),
        count: document.getElementById('client-item-count').textContent.trim(),
        codeIcon: !!document.querySelector('#client-file-grid .file-icon.type-code'),
        docIcon: !!document.querySelector('#client-file-grid .file-icon.type-doc'),
        folderMeta: (document.querySelector('#client-file-grid .file-item[data-id="cfolder"] .item-meta') || {}).textContent || ''
    }));
    checks.ok('Client explorer renders icons, meta, and folders first', JSON.stringify(clientInitial.names) === JSON.stringify(['SharedFolder', 'guest-code.js', 'guest-doc.md']) && clientInitial.count === '3 items' && clientInitial.codeIcon && clientInitial.docIcon && clientInitial.folderMeta.trim() === '1 item', JSON.stringify(clientInitial));

    await page.fill('#client-filter', 'code');
    await page.waitForTimeout(100);
    const clientFilterState = await page.evaluate(() => ({
        names: Array.from(document.querySelectorAll('#client-file-grid .file-item .item-name')).map(el => el.textContent.trim()),
        count: document.getElementById('client-item-count').textContent.trim(),
        clearVisible: !document.getElementById('client-filter-clear').classList.contains('hidden')
    }));
    checks.ok('Client quick filter narrows the list, updates count, and shows clear', JSON.stringify(clientFilterState.names) === JSON.stringify(['guest-code.js']) && clientFilterState.count === '1 of 3 shown' && clientFilterState.clearVisible, JSON.stringify(clientFilterState));
    await page.press('#client-filter', 'Escape');
    await page.waitForTimeout(100);
    checks.ok('Escape clears the client quick filter', await page.evaluate(() => document.getElementById('client-filter').value === '' && document.querySelectorAll('#client-file-grid .file-item').length === 3));

    await page.selectOption('#sort-select-client', 'newest');
    await page.waitForTimeout(100);
    const clientSorted = await page.evaluate(() => ({
        names: Array.from(document.querySelectorAll('#client-file-grid .file-item .item-name')).map(el => el.textContent.trim()),
        stored: localStorage.getItem('localcast_sort_client')
    }));
    checks.ok('Client newest sort orders files and stores preference', JSON.stringify(clientSorted.names) === JSON.stringify(['SharedFolder', 'guest-code.js', 'guest-doc.md']) && clientSorted.stored === 'newest', JSON.stringify(clientSorted));

    await page.click('#btn-view-toggle-client');
    await page.waitForTimeout(100);
    const clientListOn = await page.evaluate(() => ({
        cls: document.getElementById('client-file-grid').classList.contains('list-view'),
        stored: localStorage.getItem('localcast_listview') === 'true',
        pressed: document.getElementById('btn-view-toggle-client').getAttribute('aria-pressed')
    }));
    checks.ok('Client view toggle switches to list view and stores preference', clientListOn.cls && clientListOn.stored && clientListOn.pressed === 'true', JSON.stringify(clientListOn));
    await page.click('#btn-view-toggle-client');
    await page.waitForTimeout(100);

    await page.locator('#client-file-grid .file-item[data-id="cfile_b"]').focus();
    await page.keyboard.press(' ');
    await page.waitForTimeout(120);
    const clientKbSelect = await page.evaluate(() => {
        const item = document.querySelector('#client-file-grid .file-item[data-id="cfile_b"]');
        return {
            selected: !!item && item.classList.contains('selected'),
            pressed: item ? item.getAttribute('aria-pressed') : null,
            inSet: typeof clientSelectedNodes !== 'undefined' && clientSelectedNodes.has('cfile_b')
        };
    });
    checks.ok('Space toggles client selection and aria-pressed', clientKbSelect.selected && clientKbSelect.pressed === 'true' && clientKbSelect.inSet, JSON.stringify(clientKbSelect));

    const fallbackZip = await page.evaluate(async () => {
        const savedZip = window.JSZip;
        const savedLoad = window.LocalCastLazyLoader.load;
        try {
            window.JSZip = undefined;
            window.LocalCastLazyLoader.load = async () => { throw new Error('offline'); };
            const zip = await createLocalCastArchive();
            zip.folder('docs').file('hello.txt', new Blob(['offline hello']));
            zip.file('root.txt', new Blob(['root data']));
            const blob = await zip.generateAsync({ type: 'blob' });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = '';
            for (const byte of bytes) binary += String.fromCharCode(byte);
            return { b64: btoa(binary), size: blob.size, signature: String.fromCharCode(bytes[0], bytes[1]) };
        } finally {
            window.JSZip = savedZip;
            window.LocalCastLazyLoader.load = savedLoad;
        }
    });
    const fallbackZipPath = downloadPath('offline-fallback.zip');
    fs.writeFileSync(fallbackZipPath, Buffer.from(fallbackZip.b64, 'base64'));
    const fallbackEntries = zipEntries(fallbackZipPath);
    const fallbackRaw = fs.readFileSync(fallbackZipPath).toString('latin1');
    checks.ok('Offline ZIP fallback creates a readable archive without JSZip', fallbackZip.signature === 'PK' && fallbackZip.size > 50 && fallbackEntries.includes('docs/hello.txt') && fallbackEntries.includes('root.txt') && fallbackRaw.includes('offline hello') && fallbackRaw.includes('root data'), JSON.stringify({ size: fallbackZip.size, entries: fallbackEntries }));

    checks.ok('No desktop page errors', realPageErrors(errors).length === 0, JSON.stringify(realPageErrors(errors).slice(0, 3)));
    await context.close();
}

async function runMobileChecks(browser, checks) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.addInitScript(() => {
        localStorage.setItem('localcast_alias', 'Mobile Tester');
        localStorage.setItem('localcast_boot_skip', 'true');
    });
    await page.goto(appUrl('explorer-shortcuts-mobile'), { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    await boot(page);
    await page.waitForSelector('#host-view:not(.hidden)', { timeout: 10000 });
    await page.waitForTimeout(500);
    await page.evaluate(() => {
        const root = window.vfs.root;
        root.children.length = 0;
        root.children.push({ id: 'f1', name: 'photo.png', type: 'file', size: 2048, mime: 'image/png', createdAt: Date.now(), parent: root });
        window.vfs.currentDir = root;
        renderHostExplorer();
    });
    await page.waitForTimeout(150);

    const mobileState = await page.evaluate(() => {
        const box = document.querySelector('#host-file-grid .item-select-checkbox');
        const style = box ? getComputedStyle(box) : null;
        return {
            checkboxOpacity: style ? style.opacity : '',
            checkboxWidth: style ? style.width : '',
            overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth
        };
    });
    checks.ok('Touch screens show larger always-visible selection checkboxes', mobileState.checkboxOpacity === '1' && mobileState.checkboxWidth === '28px', JSON.stringify(mobileState));
    checks.ok('Mobile explorer has no horizontal overflow', mobileState.overflowX === false, JSON.stringify(mobileState));

    await page.click('#btn-host-more');
    await page.waitForTimeout(150);
    const moreItem = page.locator('#host-more-menu .host-more-item', { hasText: 'Keyboard shortcuts' });
    const moreHasShortcuts = await moreItem.count() > 0;
    checks.ok('Mobile More menu lists Keyboard shortcuts', moreHasShortcuts);
    if (moreHasShortcuts) {
        await moreItem.first().click();
        await page.waitForTimeout(200);
    }
    const mobileModal = await page.evaluate(() => {
        const modal = document.getElementById('shortcuts-modal');
        const content = modal.querySelector('.shortcuts-modal-content');
        const rect = content ? content.getBoundingClientRect() : null;
        return {
            open: !modal.classList.contains('hidden'),
            overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            contentLeft: rect ? Math.round(rect.left) : -1,
            contentRight: rect ? Math.round(rect.right) : -1,
            viewport: window.innerWidth
        };
    });
    checks.ok('Shortcut modal opens from mobile More menu and fits 390px', mobileModal.open && mobileModal.overflowX === false && mobileModal.contentLeft >= 0 && mobileModal.contentRight <= mobileModal.viewport, JSON.stringify(mobileModal));
    await page.click('#btn-close-shortcuts');
    await page.waitForTimeout(120);
    checks.ok('Shortcut modal closes on mobile', await page.evaluate(() => document.getElementById('shortcuts-modal').classList.contains('hidden')));

    checks.ok('No page errors on mobile', realPageErrors(errors).length === 0, JSON.stringify(realPageErrors(errors).slice(0, 3)));
    await context.close();
}

(async () => {
    const checks = createChecks();
    const browser = await launchBrowser();
    let closeOutcome = 'closed';
    try {
        await runDesktopChecks(browser, checks);
        await runMobileChecks(browser, checks);
    } finally {
        closeOutcome = await closeBrowser(browser);
    }
    finishAndExit(checks, closeOutcome);
})().catch((error) => {
    console.error('FATAL', error);
    process.exit(1);
});
