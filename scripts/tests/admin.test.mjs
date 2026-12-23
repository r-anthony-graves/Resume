import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STYLES, applyStyle, currentStyle, galleryMarked, resumePageFrom, styleOf } from '../apply-style.mjs';
import { createAdmin } from '../admin.mjs';
import { buildStatic } from '../build-static.mjs';

const real = resolve(dirname(fileURLToPath(import.meta.url)), '../../site');
let site, server, base, port;
const read = (...p) => readFileSync(join(site, ...p), 'utf8');

before(async () => {
  site = mkdtempSync(join(tmpdir(), 'admin-site-'));
  for (const name of ['admin', 'css', 'js', 'resume', 'styles', 'index.html']) cpSync(join(real, name), join(site, name), { recursive: true });
  server = createAdmin({ site });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  base = `http://127.0.0.1:${port}`;
});
after(() => { server.close(); rmSync(site, { recursive: true, force: true }); });

const post = (style, headers = { 'x-admin': '1' }) =>
  fetch(`${base}/api/style`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ style }) });

test('every style can be applied: the Résumé page becomes that style, with paths one folder up', () => {
  for (const style of STYLES) {
    applyStyle(style, site);
    const page = read('resume', 'index.html');
    assert.equal(currentStyle(site), style);
    assert.ok(!page.includes('../../'), 'no path still points two folders up');
    assert.ok(!page.includes('noindex') && !page.includes('style-note') && !page.includes('style-preview.css'));
    assert.match(page, /<title>Résumé — /);
    const home = read('index.html');
    assert.equal(home.includes(`css/resume-styles/${style}.css`), style !== 'classic', 'the home page uses the style too');
    assert.ok(!home.includes('../') && !home.includes('style-note'), 'home page paths start at the site root');
    assert.ok(home.includes('<a href="index.html" aria-current="page">Welcome</a>'), 'Welcome is the current menu item');
    assert.ok(home.includes('How I work on quality'), 'the quality cards are kept');
    assert.equal([...read('styles', 'index.html').matchAll(/<span class="tag">Site style<\/span>/g)].length, 1);
  }
});

test('a page with Windows line endings gives the same Résumé page, with Windows line endings', () => {
  for (const style of STYLES) {
    const unix = read('styles', style, 'index.html').replaceAll('\r\n', '\n');
    const windows = unix.replaceAll('\n', '\r\n');
    assert.equal(resumePageFrom(windows), resumePageFrom(unix).replaceAll('\n', '\r\n'), style);
  }
});

test('applying the style already in use changes nothing', () => {
  applyStyle('redline', site);
  const before = read('resume', 'index.html');
  assert.deepEqual(applyStyle('redline', site), { style: 'redline', changed: false });
  assert.equal(read('resume', 'index.html'), before);
});

test('an unknown style, or a page that is not a preview page, is refused and nothing is written', () => {
  const before = read('resume', 'index.html');
  assert.throws(() => applyStyle('../resume', site), /unknown style/);
  assert.throws(() => resumePageFrom(before), /not a style preview page/);
  assert.throws(() => galleryMarked('<ul></ul>', 'bento'), /no card/);
  assert.equal(read('resume', 'index.html'), before);
  assert.equal(styleOf('<link href="../css/resume-styles/made-up.css">'), null);
});

test('the admin server reports the style and applies one from its own page', async () => {
  applyStyle('profile', site);
  assert.equal((await (await fetch(`${base}/api/style`)).json()).style, 'profile');
  const res = await post('bento');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { style: 'bento', changed: true });
  assert.equal(currentStyle(site), 'bento');
  assert.equal((await fetch(`${base}/admin/styles/`)).status, 200);
  assert.equal((await fetch(`${base}/admin/`, { redirect: 'manual' })).status, 302);
});

test('the admin server refuses requests that are not from its own page, and bad input', async () => {
  assert.equal((await post('print', {})).status, 403, 'no x-admin header');
  assert.equal((await post('print', { 'x-admin': '1', origin: 'https://example.com' })).status, 403, 'another website');
  assert.equal((await post('nope')).status, 400);
  assert.equal(currentStyle(site), 'bento');
  assert.equal((await fetch(`${base}/..%2f..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${base}/tests/site.test.mjs`)).status, 404);
});

test('the admin page is left out of the published copy', async () => {
  const out = mkdtempSync(join(tmpdir(), 'admin-out-'));
  try {
    await buildStatic({ site: real, out, env: {}, log: () => {} });
    assert.equal(existsSync(join(out, 'admin')), false);
    assert.equal(existsSync(join(out, 'styles', 'index.html')), true);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
