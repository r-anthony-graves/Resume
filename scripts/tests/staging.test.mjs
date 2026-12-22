import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { findBrowser, parseArgs } from '../staging.mjs';

test('defaults build origin/master on port 4400, this PC only', () => {
  assert.deepEqual(parseArgs([]), { ref: 'origin/master', here: false, serveOnly: false, port: 4400, lan: false });
});

test('options are read', () => {
  const o = parseArgs(['--ref', 'feature', '--port', '5000', '--lan']);
  assert.equal(o.ref, 'feature');
  assert.equal(o.port, 5000);
  assert.equal(o.lan, true);
  assert.equal(parseArgs(['--here']).here, true);
  assert.equal(parseArgs(['--serve-only']).serveOnly, true);
});

test('bad options are refused', () => {
  assert.throws(() => parseArgs(['--port', 'abc']), /--port/);
  assert.throws(() => parseArgs(['--port', '70000']), /--port/);
  assert.throws(() => parseArgs(['--ref']), /needs a value/);
  assert.throws(() => parseArgs(['--ref', '--lan']), /needs a value/);
  assert.throws(() => parseArgs(['--here', '--serve-only']), /cannot be used together/);
  assert.throws(() => parseArgs(['--nope']), /unknown option/);
});

test('PUPPETEER_EXECUTABLE_PATH wins', () => {
  assert.equal(findBrowser({ PUPPETEER_EXECUTABLE_PATH: '/x/chrome' }, () => false, 'linux'), '/x/chrome');
});

test('finds Edge on Windows', () => {
  const edge = join('C:\\PF86', 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  assert.equal(findBrowser({ 'ProgramFiles(x86)': 'C:\\PF86' }, (p) => p === edge, 'win32'), edge);
});

test('empty when no browser is installed', () => {
  assert.equal(findBrowser({}, () => false, 'linux'), '');
});

test('URL paths map to files in the build, folders to index.html', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { resolveRequest } = await import('../staging.mjs');
  const root = mkdtempSync(join(tmpdir(), 'staging-'));
  mkdirSync(join(root, 'resume'));
  writeFileSync(join(root, 'index.html'), 'home');
  writeFileSync(join(root, 'resume', 'index.html'), 'resume');
  writeFileSync(join(root, 'resume.pdf'), 'pdf');
  assert.equal(resolveRequest(root, '/').file, join(root, 'index.html'));
  assert.equal(resolveRequest(root, '/resume/?x=1').file, join(root, 'resume', 'index.html'));
  assert.deepEqual(resolveRequest(root, '/resume'), { redirect: '/resume/' });
  assert.equal(resolveRequest(root, '/resume.pdf').file, join(root, 'resume.pdf'));
  assert.deepEqual(resolveRequest(root, '/missing/'), {});
  assert.deepEqual(resolveRequest(root, '/../../etc/passwd'), {});
  assert.deepEqual(resolveRequest(root, '/%2e%2e/%2e%2e/etc/passwd'), {});
  assert.deepEqual(resolveRequest(root, '/%E0%A4%A'), {});
});
