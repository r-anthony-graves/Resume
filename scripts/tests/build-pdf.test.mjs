import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { buildPdf, launchOptions } from '../build-pdf.mjs';

const site = resolve(dirname(fileURLToPath(import.meta.url)), '../../site');
const printPage = readFileSync(join(site, 'resume-print', 'index.html'), 'utf8');

let noBrowser;
before(async () => {
  // The PDF test needs a real browser. PUPPETEER_EXECUTABLE_PATH can point at an installed Chrome or Edge.
  try {
    const b = await puppeteer.launch(launchOptions());
    await b.close();
  } catch (e) {
    noBrowser = `no browser could be launched (${String(e.message).split('\n')[0]}); set PUPPETEER_EXECUTABLE_PATH`;
  }
});

test('a real PDF is written next to the print page', async (t) => {
  if (noBrowser) return t.skip(noBrowser);
  const dist = mkdtempSync(join(tmpdir(), 'pdf-site-'));
  try {
    mkdirSync(join(dist, 'resume-print'));
    writeFileSync(join(dist, 'resume-print', 'index.html'), printPage);
    const pdf = await buildPdf(dist);
    assert.equal(pdf, join(dist, 'resume.pdf'));
    assert.ok(statSync(pdf).size > 2000, 'PDF is not empty');
    assert.equal(readFileSync(pdf).subarray(0, 5).toString(), '%PDF-');
  } finally { rmSync(dist, { recursive: true, force: true }); }
});

test('buildPdf fails (rejects) when the print page is missing', async () => {
  await assert.rejects(buildPdf(join(tmpdir(), 'no-such-site-folder')), /print page not found/);
});

test('the print page lists summary, career summary, education, certifications and skills in that order', () => {
  const order = ['Summary', 'Career summary, 1995 to 2017', 'Education', 'Certifications', 'Skills'].map((h) => printPage.indexOf(`<h2>${h}</h2>`));
  assert.ok(order.every((i) => i > 0), 'every section is present');
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test('the print page needs no outside file', () => {
  assert.ok(!/<link[^>]+stylesheet|<script|<img/.test(printPage), 'styles are inline and there are no scripts or images');
});
