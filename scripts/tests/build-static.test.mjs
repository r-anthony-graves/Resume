import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildStatic, contactConfig } from '../build-static.mjs';

function fakeSite() {
  const site = mkdtempSync(join(tmpdir(), 'static-site-'));
  const put = (rel, text) => { mkdirSync(join(site, rel, '..'), { recursive: true }); writeFileSync(join(site, rel), text); };
  put('index.html', '<p>home</p>');
  put('resume/contact/index.html', '<form action="../../api/contact.php"></form>');
  put('api/contact.php', '<?php // handler');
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
    assert.equal(readFileSync(join(out, 'resume/contact/index.html'), 'utf8'), '<form action="../../api/contact.php"></form>');
    assert.equal(readFileSync(join(out, 'api/contact.php'), 'utf8'), '<?php // handler', 'the form handler is published with the pages');
    assert.ok(!existsSync(join(out, 'api/contact-config.php')), 'no settings file unless a setting is given');
  } finally { rmSync(site, { recursive: true, force: true }); }
});

test('CONTACT_MAIL_TO and CONTACT_MAIL_FROM become contact-config.php, in the copy only', async () => {
  const site = fakeSite();
  try {
    const env = { CONTACT_MAIL_TO: ' owner@example.test ', CONTACT_MAIL_FROM: 'form@example.test' };
    const out = await buildStatic({ site, env, log: () => {} });
    const config = readFileSync(join(out, 'api/contact-config.php'), 'utf8');
    assert.match(config, /^<\?php\n/);
    assert.match(config, /'mail_to' => 'owner@example\.test',/);
    assert.match(config, /'mail_from' => 'form@example\.test',/);
    assert.ok(!existsSync(join(site, 'api/contact-config.php')), 'never written into site/ itself');
  } finally { rmSync(site, { recursive: true, force: true }); }
});

test('one setting alone is enough; the other keeps its default in contact.php', () => {
  const config = contactConfig({ CONTACT_MAIL_TO: 'owner@example.test' });
  assert.match(config, /'mail_to' => 'owner@example\.test',/);
  assert.ok(!config.includes('mail_from'));
  assert.equal(contactConfig({}), '');
  assert.equal(contactConfig({ CONTACT_MAIL_TO: '   ' }), '');
});

test('a setting that is not one plain address stops the build, without echoing it', () => {
  for (const bad of ["a@example.test'; system('id'); //", 'a@example.test, b@example.test', 'Owner <a@example.test>',
    'a@example.test\nBcc: b@example.test', 'not-an-address', 'a b@example.test', 'a@example']) {
    assert.throws(() => contactConfig({ CONTACT_MAIL_TO: bad }), (e) => /CONTACT_MAIL_TO must be one plain email address/.test(e.message) && !e.message.includes(bad), bad);
  }
  assert.throws(() => contactConfig({ CONTACT_MAIL_FROM: 'x y' }), /CONTACT_MAIL_FROM/);
});

test('without a form handler in the site there is nothing to configure', async () => {
  const site = fakeSite();
  try {
    rmSync(join(site, 'api'), { recursive: true });
    const out = await buildStatic({ site, env: { CONTACT_MAIL_TO: 'owner@example.test' }, log: () => {} });
    assert.ok(!existsSync(join(out, 'api')));
  } finally { rmSync(site, { recursive: true, force: true }); }
});

test('a folder without index.html is not a site', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'static-empty-'));
  try { await assert.rejects(buildStatic({ site: dir, env: {}, log: () => {} }), /no index\.html/); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});
