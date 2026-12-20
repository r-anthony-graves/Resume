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
