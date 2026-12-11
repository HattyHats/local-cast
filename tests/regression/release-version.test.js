'use strict';

// Release metadata must agree. This catches a stale badge, manifest, or README
// after a version bump without hardcoding the release number.

const fs = require('fs');
const path = require('path');
const { PROJECT_ROOT, createChecks } = require('./lib');

const checks = createChecks();
const html = fs.readFileSync(path.join(PROJECT_ROOT, 'index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'manifest.json'), 'utf8'));
const readme = fs.readFileSync(path.join(PROJECT_ROOT, 'README.md'), 'utf8');

function normalize(value) {
    return String(value || '').replace(/\.0$/, '');
}

const badge = html.match(/class="badge-version">P2P v([0-9]+(?:\.[0-9]+)*)</)?.[1];
const manifestVersion = normalize(manifest.version);
const title = readme.match(/^# .*LOCAL-CAST v([0-9]+(?:\.[0-9]+)*)/m)?.[1];
const readmeBadge = readme.match(/Version-v([0-9]+(?:\.[0-9]+)*)-/)?.[1];
const releaseRow = readme.match(/\| \*\*Release Version\*\* \| v([0-9]+(?:\.[0-9]+)*)/)?.[1];

checks.ok('Header badge has a release version', !!badge, String(badge));
checks.ok('Manifest has a release version', !!manifest.version, String(manifest.version));
checks.ok('README title has a release version', !!title, String(title));
checks.ok('README version badge has a release version', !!readmeBadge, String(readmeBadge));
checks.ok('README release row has a release version', !!releaseRow, String(releaseRow));

const values = { badge, manifest: manifestVersion, title, readmeBadge, releaseRow };
checks.ok(
    'All release versions agree',
    !!badge && [manifestVersion, title, readmeBadge, releaseRow].every((value) => value === badge),
    JSON.stringify(values)
);

checks.finish();
