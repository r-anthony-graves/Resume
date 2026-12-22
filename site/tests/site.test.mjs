// Checks the hand-written pages: every link and file reference resolves, every path is relative
// (so the pages open from any folder, including an editor's preview), and each page has its basics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['dist', 'node_modules', 'tests']);
const STYLES = ['classic', 'board', 'workspace', 'profile', 'bento', 'bento-dark', 'print', 'redline'];

function htmlFiles(dir = SITE) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (dir === SITE && SKIP.has(name)) return [];
    if (statSync(full).isDirectory()) return htmlFiles(full);
    return name.endsWith('.html') ? [full] : [];
  });
}
const pages = htmlFiles();
const rel = (file) => relative(SITE, file).split(sep).join('/');
const refs = (html) => [...html.matchAll(/\b(href|src|data-file|action)="([^"]*)"/g)].map((m) => ({ attr: m[1], url: m[2] }));
const external = (url) => /^(https?:|mailto:|tel:|data:)/.test(url);

test('the expected pages exist', () => {
  const have = pages.map(rel).sort();
  const want = ['index.html', 'resume-print/index.html', 'resume/index.html', 'styles/index.html',
    ...['achievements', 'contact', 'education', 'experience', 'projects', 'showcase', 'skills'].map((p) => `resume/${p}/index.html`),
    ...STYLES.map((s) => `styles/${s}/index.html`)].sort();
  assert.deepEqual(have, want);
});

for (const file of pages) {
  const name = rel(file);
  const html = readFileSync(file, 'utf8');

  test(`${name}: every link and file it points to exists`, () => {
    for (const { attr, url } of refs(html)) {
      if (external(url) || url.startsWith('#')) continue;
      if (attr === 'action') { assert.equal(url, '/api/contact', 'the form posts to the contact service'); continue; }
      assert.ok(!url.startsWith('/'), `${attr}="${url}" must be relative, or the page breaks outside the web root`);
      const [path, anchor] = url.split('#');
      const target = resolve(dirname(file), decodeURIComponent(path));
      assert.ok(existsSync(target) && statSync(target).isFile(), `${attr}="${url}" points to a missing file`);
      if (anchor && target.endsWith('.html')) {
        assert.ok(readFileSync(target, 'utf8').includes(`id="${anchor}"`), `${url}: no element with id="${anchor}"`);
      }
    }
  });

  test(`${name}: links inside the page go to ids that exist`, () => {
    for (const { url } of refs(html)) {
      if (url.startsWith('#') && url.length > 1) assert.ok(html.includes(`id="${url.slice(1)}"`), `no element with id="${url.slice(1)}"`);
    }
  });

  test(`${name}: has a title, a language and no leftovers from the old generator`, () => {
    assert.match(html, /^<!doctype html>/i);
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<title>[^<]+<\/title>/);
    assert.ok(!/_astro|data-astro|astro-/.test(html), 'generator leftovers');
  });
}

test('pages under styles/ stay out of search engines; the public pages stay in', () => {
  for (const file of pages) {
    const noindex = readFileSync(file, 'utf8').includes('name="robots" content="noindex');
    const name = rel(file);
    const hidden = name.startsWith('styles/') || name.startsWith('resume-print/');
    if (name.startsWith('styles/')) assert.ok(noindex, `${name} should be noindex`);
    if (!hidden) assert.ok(!noindex, `${name} must stay indexable`);
  }
});

test('each style page loads its own stylesheet, and the Résumé page uses the Profile style', () => {
  for (const s of STYLES) {
    const html = readFileSync(join(SITE, 'styles', s, 'index.html'), 'utf8');
    if (s !== 'classic') assert.ok(html.includes(`css/resume-styles/${s}.css`), `${s} stylesheet`);
  }
  assert.ok(readFileSync(join(SITE, 'resume', 'index.html'), 'utf8').includes('css/resume-styles/profile.css'));
});

test('every stylesheet has balanced braces', () => {
  const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
  for (const file of walk(join(SITE, 'css'))) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal((css.match(/{/g) || []).length, (css.match(/}/g) || []).length, rel(file));
  }
});

test('the headline is the same on every page that shows it', () => {
  for (const file of pages) {
    const html = readFileSync(file, 'utf8');
    assert.ok(!/Business Analyst \| Application Developer/.test(html), `${rel(file)} still has the old headline`);
  }
});

test('the PDF résumé is present', () => {
  assert.equal(readFileSync(join(SITE, 'resume.pdf')).subarray(0, 5).toString(), '%PDF-');
});
