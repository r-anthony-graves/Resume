// Copies the hand-written pages in site/ to site/dist for publishing. Nothing is generated: the
// pages are plain HTML and CSS and can be opened straight from site/.
//
//   node scripts/build-static.mjs
//
// Two things are applied to the copy only:
// - PUBLIC_CONTACT_ENDPOINT (optional): where the contact form sends, when the contact service is
//   on another host than the pages (the IONOS deploy sets it). Default: /api/contact on the same host.
// - PUPPETEER_EXECUTABLE_PATH (optional): a Chrome or Edge binary. When set, dist/resume.pdf is made
//   again from the print page; otherwise the committed site/resume.pdf is used as it is.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site');

// Top-level names in site/ that are not part of the published site.
// admin/ works only through scripts/admin.mjs on the owner's PC.
export const NOT_PUBLISHED = ['admin', 'dist', 'node_modules', 'tests', 'package.json', 'package-lock.json', 'README.md'];

const DEFAULT_ACTION = 'action="/api/contact"';

// The contact page's HTML with the form pointed at `endpoint`.
export function withEndpoint(html, endpoint) {
  if (!endpoint || endpoint === '/api/contact') return html;
  if (!/^https:\/\/[^\s"<>]+$/.test(endpoint)) throw new Error(`PUBLIC_CONTACT_ENDPOINT must be an https:// address, got: ${endpoint}`);
  if (!html.includes(DEFAULT_ACTION)) throw new Error(`the contact page has no ${DEFAULT_ACTION} to replace`);
  return html.replace(DEFAULT_ACTION, `action="${endpoint}"`);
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
  const contact = join(out, 'resume', 'contact', 'index.html');
  if (existsSync(contact)) writeFileSync(contact, withEndpoint(readFileSync(contact, 'utf8'), env.PUBLIC_CONTACT_ENDPOINT));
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
