import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildWithSettings, makePublicDir, allPages, readPage, normalizeBody, TINY_PDF } from './helpers.mjs';

const golden = JSON.parse(readFileSync(new URL('./fixtures/golden-body.json', import.meta.url), 'utf8'));
let noForm, noPdf, withForm;
before(() => {
  const pub = makePublicDir({ 'certifications/fixture-cert.pdf': TINY_PDF });
  noForm = buildWithSettings('tests/fixtures/full.fixture.json', { contact_form: false }, pub);
  noPdf = buildWithSettings('tests/fixtures/full.fixture.json', { show_pdf_link: false }, pub);
  withForm = buildWithSettings('tests/fixtures/full.fixture.json', { contact_form: true }, pub);
});

const scripts = (html) => [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
const PDF_LINK = / · <a href="\/resume\.pdf" download>Download PDF<\/a>/;
// The Print résumé style has its own PDF button above the page, which follows the same switch.
const PRINT_PDF_LINK = /<a href="\/resume\.pdf" download>Download PDF<\/a><\/div><article class="page">/;

test('contact_form false: contact page has the email line, no form and no script', () => {
  const html = readPage(noForm, 'resume/contact/');
  assert.doesNotMatch(html, /<form\b/);
  assert.doesNotMatch(html, /<noscript>/);
  assert.deepEqual(scripts(html), []);
  assert.match(html, /<p class="contact-plain">Please email me directly at <a href="mailto:test@example\.com">test@example\.com<\/a>\.<\/p>/);
  assert.match(html, /Reach me directly/);
});

test('contact_form false changes nothing on any other page', () => {
  for (const p of allPages(noForm)) {
    if (p === 'resume/contact/') continue;
    assert.equal(normalizeBody(readPage(noForm, p || '/')), golden[p], p);
  }
});

test('contact_form true keeps the form and links its script only on the contact page', () => {
  const html = readPage(withForm, 'resume/contact/');
  assert.match(html, /<form id="contactForm"/);
  assert.equal(scripts(html).length, 1);
  assert.equal(normalizeBody(html), golden['resume/contact/']);
  for (const p of allPages(withForm)) {
    if (p !== 'resume/contact/') assert.ok(!/ContactForm|contact-client/.test(readPage(withForm, p || '/')), p);
  }
});

test('show_pdf_link false removes only the PDF links; the PDF page is still built', () => {
  for (const p of allPages(noPdf)) {
    const html = normalizeBody(readPage(noPdf, p || '/'));
    assert.doesNotMatch(html, /Download PDF/, p);
    assert.equal(html, golden[p].replace(PDF_LINK, '').replace(PRINT_PDF_LINK, '</div><article class="page">'), p);
  }
  assert.ok(existsSync(join(noPdf, 'resume-print', 'index.html')));
});

// With directRenderScript the one linked script sits where the component is rendered (it used to be hoisted into the head).
test('contact_form true: the form script is still one linked module script, with the same code', () => {
  const html = readPage(withForm, 'resume/contact/');
  const tags = [...html.matchAll(/<script type="module" src="(\/_astro\/[^"]+\.js)"><\/script>/g)];
  assert.equal(tags.length, 1);
  const js = readFileSync(join(withForm, tags[0][1]), 'utf8');
  assert.match(js, /contactForm/);
  assert.match(js, /contactSubmit/);
  assert.match(js, /contactStatus/);
  assert.match(js, /\/api\/contact/);
});
