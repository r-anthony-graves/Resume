// Copies the hand-written pages in site/ to site/dist for publishing. Nothing is generated: the
// pages are plain HTML and CSS and can be opened straight from site/.
//
//   node scripts/build-static.mjs
//
// Two things are applied to the copy only:
// - CONTACT_MAIL_TO, CONTACT_MAIL_FROM (optional): where the contact form's mail goes and which
//   address it comes from. When either is set, dist/api/contact-config.php is written for
//   api/contact.php to read. Without them both are the address published on the site.
// - PUPPETEER_EXECUTABLE_PATH (optional): a Chrome or Edge binary. When set, dist/resume.pdf is made
//   again from the print page; otherwise the committed site/resume.pdf is used as it is.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site');

// Top-level names in site/ that are not part of the published site.
// admin/ works only through scripts/admin.mjs on the owner's PC.
export const NOT_PUBLISHED = ['admin', 'dist', 'node_modules', 'tests', 'package.json', 'package-lock.json', 'README.md'];

// One plain address and nothing else. Anything a PHP string or a mail header could trip over is refused.
const PLAIN_ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const CONTACT_SETTINGS = [['mail_to', 'CONTACT_MAIL_TO'], ['mail_from', 'CONTACT_MAIL_FROM']];

// The text of contact-config.php for these settings, or '' when none is set. Values are never put
// in an error message.
export function contactConfig(env = {}) {
  const lines = [];
  for (const [key, name] of CONTACT_SETTINGS) {
    const value = String(env[name] ?? '').trim();
    if (!value) continue;
    if (!PLAIN_ADDRESS.test(value)) throw new Error(`${name} must be one plain email address (like name@example.com)`);
    lines.push(`    '${key}' => '${value}',`);
  }
  if (!lines.length) return '';
  return `<?php\n// Written by scripts/build-static.mjs from ${CONTACT_SETTINGS.map(([, n]) => n).join(' / ')}. Read by contact.php.\nreturn [\n${lines.join('\n')}\n];\n`;
}

export async function buildStatic({ site = SITE, out = join(site, 'dist'), env = process.env, log = console.log } = {}) {
  if (!existsSync(join(site, 'index.html'))) throw new Error(`no index.html in ${site}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  // Top-level entries are copied one by one: Node refuses to copy a folder into itself.
  for (const name of readdirSync(site)) {
    if (NOT_PUBLISHED.includes(name) || name.startsWith('.')) continue;
    cpSync(join(site, name), join(out, name), { recursive: true });
  }
  const config = contactConfig(env);
  if (config && existsSync(join(out, 'api', 'contact.php'))) writeFileSync(join(out, 'api', 'contact-config.php'), config);
  if (env.PUPPETEER_EXECUTABLE_PATH && existsSync(join(out, 'resume-print', 'index.html'))) {
    try {
      const { buildPdf } = await import('./build-pdf.mjs');
      log(`wrote ${await buildPdf(out)}`);
    } catch (e) {
      log(`resume.pdf was not made again (${e.message}); the committed copy is used.`);
    }
  }
  log(`copied the site to ${out}`);
  return out;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  buildStatic().catch((e) => { console.error(e.message); process.exit(1); });
}
