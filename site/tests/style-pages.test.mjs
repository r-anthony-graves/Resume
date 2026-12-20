import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { STYLES, STYLE_INFO } from '../src/lib/settings.mjs';
import { buildWithSettings, makePublicDir, allPages, readPage, TINY_PDF } from './helpers.mjs';

const count = (html, re) => (html.match(re) || []).length;
const pub = () => makePublicDir({ 'certifications/fixture-cert.pdf': TINY_PDF });
const CLASS = { classic: /<div class="resume-layout">/ };
const signature = (key) => CLASS[key] || new RegExp(`class="resume-style rs-${key}"`);

let full, empty;
before(() => {
  full = buildWithSettings('tests/fixtures/full.fixture.json', { resume_style: 'profile' }, pub());
  empty = buildWithSettings('tests/fixtures/empty.fixture.json', undefined, pub());
});

test('every style has a name, a description and a preview image', () => {
  for (const key of STYLES) {
    assert.ok(STYLE_INFO[key]?.label && STYLE_INFO[key]?.summary, key);
    assert.ok(existsSync(new URL(`../public/images/styles/${key}.jpg`, import.meta.url)), `${key}.jpg`);
  }
});

test('each style has an owner preview page that search engines skip', () => {
  const pages = allPages(full);
  for (const key of STYLES) {
    assert.ok(pages.includes(`resume/styles/${key}/`), key);
    const html = readPage(full, `resume/styles/${key}/`);
    assert.match(html, signature(key), key);
    for (const other of STYLES) if (other !== key) assert.doesNotMatch(html, signature(other), `${key} shows ${other}`);
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/, key);
    assert.match(html, new RegExp(`Owner preview of the <strong[^>]*>${STYLE_INFO[key].label}</strong> style`), key);
  }
});

test('the settings page lists every style and only offers to change it through GitHub', () => {
  const html = readPage(full, 'resume/settings/');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.equal(count(html, /<li class="style-card"/g), STYLES.length);
  for (const key of STYLES) {
    assert.ok(html.includes(`href="/resume/styles/${key}/"`), key);
    assert.ok(html.includes(`src="/images/styles/${key}.jpg"`), key);
  }
  assert.equal(count(html, /Site style<\/span>/g), 1);
  assert.match(html, /data-style="profile"[^>]*>(?:(?!<\/li>)[\s\S])*Site style/);
  // Every style but the live one has a "Set as site style" link, and it goes to the owner's GitHub editor.
  assert.equal(count(html, /class="use"/g), STYLES.length - 1);
  for (const m of html.matchAll(/<a class="use"[^>]*href="([^"]+)"/g)) assert.equal(m[1], 'https://github.com/r-anthony-graves/Resume/edit/master/site/src/content/resume.json');
  assert.doesNotMatch(html, /localStorage/);
});

test('every page links to Settings, but visitors cannot switch the style from the browser', () => {
  for (const p of allPages(full)) {
    if (p === 'resume-print/') continue;   // the PDF source page has no site layout
    assert.match(readPage(full, p || '/'), /<nav class="site-nav"(?:(?!<\/nav>)[\s\S])*<a href="\/resume\/settings\/"[^>]*>Settings<\/a>/, p || '/');
  }
  const html = readPage(full, 'resume/');
  assert.doesNotMatch(html, /localStorage|location\.replace/);
  assert.match(html, /class="resume-style rs-profile"/);
  assert.doesNotMatch(html, /name="robots"/);
});

test('the new styles render with empty content and hide their empty blocks', () => {
  for (const key of ['bento', 'bento-dark', 'print', 'redline']) {
    const html = readPage(empty, `resume/styles/${key}/`);
    assert.match(html, signature(key), key);
    assert.doesNotMatch(html, /class="t run"|class="t exp"|class="c log"|class="c certs"|<h2>Experience<\/h2>|<h2>Certifications<\/h2>/, key);
  }
});
