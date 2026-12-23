// Makes one of the eight résumé styles the one visitors see, by turning its page under
// site/styles/ into site/resume/index.html and into the home page, site/index.html. Used by the "Apply theme" button on the admin page
// (scripts/admin.mjs) and from the command line:
//
//   node scripts/apply-style.mjs            show the style in use
//   node scripts/apply-style.mjs bento      apply the QA bento style
//
// Only files in this folder are changed. Publish afterwards with: node scripts/deploy.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site');

export const STYLES = ['classic', 'board', 'workspace', 'profile', 'bento', 'bento-dark', 'print', 'redline'];

// Site-wide theme stylesheet written to site/css/theme.css so every page reflects the selected style.
const THEME_CSS = {
  classic: `/* Active site theme: classic (uses default variables from site.css) */\n`,
  board: `/* Active site theme: board */
:root {
  --ink: #172b4d;
  --body: #2c3e5d;
  --muted: #44546f;
  --accent: #0c66e4;
  --accent-dark: #0055cc;
  --line: #dcdfe4;
  --surface: #ffffff;
  --page: #f7f8f9;
  --tint: #e9f2ff;
  --header-bg: rgba(255, 255, 255, 0.96);
  --btn-bg: #0c66e4;
  --btn-text: #ffffff;
  --nav-active-bg: #e9f2ff;
  --nav-active-text: #0c66e4;
  --radius: 6px;
  --serif: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
.site-nav a[aria-current="page"] {
  box-shadow: inset 0 -2px 0 var(--accent);
}
`,
  workspace: `/* Active site theme: workspace */
:root {
  --ink: #212121;
  --body: #333333;
  --muted: #6b6b6b;
  --accent: #ff6c37;
  --accent-dark: #e05320;
  --line: #e6e6e6;
  --surface: #ffffff;
  --page: #f9f9f9;
  --tint: #fff1eb;
  --header-bg: rgba(255, 255, 255, 0.97);
  --btn-bg: #ff6c37;
  --btn-text: #ffffff;
  --nav-active-bg: #fff1eb;
  --nav-active-text: #c94414;
  --radius: 8px;
  --serif: ui-monospace, "Cascadia Code", "SF Mono", Consolas, Menlo, monospace;
}
`,
  profile: `/* Active site theme: profile */
:root {
  --ink: #1f2328;
  --body: #32383f;
  --muted: #59636e;
  --accent: #0969da;
  --accent-dark: #0550ae;
  --line: #d1d9e0;
  --surface: #ffffff;
  --page: #f6f8fa;
  --tint: #ddf4ff;
  --header-bg: rgba(246, 248, 250, 0.96);
  --btn-bg: #1f2328;
  --btn-text: #ffffff;
  --nav-active-bg: #e7ecf0;
  --nav-active-text: #1f2328;
  --radius: 8px;
  --serif: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
.site-nav a[aria-current="page"] {
  box-shadow: inset 0 -2px 0 #fd8c73;
}
`,
  bento: `/* Active site theme: bento */
:root {
  --ink: #0f1c2b;
  --body: #334155;
  --muted: #6b7a8c;
  --accent: #15803d;
  --accent-dark: #166534;
  --line: #e2e7ec;
  --surface: #ffffff;
  --page: #f4f6f8;
  --tint: #e8f6ee;
  --header-bg: rgba(255, 255, 255, 0.96);
  --btn-bg: #0f1c2b;
  --btn-text: #ffffff;
  --nav-active-bg: #e8f6ee;
  --nav-active-text: #15803d;
  --radius: 18px;
  --serif: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --shadow: 0 1px 2px rgba(15, 28, 43, 0.05);
}
`,
  'bento-dark': `/* Active site theme: bento-dark */
:root {
  --ink: #f1f5f9;
  --body: #d6dbe6;
  --muted: #9aa0b2;
  --accent: #7c9cff;
  --accent-dark: #5eead4;
  --line: #232735;
  --surface: #12141b;
  --page: #0a0b0f;
  --tint: #1b2133;
  --header-bg: rgba(10, 11, 15, 0.92);
  --btn-bg: #7c9cff;
  --btn-text: #0a0b0f;
  --nav-active-bg: rgba(124, 156, 255, 0.16);
  --nav-active-text: #9db5ff;
  --danger: #f87171;
  --success: #5eead4;
  --radius: 18px;
  --shadow: 0 1px 2px rgba(0, 0, 0, 0.35), 0 8px 24px rgba(0, 0, 0, 0.35);
  --shadow-lift: 0 2px 6px rgba(0, 0, 0, 0.45), 0 16px 36px rgba(0, 0, 0, 0.5);
  --serif: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
.card,
.highlights li,
.photo-panel,
.admin-status {
  background: linear-gradient(180deg, #171a23, #12141b);
}
.btn:hover {
  color: #0a0b0f;
}
.tag {
  color: #5eead4;
  background: rgba(94, 234, 212, 0.12);
  border-color: rgba(94, 234, 212, 0.35);
}
.style-card.is-picked .use:disabled {
  color: #5eead4;
  background: rgba(94, 234, 212, 0.12);
  border-color: rgba(94, 234, 212, 0.35);
}
.journey-tag {
  color: #5eead4;
  border-top-color: rgba(94, 234, 212, 0.25);
}
`,
  print: `/* Active site theme: print */
:root {
  --ink: #14181f;
  --body: #333a45;
  --muted: #6b7280;
  --accent: #1f4e79;
  --accent-dark: #16395a;
  --line: #d9dde3;
  --surface: #ffffff;
  --page: #f2f3f5;
  --tint: #e8eef4;
  --header-bg: rgba(255, 255, 255, 0.98);
  --btn-bg: #1f4e79;
  --btn-text: #ffffff;
  --nav-active-bg: #14181f;
  --nav-active-text: #ffffff;
  --radius: 4px;
  --shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
  --serif: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
}
`,
  redline: `/* Active site theme: redline */
:root {
  --ink: #161412;
  --body: #2d2924;
  --muted: #5b554c;
  --accent: #d9381e;
  --accent-dark: #b02812;
  --line: #161412;
  --surface: #fffdf8;
  --page: #f5f0e6;
  --tint: #fbe9e5;
  --header-bg: rgba(245, 240, 230, 0.96);
  --btn-bg: #d9381e;
  --btn-text: #fffdf8;
  --nav-active-bg: #161412;
  --nav-active-text: #fffdf8;
  --radius: 4px;
  --shadow: 4px 4px 0 #161412;
  --shadow-lift: 6px 6px 0 #161412;
  --serif: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
}
body {
  background-color: var(--page);
  background-image:
    linear-gradient(rgba(221, 212, 196, 0.7) 1px, transparent 1px),
    linear-gradient(90deg, rgba(221, 212, 196, 0.7) 1px, transparent 1px);
  background-size: 28px 28px;
}
.card,
.style-card,
.photo-panel,
.admin-status,
.highlights li {
  border-width: 1.5px;
  border-color: var(--ink);
}
`,
};

