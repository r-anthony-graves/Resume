import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildStatic, withEndpoint } from '../build-static.mjs';

function fakeSite() {
  const site = mkdtempSync(join(tmpdir(), 'static-site-'));
  const put = (rel, text) => { mkdirSync(join(site, rel, '..'), { recursive: true }); writeFileSync(join(site, rel), text); };
  put('index.html', '<p>home</p>');
  put('resume/contact/index.html', '<form action="/api/contact"></form>');
  put('css/site.css', 'body{}');
  put('package.json', '{}');
  put('tests/site.test.mjs', '');
  put('node_modules/x/index.js', '');
  put('dist/old.html', 'stale');
  put('.hidden', '');
  return site;
}

test('the copy holds the pages and leaves out everything that is not the site', async () => {
  const site = fakeSite();
  try {
    const out = await buildStatic({ site, env: {}, log: () => {} });
    assert.equal(readFileSync(join(out, 'index.html'), 'utf8'), '<p>home</p>');
    assert.ok(existsSync(join(out, 'css', 'site.css')));
    for (const gone of ['package.json', 'tests', 'node_modules', 'dist', 'old.html', '.hidden']) assert.ok(!existsSync(join(out, gone)), gone);
    assert.match(readFileSync(join(out, 'resume/contact/index.html'), 'utf8'), /action="\/api\/contact"/);
  } finally { rmSync(site, { recursive: true, force: true }); }
});

test('PUBLIC_CONTACT_ENDPOINT changes the form in the copy only', async () => {
  const site = fakeSite();
  try {
    const out = await buildStatic({ site, env: { PUBLIC_CONTACT_ENDPOINT: 'https://example.test/api/contact' }, log: () => {} });
    assert.match(readFileSync(join(out, 'resume/contact/index.html'), 'utf8'), /action="https:\/\/example\.test\/api\/contact"/);
    assert.match(readFileSync(join(site, 'resume/contact/index.html'), 'utf8'), /action="\/api\/contact"/);
  } finally { rmSync(site, { recursive: true, force: true }); }
});

test('an endpoint that is not a plain https address is refused', () => {
  assert.throws(() => withEndpoint('<form action="/api/contact">', 'http://example.test/x'), /https/);
  assert.throws(() => withEndpoint('<form action="/api/contact">', 'https://x.test/"><script>'), /https/);
  assert.throws(() => withEndpoint('<form>', 'https://example.test/api'), /no action/);
  assert.equal(withEndpoint('<form action="/api/contact">', ''), '<form action="/api/contact">');
});

test('a folder without index.html is not a site', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'static-empty-'));
  try { await assert.rejects(buildStatic({ site: dir, env: {}, log: () => {} }), /no index\.html/); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});
