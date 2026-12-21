import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, browserCandidates, findBrowser, needsInstall, updateBlocker } from '../deploy.mjs';

test('options: dry run and no-pull are read; anything else is reported', () => {
  assert.deepEqual(parseArgs([]), { dryRun: false, pull: true, unknown: [] });
  assert.deepEqual(parseArgs(['--dry-run', '--no-pull']), { dryRun: true, pull: false, unknown: [] });
  assert.deepEqual(parseArgs(['--force']).unknown, ['--force']);
});

test('browser: a set PUPPETEER_EXECUTABLE_PATH wins, and a wrong one is not silently replaced', () => {
  const all = () => true;
  assert.equal(findBrowser('win32', { PUPPETEER_EXECUTABLE_PATH: 'X:\\b.exe', PROGRAMFILES: 'C:\\PF' }, all), 'X:\\b.exe');
  assert.equal(findBrowser('win32', { PUPPETEER_EXECUTABLE_PATH: 'X:\\gone.exe', PROGRAMFILES: 'C:\\PF' }, () => false), null);
});

test('browser: found in the usual place on each system, Chrome before Edge', () => {
  const win = { PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)' };
  const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  assert.equal(findBrowser('win32', win, (p) => p === edge), edge);
  assert.equal(findBrowser('win32', win, () => true), 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  assert.equal(findBrowser('linux', {}, (p) => p === '/usr/bin/chromium'), '/usr/bin/chromium');
  assert.ok(browserCandidates('darwin', {})[0].includes('Google Chrome.app'));
  assert.equal(findBrowser('linux', {}, () => false), null);
});

test('packages: installed when node_modules is missing or older than the lock file', () => {
  const marker = join('d', 'node_modules', '.package-lock.json');
  const lock = join('d', 'package-lock.json');
  const times = (lockTime, markerTime) => ({ exists: () => true, mtime: (p) => (p === lock ? lockTime : p === marker ? markerTime : 0) });
  assert.equal(needsInstall('d', { exists: () => false }), true);
  assert.equal(needsInstall('d', times(200, 100)), true);
  assert.equal(needsInstall('d', times(100, 200)), false);
});

test('update: refused off master or with changed tracked files; untracked files do not matter', () => {
  assert.equal(updateBlocker('master', ''), '');
  assert.equal(updateBlocker('master', '?? ionos/.env.backup\n?? notes.txt\n'), '');
  assert.match(updateBlocker('feature', ''), /branch "feature"/);
  assert.match(updateBlocker('master', ' M site/src/content/resume.json\n?? x\n'), /^1 changed file here/);
});

test('an unknown option stops before anything runs, with the fixed last line and exit code 1', () => {
  const script = fileURLToPath(new URL('../deploy.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [script, '--bogus'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(r.stdout.trim(), 'DEPLOY FAILED: unknown option --bogus');
});
