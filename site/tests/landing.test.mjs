import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildSite, readPage } from './helpers.mjs';

// The landing copy (lede, highlights, journey cards) comes from the optional "landing" block of resume.json.
let full, escaped, partial, none;
before(() => {
  full = readPage(buildSite('tests/fixtures/landing.fixture.json'), '/');
  escaped = readPage(buildSite('tests/fixtures/landing-escape.fixture.json'), '/');
  partial = readPage(buildSite('tests/fixtures/landing-partial.fixture.json'), '/');
  none = readPage(buildSite('tests/fixtures/empty.fixture.json'), '/'); // no landing block at all
});

test('a full landing block renders the lede, highlights and journey cards', () => {
  assert.match(full, /<p class="hero-lede">\s*Fixture lede about making tidy software\.\s*<\/p>/);
  assert.match(full, /<ul class="highlights">/);
  assert.match(full, /<li><strong>Alpha title<\/strong><span>alpha detail<\/span><\/li>/);
  assert.match(full, /<li><strong>Beta title<\/strong><span>beta detail<\/span><\/li>/);
  assert.equal((full.match(/<li><strong>/g) || []).length, 2);
  assert.match(full, /<h2 class="section-title">Fixture journey heading<\/h2>/);
  assert.equal((full.match(/class="card journey-card"/g) || []).length, 3);
  assert.match(full, /<h3>First step<\/h3>\s*<p>\s*First body text\.\s*<\/p>\s*<div class="journey-tag">Tag: first tag<\/div>/);
  assert.match(full, /<h3>Third &amp; last<\/h3>/);
  assert.ok(full.indexOf('First step') < full.indexOf('Second step') && full.indexOf('Second step') < full.indexOf('Third'),
    'journey cards keep their order');
});

test('the hero buttons, name and contact line stay when a landing block is present', () => {
  assert.match(full, /<h1>Test Person<\/h1>/);
  assert.match(full, /<a class="btn" href="\/resume\/">View résumé<\/a>/);
  assert.match(full, /<img class="hero-photo" src="\/images\/BlackTurtleNeck\.jpeg"/);
});

test('html-looking landing text is escaped, never rendered as markup', () => {
  assert.doesNotMatch(escaped, /<b>x<\/b>/);
  assert.doesNotMatch(escaped, /<i>d<\/i>/);
  // lede, highlight title, journey heading, card title, card body, card tag
  assert.equal((escaped.match(/&lt;b&gt;x&lt;\/b&gt; &amp; y/g) || []).length, 6);
  assert.match(escaped, /<span>&lt;i&gt;d&lt;\/i&gt; &amp; e<\/span>/);
});

test('a resume.json without landing builds a home page with no lede, highlights or journey', () => {
  assert.match(none, /<h1>Test Person<\/h1>/);
  assert.doesNotMatch(none, /hero-lede/);
  assert.doesNotMatch(none, /class="highlights"/);
  assert.doesNotMatch(none, /journey-card/);
  assert.doesNotMatch(none, /<section class="section">/); // no empty journey section either
  assert.doesNotMatch(none, /grid-2/);
  assert.doesNotMatch(none, /section-title/);
  assert.doesNotMatch(none, /<h2/);
  assert.doesNotMatch(none, /<ul class="highlights">\s*<\/ul>/);
  assert.match(none, /<a class="btn" href="\/resume\/">View résumé<\/a>/);
});

test('a partial landing block (only a lede) renders only the lede', () => {
  assert.match(partial, /<p class="hero-lede">\s*Only a lede here\.\s*<\/p>/);
  assert.doesNotMatch(partial, /class="highlights"/);
  assert.doesNotMatch(partial, /journey-card/);
  assert.doesNotMatch(partial, /<section class="section">/);
  assert.doesNotMatch(partial, /<h2/);
});