export function themeCssFor(style) {
  if (!STYLES.includes(style)) throw new Error(`unknown style "${style}". Choose one of: ${STYLES.join(', ')}`);
  return THEME_CSS[style];
}

// The Résumé page made from a style's preview page: one folder higher, visible to search engines,
// and without the "Preview of the ... style" line. Line endings stay as they are: Git on Windows
// checks these pages out with \r\n.
export function resumePageFrom(stylePage) {
  const note = /(?:\r?\n)?[ \t]*<p class="style-note">[\s\S]*?<\/p>/;
  if (!note.test(stylePage)) throw new Error('this is not a style preview page (no "style-note" line)');
  return stylePage
    .replace(note, '')
    .replace(/(?:\r?\n)?[ \t]*<meta name="robots"[^>]*>/, '')
    .replace(/(?:\r?\n)?[ \t]*<link rel="stylesheet" href="[^"]*style-preview\.css" \/>/, '')
    .replace(/<title>Résumé \([^)]*\)/, '<title>Résumé')
    .replace(/(<meta name="description"[^>]*>)(\r?\n)\s*\n/, '$1$2')
    .replaceAll('../../', '../');
}

// The part of the home page that is its own and is kept when a style is applied: everything between
// these two comments. Edit the text between them in site/index.html; the rest of that page is made
// again from the style page each time.
const HOME_EXTRA = /[ \t]*<!-- home-extra:start -->[\s\S]*?<!-- home-extra:end -->\r?\n?/;
export function homeExtraOf(home) {
  return home.match(HOME_EXTRA)?.[0] ?? '';
}

