import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const home = () => readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');

// The fixture resume.json holds made-up data: "Test Person", "Tester".
const navLinks = (html) => {
  const nav = html.match(/<nav class="site-nav" aria-label="Main">([\s\S]*?)<\/nav>/);
  assert.ok(nav, 'main nav is present');
  return [...nav[1].matchAll(/<a href="([^"]+)"([^>]*)>\s*([^<]+?)\s*<\/a>/g)].map((m) => ({
    href: m[1],
    current: /aria-current="page"/.test(m[2]),
    label: m[3],
  }));
};

test('home page has the five nav links in order', () => {
  const links = navLinks(home()).map((l) => [l.href, l.label]);
  assert.deepEqual(links, [
    ['/', 'Welcome'],
    ['/resume/', 'Résumé'],
    ['/resume/achievements/', 'Achievements'],
    ['/resume/projects/', 'Projects'],
    ['/resume/contact/', 'Contact'],
  ]);
});

test('only the Welcome link is marked current on the home page', () => {
  const current = navLinks(home()).filter((l) => l.current).map((l) => l.href);
  assert.deepEqual(current, ['/']);
});

test('header shows the name and headline from resume.json', () => {
  const html = home();
  assert.match(html, /<span class="brand-name">Test Person<\/span>/);
  assert.match(html, /<span class="brand-role">Tester<\/span>/);
  assert.match(html, /src="\/images\/BlackTurtleNeck\.jpeg"/);
});

test('page uses site.css and no outside script', () => {
  const html = home();
  assert.match(html, /<link rel="stylesheet" href="\/_astro\/[^"]*\.css"/);
  assert.doesNotMatch(html, /cdn\.tailwindcss\.com/);
  assert.match(html, /<a class="skip-link" href="#main">/);
  assert.match(html, /<main id="main">/);
});

test('footer shows the current year', () => {
  assert.match(home(), new RegExp(`© ${new Date().getFullYear()} Test Person`));
});
