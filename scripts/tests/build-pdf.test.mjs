import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { buildSite, readPage } from '../../site/tests/helpers.mjs';
import { buildPdf, launchOptions } from '../build-pdf.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => resolve(here, '../../site/tests/fixtures', name);

let dist, html, emptyHtml, home, noBrowser;
before(async () => {
  dist = buildSite(fixture('pages.fixture.json'));
  html = readPage(dist, 'resume-print/');
  home = readPage(dist, '/');
  emptyHtml = readPage(buildSite(fixture('empty.fixture.json')), 'resume-print/');
  // The PDF test needs a real browser. PUPPETEER_EXECUTABLE_PATH can point at an installed Chrome or Edge.
  try {
    const b = await puppeteer.launch(launchOptions());
    await b.close();
  } catch (e) {
    noBrowser = `no browser could be launched (${String(e.message).split('\n')[0]}); set PUPPETEER_EXECUTABLE_PATH`;
  }
});

const section = (page, title) => {
  const m = page.match(new RegExp(`<h2>${title}</h2>([\\s\\S]*?)(?=<h2>|</body>)`));
  return m ? m[1] : null;
};

test('the build writes a real PDF next to the site', async (t) => {
  if (noBrowser) return t.skip(noBrowser);
  const pdf = await buildPdf(dist);
  assert.equal(pdf, join(dist, 'resume.pdf'));
  assert.ok(statSync(pdf).size > 2000, 'PDF is not empty');
  assert.equal(readFileSync(pdf).subarray(0, 5).toString(), '%PDF-');
  // The PDF is made from the print page, which carries the made-up name.
  assert.match(html, /<h1>Test Person<\/h1>/);
});

test('buildPdf fails (rejects) when the print page is missing', async (t) => {
  if (noBrowser) return t.skip(noBrowser);
  await assert.rejects(buildPdf(join(dist, 'nowhere')));
});

test('the print page has the name, contact line and summary from the content file', () => {
  assert.match(html, /<h1>Test Person<\/h1>/);
  assert.match(html, /Tester/);
  assert.match(html, /test@example\.com/);
  assert.match(html, /\(555\) 010-0000/);
  assert.match(html, /Testville, CA/);
  assert.match(html, /<title>Test Person - Resume<\/title>/);
  assert.match(html, /<meta name="robots" content="noindex"/);
  assert.ok(html.includes('Fixture summary line.'));
});

test('the print page lists work, education, certifications and skills in that order', () => {
  const order = ['Summary', 'Experience', 'Education', 'Certifications', 'Skills'].map((h) => html.indexOf(`<h2>${h}</h2>`));
  assert.ok(order.every((i) => i > -1), `missing a section heading: ${order}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  const work = section(html, 'Experience');
  for (const s of ['Current Co', 'Analyst', 'Past Co', 'Did things', 'and more', 'Jun 2022 - Present', 'Jan 2021 - Aug 2021']) {
    assert.ok(work.includes(s), `experience is missing: ${s}`);
  }
  const edu = section(html, 'Education');
  for (const s of ['Newer University', 'MS', 'Data', 'GPA 3.50']) assert.ok(edu.includes(s), `education is missing: ${s}`);
  assert.ok(!edu.includes('GPA 0'), 'a zero GPA is hidden');
  const skills = section(html, 'Skills');
  assert.match(skills, /Expert:<\/strong> Python, SQL/);
  assert.match(skills, /Intermediate:<\/strong> Rust/);
  assert.match(skills, /Beginner:<\/strong> Go/);
  assert.ok(skills.indexOf('Expert') < skills.indexOf('Intermediate') && skills.indexOf('Intermediate') < skills.indexOf('Beginner'));
});

test('certifications show name, organization and date, or In progress; no links', () => {
  const certs = section(html, 'Certifications');
  assert.ok(certs.includes('Fixture Cert One'));
  assert.ok(certs.includes('Example Org'));
  assert.ok(certs.includes('Mar 2022'));
  assert.ok(certs.includes('Fixture Cert Two'));
  assert.ok(certs.includes('In progress'));
  assert.ok(!certs.includes('<a '), 'no links in the printed certifications');
});

test('text from the content file is escaped', () => {
  assert.ok(html.includes('&lt;b&gt;raw&lt;/b&gt;'), 'summary is escaped');
  assert.ok(!html.includes('<b>raw</b>'));
});

test('the print page needs no outside file and stays out of the nav', () => {
  assert.ok(!html.includes('cdn.tailwindcss.com'), 'print page must not need the network');
  assert.doesNotMatch(html, /<link[^>]+stylesheet/i);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /class="site-nav"/);
  assert.doesNotMatch(home, /resume-print/);
});

test('sections with no rows are left out of the print page', () => {
  assert.ok(emptyHtml.includes('Fixture summary.'));
  for (const h of ['Experience', 'Education', 'Certifications', 'Skills']) {
    assert.ok(!emptyHtml.includes(`<h2>${h}</h2>`), `${h} heading should be absent`);
  }
});
