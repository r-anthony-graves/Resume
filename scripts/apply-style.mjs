// Makes one of the eight résumé styles the one visitors see, by turning its page under
// site/styles/ into site/resume/index.html. Used by the "Apply theme" button on the admin page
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
  const page = resumePageFrom(readFileSync(source, 'utf8'));
  const gallery = galleryMarked(readFileSync(join(site, 'styles', 'index.html'), 'utf8'), style);
  const target = join(site, 'resume', 'index.html');
  const changed = readFileSync(target, 'utf8') !== page;
  // Both texts are ready before either file is written, so a failure above changes nothing.
  writeFileSync(target, page);
  writeFileSync(join(site, 'styles', 'index.html'), gallery);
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
