import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const siteDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Temp folders made by this module. Tests in one file run serially in one process, so removing them
// when the process exits is safe: nothing reads them afterwards. Only paths made here are removed.
const madeDirs = [];
function tempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  madeDirs.push(dir);
  return dir;
}
process.on('exit', () => {
  for (const dir of madeDirs) {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

// Tiny made-up files for the fixtures. Not real documents.
export const TINY_PDF = Buffer.from(
  '%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
  '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 72 72]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64');

// Makes a temp public folder holding the given files, e.g. { 'achievements/cert.pdf': TINY_PDF }.
export function makePublicDir(files) {
  const dir = tempDir('site-public-');
  for (const [rel, bytes] of Object.entries(files)) {
    const target = join(dir, rel);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  return dir;
}

// Builds the site from a fixture into a temp folder and returns that folder.
// publicDir (optional) replaces site/public for this build.
export function buildSite(fixturePath, publicDir) {
  const outDir = tempDir('site-out-');
  const env = { ...process.env, RESUME_CONTENT: resolve(fixturePath) };
  if (publicDir) env.RESUME_PUBLIC = resolve(publicDir);
  execFileSync('npx', ['astro', 'build', '--outDir', outDir], {
    cwd: siteDir,
    env,
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });
  return outDir;
}

export function readPage(outDir, path) {
  const file = path.endsWith('/') ? path + 'index.html' : path;
  return readFileSync(join(outDir, file), 'utf8');
}

// Writes a made-up content object to a temp file and returns its path.
export function writeFixture(obj) {
  const dir = tempDir('site-fixture-');
  const path = join(dir, 'resume.json');
  writeFileSync(path, JSON.stringify(obj, null, 2));
  return path;
}

// Builds from a fixture with its settings block replaced (undefined removes it).
export function buildWithSettings(fixturePath, settings, publicDir) {
  const data = JSON.parse(readFileSync(resolve(fixturePath), 'utf8'));
  if (settings === undefined) delete data.settings; else data.settings = settings;
  return buildSite(writeFixture(data), publicDir);
}

// Every built page as a site path ('' for the home page, 'resume/education/' ...), sorted.
export function allPages(outDir) {
  const found = [];
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full, rel + name + '/');
      else if (name === 'index.html') found.push(rel);
    }
  };
  walk(outDir, '');
  return found.sort();
}

// The <body> with things that legitimately differ between builds removed: hashed asset names,
// Astro's scoped-style ids, script tags (their place moves with directRenderScript), the year,
// and whitespace between tags.
export function normalizeBody(html) {
  const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1];
  return body
    .replace(/<script\b[\s\S]*?<\/script>/g, '')
    .replace(/\/_astro\/[A-Za-z0-9_.@-]+/g, '/_astro/X')
    .replace(/ data-astro-cid-[a-z0-9]+(="")?/g, '')
    .replace(/© \d{4}/g, '© YEAR')
    .replace(/\s+/g, ' ')
    .replace(/> </g, '><')
    .trim();
}

// All CSS a built page loads: inline <style> blocks plus the stylesheet files it links.
export function pageCss(outDir, html) {
  let css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  for (const m of html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) css += '\n' + readFileSync(join(outDir, m[1]), 'utf8');
  return css;
}
