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

test('skips PDF rebuild when resume.pdf is up to date', async () => {
  const { needsPdfRebuild } = await import('../staging.mjs');
  const fakeStat = (mtimes) => (p) => (p in mtimes ? { mtimeMs: mtimes[p] } : null);
  assert.equal(needsPdfRebuild('/s', fakeStat({})), true, 'missing resume.pdf rebuilds');
  assert.equal(needsPdfRebuild('/s', fakeStat({
    [join('/s', 'resume.pdf')]: 200,
    [join('/s', 'resume-print', 'index.html')]: 100,
  })), false, 'up-to-date resume.pdf skips rebuild');
  assert.equal(needsPdfRebuild('/s', fakeStat({
    [join('/s', 'resume.pdf')]: 100,
    [join('/s', 'resume-print', 'index.html')]: 200,
  })), true, 'newer print page rebuilds');
  assert.equal(parseArgs(['--pdf']).pdf, true);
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

test('local preview /styles/ injects Apply theme script, updates site and dist, and refreshes', async () => {
  const { cpSync, mkdtempSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { dirname, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { currentStyle } = await import('../apply-style.mjs');
  const { serve } = await import('../staging.mjs');
  const real = resolve(dirname(fileURLToPath(import.meta.url)), '../../site');
  const tmp = mkdtempSync(join(tmpdir(), 'staging-style-'));
  const site = join(tmp, 'site');
  const dist = join(tmp, 'dist');
  for (const dir of [site, dist]) {
    for (const name of ['css', 'resume', 'styles', 'index.html']) cpSync(join(real, name), join(dir, name), { recursive: true });
  }
  const server = serve(dist, 0, '127.0.0.1', () => {}, { styleSite: site });
  try {
    await new Promise((done) => server.once('listening', done));
    const base = `http://127.0.0.1:${server.address().port}`;
    const html = await (await fetch(`${base}/styles/`)).text();
    assert.ok(html.includes('/api/style'), 'injected script calls /api/style');
    assert.ok(html.includes('Apply theme'), 'injected script adds Apply theme button');
    assert.ok(html.includes('window.location.reload()'), 'injected script refreshes after applying');
    assert.ok(html.includes('notifyAndReload()'), 'injected script notifies other tabs and reloads');
    const homeHtml = await (await fetch(`${base}/`)).text();
    assert.ok(homeHtml.includes("BroadcastChannel('resume-preview')"), 'home page auto-refreshes on style/photo change');
    assert.ok(!readFileSync(join(site, 'index.html'), 'utf8').includes('resume-preview'), 'site/index.html stays clean');

    const start = currentStyle(site);
    const next = start === 'bento' ? 'profile' : 'bento';
    assert.equal((await (await fetch(`${base}/api/style`)).json()).style, start);
    assert.equal((await fetch(`${base}/api/style`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ style: next }) })).status, 403);
    const res = await fetch(`${base}/api/style`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin': '1' },
      body: JSON.stringify({ style: next }),
    });
    assert.equal(res.status, 200);
    assert.equal(currentStyle(site), next);
    assert.equal(currentStyle(dist), next);
    assert.ok(readFileSync(join(site, 'css', 'theme.css'), 'utf8').includes(`Active site theme: ${next}`), 'site/css/theme.css updated');
    assert.equal(readFileSync(join(dist, 'css', 'theme.css'), 'utf8'), readFileSync(join(site, 'css', 'theme.css'), 'utf8'), 'dist/css/theme.css synced');
    assert.equal(readFileSync(join(dist, 'styles', 'index.html'), 'utf8'), readFileSync(join(site, 'styles', 'index.html'), 'utf8'));
    assert.ok(!readFileSync(join(site, 'styles', 'index.html'), 'utf8').includes('window.location.reload()'), 'disk file stays clean');
    // A browser that kept theme.css would go on showing the old theme on every page.
    assert.equal((await fetch(`${base}/css/theme.css`)).headers.get('cache-control'), 'no-store', 'theme.css is never cached');
  } finally {
    server.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('local preview /styles/ supports profile photo upload, validation, dist sync, and reset', async () => {
  const { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { dirname, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { serve } = await import('../staging.mjs');
  const real = resolve(dirname(fileURLToPath(import.meta.url)), '../../site');
  const tmp = mkdtempSync(join(tmpdir(), 'staging-photo-'));
  const site = join(tmp, 'site');
  const dist = join(tmp, 'dist');
  for (const dir of [site, dist]) {
    for (const name of ['css', 'images', 'resume', 'styles', 'index.html']) cpSync(join(real, name), join(dir, name), { recursive: true });
  }
  const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const fakePng = 'data:image/png;base64,bm90LWEtcG5n';
  const server = serve(dist, 0, '127.0.0.1', () => {}, { styleSite: site });
  try {
    await new Promise((done) => server.once('listening', done));
    const base = `http://127.0.0.1:${server.address().port}`;
    const html = await (await fetch(`${base}/styles/`)).text();
    assert.ok(html.includes('/api/photo'), 'injected script calls /api/photo');

    // Refused without x-admin header
    assert.equal((await fetch(`${base}/api/photo`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dataUrl: png1x1 }),
    })).status, 403);
    // Refused when bytes don't match PNG signature
    assert.equal((await fetch(`${base}/api/photo`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-admin': '1' }, body: JSON.stringify({ dataUrl: fakePng }),
    })).status, 400);
    // Valid upload updates index, resume, headers, and all themes in both site/ and dist/
    const up = await fetch(`${base}/api/photo`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-admin': '1' }, body: JSON.stringify({ dataUrl: png1x1 }),
    });
    assert.equal(up.status, 200);
    assert.equal((await up.json()).src, 'images/profile-photo.png');
    assert.ok(existsSync(join(site, 'images', 'profile-photo.png')));
    assert.ok(existsSync(join(dist, 'images', 'profile-photo.png')));
    for (const rel of ['index.html', 'resume/index.html', 'styles/index.html', 'styles/bento/index.html', 'styles/board/index.html', 'styles/profile/index.html', 'styles/redline/index.html', 'styles/workspace/index.html']) {
      assert.ok(readFileSync(join(site, rel), 'utf8').includes('images/profile-photo.png'), `site/${rel} updated`);
      assert.ok(readFileSync(join(dist, rel), 'utf8').includes('images/profile-photo.png'), `dist/${rel} updated`);
      assert.ok(!readFileSync(join(site, rel), 'utf8').includes('BlackTurtleNeck.jpeg'), `site/${rel} has no stale ref`);
    }
    // Original BlackTurtleNeck.jpeg is untouched
    assert.ok(existsSync(join(site, 'images', 'BlackTurtleNeck.jpeg')));
    // Reset restores default across all pages and deletes custom file from site and dist
    const del = await fetch(`${base}/api/photo`, { method: 'DELETE', headers: { 'x-admin': '1' } });
    assert.equal(del.status, 200);
    assert.equal(existsSync(join(site, 'images', 'profile-photo.png')), false);
    assert.equal(existsSync(join(dist, 'images', 'profile-photo.png')), false);
    for (const rel of ['index.html', 'resume/index.html', 'styles/bento/index.html', 'styles/board/index.html']) {
      assert.ok(readFileSync(join(site, rel), 'utf8').includes('BlackTurtleNeck.jpeg'), `site/${rel} restored`);
      assert.ok(readFileSync(join(dist, rel), 'utf8').includes('BlackTurtleNeck.jpeg'), `dist/${rel} restored`);
    }
  } finally {
    server.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});
