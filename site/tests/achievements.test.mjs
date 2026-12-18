import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSite, readPage, makePublicDir, TINY_PDF, TINY_PNG } from './helpers.mjs';

const PAGE = 'resume/achievements/';
let out, html, emptyHtml, achievementsPart, certsPart;
before(() => {
  const pub = makePublicDir({
    'achievements/cert.pdf': TINY_PDF,
    'achievements/badge.png': TINY_PNG,
    'certifications/fixture-cert.pdf': TINY_PDF,
  });
  out = buildSite('tests/fixtures/resume.fixture.json', pub);
  html = readPage(out, PAGE);
  emptyHtml = readPage(buildSite('tests/fixtures/empty.fixture.json'), PAGE);
  const split = html.indexOf('<section class="section">');
  achievementsPart = html.slice(0, split);
  certsPart = html.slice(split);
});

test('cards appear in the exported order', () => {
  const i = (s) => html.indexOf(s);
  assert.ok(i('Newer &lt;b&gt;Award&lt;/b&gt;') > -1, 'title is escaped');
  assert.ok(i('Newer') < i('Older Badge') && i('Older Badge') < i('Undated'));
});

test('dates show as Month Year and are left out when missing', () => {
  // The new template prints the date alone (no "Achieved:" label).
  assert.match(achievementsPart, /<p class="meta">June 2024<\/p>/);
  assert.match(achievementsPart, /<p class="meta">January 2023<\/p>/);
  assert.equal((achievementsPart.match(/<p class="meta">/g) || []).length, 2);
});

test('description keeps its line breaks', () => {
  assert.match(html, /line1<br\s*\/?>line2/);
});

test('an image achievement shows the image and opens the viewer on click', () => {
  assert.match(html, /<img[^>]+src="\/achievements\/badge\.png"/);
  assert.match(html, /<button[^>]*data-kind="image"[^>]*data-file="\/achievements\/badge\.png"|<button[^>]*data-file="\/achievements\/badge\.png"[^>]*data-kind="image"/);
});

test('a PDF achievement has a View PDF button and an open-in-new-tab link to the original file', () => {
  assert.match(achievementsPart, /View PDF/);
  assert.match(achievementsPart, /data-kind="pdf"/);
  assert.match(achievementsPart, /<button[^>]*data-file="\/achievements\/cert\.pdf"/);
  assert.match(achievementsPart, /<a[^>]+href="\/achievements\/cert\.pdf"[^>]+target="_blank"/);
});

test('every achievement renders exactly one card', () => {
  assert.equal((html.match(/data-achievement="/g) || []).length, 3);
});

test('the viewer is on the page and holds an image and a PDF frame', () => {
  assert.match(html, /id="achievementViewer"/);
  assert.match(html, /<img[^>]+id="viewerImage"/);
  assert.match(html, /<iframe[^>]+id="viewerPdf"/);
});

test('the PDF and image files are served unchanged', () => {
  assert.deepEqual(readFileSync(join(out, 'achievements/cert.pdf')), TINY_PDF);
  assert.deepEqual(readFileSync(join(out, 'achievements/badge.png')), TINY_PNG);
});

test('the validator accepts the fixture with its PDF and image files', () => {
  const pub = makePublicDir({
    'achievements/cert.pdf': TINY_PDF,
    'achievements/badge.png': TINY_PNG,
    'certifications/fixture-cert.pdf': TINY_PDF,
  });
  execFileSync('node', [resolve('../scripts/validate-content.mjs'),
    '--content', resolve('tests/fixtures/resume.fixture.json'), '--public', pub], { stdio: 'pipe' });
});

test('with no achievements the empty message shows and there are no certifications', () => {
  assert.match(emptyHtml, /No achievements yet/);
  assert.doesNotMatch(emptyHtml, /Certifications/);
});

test('a certification with a file and a credential link shows both links', () => {
  assert.match(certsPart, /Fixture Cert One/);
  assert.match(certsPart, /Example Org · March 2022/);
  assert.match(certsPart, /<a href="https:\/\/example\.com\/verify\/1"[^>]*target="_blank"[^>]*>Verify credential<\/a>/);
  assert.match(certsPart, /<a href="\/certifications\/fixture-cert\.pdf"[^>]*target="_blank"[^>]*>View PDF<\/a>/);
  assert.match(certsPart, /cert line1<br\s*\/?>cert line2/);
});

test('a certification without a date shows In progress and, with no links, no link row', () => {
  const two = certsPart.slice(certsPart.indexOf('Fixture Cert Two'));
  assert.match(two, /Another Org · <span class="status">In progress<\/span>/);
  assert.doesNotMatch(two, /Verify credential|View PDF|link-row/);
});
