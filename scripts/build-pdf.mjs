import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

// Browser launch options, shared with the tests.
export function launchOptions() {
  const args = process.env.PUPPETEER_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-setuid-sandbox'] : [];
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || undefined;
  // Microsoft Edge normally starts a second copy of itself and exits, which Puppeteer reads as a failed
  // launch. This switch makes it stay in the first process.
  if (executablePath && /msedge/i.test(executablePath)) args.push('--edge-skip-compat-layer-relaunch');
  return { headless: true, args, executablePath };
}

// Turns <distDir>/resume-print/index.html into <distDir>/resume.pdf and returns the PDF's path.
// PUPPETEER_EXECUTABLE_PATH (optional) points at an installed Chrome or Edge instead of Puppeteer's own.
// PUPPETEER_NO_SANDBOX=1 is for a service user that Chrome refuses to start for.
export async function buildPdf(distDir) {
  const dist = resolve(distDir);
  const input = join(dist, 'resume-print', 'index.html');
  const out = join(dist, 'resume.pdf');
  if (!existsSync(input)) throw new Error(`print page not found: ${input} (run the site build first)`);
  const browser = await puppeteer.launch(launchOptions());
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(input).href, { waitUntil: 'load' });
    await page.pdf({
      path: out, format: 'Letter', printBackground: true,
      margin: { top: '0.6in', bottom: '0.6in', left: '0.7in', right: '0.7in' },
    });
  } finally {
    await browser.close();
  }
  return out;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2];
  if (!dist) { console.error('usage: node build-pdf.mjs <distDir>'); process.exit(2); }
  buildPdf(dist).then((p) => console.log(`wrote ${p}`)).catch((e) => { console.error(e); process.exit(1); });
}