// The home page made from a style's preview page: the same layout at the site root, with "Welcome"
// marked in the menu. The title and the kept block come from the home page as it is now.
export function homePageFrom(stylePage, currentHome = '') {
  const title = currentHome.match(/<title>[^<]*<\/title>/)?.[0];
  let page = resumePageFrom(stylePage)
    .replaceAll('../', '')
    .replace('<a href="index.html">Welcome</a>', '<a href="index.html" aria-current="page">Welcome</a>')
    .replace('<a href="resume/index.html" aria-current="page">Résumé</a>', '<a href="resume/index.html">Résumé</a>');
  if (title) page = page.replace(/<title>[^<]*<\/title>/, () => title);
  const extra = homeExtraOf(currentHome);
  return extra ? page.replace(/[ \t]*<\/main>/, (end) => extra + end) : page;
}

// Which style a Résumé page uses, read from its stylesheet link. Classic has none of its own.
export function styleOf(resumePage) {
  const found = [...resumePage.matchAll(/css\/resume-styles\/([a-z-]+)\.css/g)].map((m) => m[1]).filter((s) => s !== 'common');
  if (found.length === 0) return 'classic';
  return STYLES.includes(found[0]) ? found[0] : null;
}

// The gallery page with the "Site style" label moved to `style` and its sentence updated.
export function galleryMarked(gallery, style) {
  const card = new RegExp(`(<li class="style-card" data-style="${style}">[\\s\\S]*?<h2>)([^<]+)(</h2>)`);
  const cleared = gallery.replace(/<span class="tag">Site style<\/span>/g, '');
  const m = cleared.match(card);
  if (!m) throw new Error(`the gallery has no card for "${style}"`);
  return cleared
    .replace(card, '$1$2<span class="tag">Site style</span>$3')
    .replace(/uses the [^.<]+ style\./, `uses the ${m[2].trim()} style.`);
}

export function currentStyle(site = SITE) {
  return styleOf(readFileSync(join(site, 'resume', 'index.html'), 'utf8'));
}

// Applies `style` in `site`. Returns { style, changed }.
export function applyStyle(style, site = SITE) {
  if (!STYLES.includes(style)) throw new Error(`unknown style "${style}". Choose one of: ${STYLES.join(', ')}`);
  const source = join(site, 'styles', style, 'index.html');
  if (!existsSync(source)) throw new Error(`missing file: styles/${style}/index.html`);
  const stylePage = readFileSync(source, 'utf8');
  const page = resumePageFrom(stylePage);
  const homePath = join(site, 'index.html');
  const oldHome = existsSync(homePath) ? readFileSync(homePath, 'utf8') : '';
  const home = homePageFrom(stylePage, oldHome);
  const gallery = galleryMarked(readFileSync(join(site, 'styles', 'index.html'), 'utf8'), style);
  const themeCss = themeCssFor(style);
  const target = join(site, 'resume', 'index.html');
  const themePath = join(site, 'css', 'theme.css');
  const changed = readFileSync(target, 'utf8') !== page
    || oldHome !== home
    || !existsSync(themePath)
    || readFileSync(themePath, 'utf8') !== themeCss;
  // All texts are ready before any file is written, so a failure above changes nothing.
  writeFileSync(target, page);
  writeFileSync(homePath, home);
  writeFileSync(join(site, 'styles', 'index.html'), gallery);
  writeFileSync(themePath, themeCss);
  return { style, changed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const style = process.argv[2];
    if (!style) console.log(`style in use: ${currentStyle() ?? 'unknown'}`);
    else {
      const r = applyStyle(style);
      console.log(r.changed ? `applied: ${r.style}. Publish with: node scripts/deploy.mjs` : `already in use: ${r.style}`);
    }
  } catch (e) { console.error(`apply-style: ${e.message}`); process.exit(1); }
}
