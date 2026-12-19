// One-time port of an old Django style sheet (commit 8bc3f21) into the Astro site.
// Usage (from site/): node tools/port-style-css.mjs board|workspace|profile
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OLD_COMMIT = '8bc3f21';

export function port(css, name) {
  return css
    .replace(new RegExp(`\\.${name}(?![\\w-])`, 'g'), `.rs-${name}`)
    .replace(/\.(card|chips|btn|hero)(?![\w-])/g, '.rs-$1')
    .replace(new RegExp(`(\\.rs-${name} )main(?![\\w-])`, 'g'), '$1.rs-main');
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const name = process.argv[2];
  if (!['board', 'workspace', 'profile'].includes(name)) throw new Error('name must be board, workspace or profile');
  const siteDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const old = execFileSync('git', ['show', `${OLD_COMMIT}:static/css/styles/${name}.css`], { cwd: siteDir, encoding: 'utf8' });
  const out = join(siteDir, 'src/styles/resume-styles', `${name}.css`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `/* Ported from ${OLD_COMMIT} static/css/styles/${name}.css by tools/port-style-css.mjs. */\n${port(old, name)}`);
  console.log(`wrote ${out}`);
}
