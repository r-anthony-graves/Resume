import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSite, readPage } from './helpers.mjs';

let out;
let html;
// The fixture resume.json holds made-up data: "Test Person", test@example.com, (555) 010-0000.
before(() => {
  out = buildSite('tests/fixtures/pages.fixture.json');
  html = readPage(out, 'resume/contact/');
});

// The whole opening tag of the form control with this name.
const control = (name) => {
  const m = html.match(new RegExp(`<(?:input|select|textarea)\\b[^>]*\\bname="${name}"[^>]*>`));
  assert.ok(m, `control ${name} exists`);
  return m[0];
};
const hasAttr = (tag, attr) => new RegExp(`\\s${attr}(?:=|\\s|/|>)`).test(tag);

// All JavaScript the page loads: inline scripts plus the bundled files it points at.
const pageScript = () => {
  let js = '';
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    js += m[2] + '\n';
    const src = m[1].match(/\bsrc="([^"]+)"/);
    if (src) js += readFileSync(join(out, src[1]), 'utf8') + '\n';
  }
  return js;
};

test('the page is built at /resume/contact/ with the contact link current', () => {
  assert.match(html, /<title>Contact — Test Person<\/title>/);
  assert.match(html, /<a href="\/resume\/contact\/"[^>]*aria-current="page"/);
});

test('the form has every field of the contact service', () => {
  for (const n of ['first_name', 'last_name', 'email', 'phone', 'title', 'company', 'city', 'state', 'subject', 'message']) {
    control(n);
  }
  assert.match(html, /<form\b[^>]*\bid="contactForm"/);
  assert.match(html, /<form\b[^>]*\bmethod="post"/);
  assert.match(html, /<form\b[^>]*\baction="\/api\/contact"/);
});

test('the required fields are required and the optional ones are not', () => {
  for (const n of ['first_name', 'last_name', 'email', 'subject', 'message']) assert.ok(hasAttr(control(n), 'required'), `${n} required`);
  for (const n of ['phone', 'title', 'company', 'city', 'state']) assert.ok(!hasAttr(control(n), 'required'), `${n} optional`);
});

test('field types and limits match the service', () => {
  assert.match(control('email'), /type="email"/);
  assert.match(control('phone'), /type="tel"/);
  assert.match(control('subject'), /maxlength="200"/);
  assert.match(control('message'), /maxlength="2000"/);
  assert.match(control('message'), /minlength="10"/);
  assert.match(html, /<textarea\b[^>]*\bname="message"/);
});

test('every visible field has a label tied to it', () => {
  for (const n of ['first_name', 'last_name', 'email', 'phone', 'title', 'company', 'city', 'state', 'subject', 'message']) {
    assert.match(control(n), new RegExp(`id="id_${n}"`), n);
    assert.match(html, new RegExp(`<label for="id_${n}"`), n);
  }
});

test('the state list is built into the page: 51 entries plus the empty choice', () => {
  const select = html.match(/<select\b[^>]*\bname="state"[^>]*>([\s\S]*?)<\/select>/);
  assert.ok(select, 'state select exists');
  const codes = [...select[1].matchAll(/<option value="([A-Z]{2})">([^<]+)<\/option>/g)];
  assert.equal(codes.length, 51);
  assert.equal(new Set(codes.map((m) => m[1])).size, 51);
  assert.ok(codes.some((m) => m[1] === 'DC' && m[2] === 'District of Columbia'));
  assert.match(html, /<option value="CA">California<\/option>/);
  assert.match(select[1], /<option value="">Select State<\/option>/);
});

test('the hidden spam field is out of sight, out of the tab order and out of screen readers', () => {
  const tag = control('website');
  assert.match(tag, /type="text"/);
  assert.match(tag, /tabindex="-1"/);
  assert.match(tag, /autocomplete="off"/);
  assert.ok(!hasAttr(tag, 'required'));
  const wrap = html.match(/<div\b[^>]*>(?:(?!<\/div>)[\s\S])*name="website"/);
  assert.ok(wrap, 'honeypot sits in its own wrapper');
  assert.match(wrap[0], /aria-hidden="true"/);
  assert.match(wrap[0], /left:\s*-9999px/);
});

test('contact details come from resume.json, nothing is hard-coded', () => {
  assert.match(html, /href="mailto:test@example\.com"/);
  assert.match(html, /href="tel:\+15550100000"/);
  assert.match(html, /\(555\) 010-0000/);
  assert.match(html, /Testville, CA/);
  const emails = new Set(html.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g));
  assert.deepEqual([...emails], ['test@example.com']);
});

test('without JavaScript the visitor is told how to reach Ray', () => {
  const ns = html.match(/<noscript>([\s\S]*?)<\/noscript>/);
  assert.ok(ns, 'noscript block exists');
  assert.match(ns[1], /test@example\.com/);
});

test('there is a status area that screen readers announce', () => {
  assert.match(html, /<div\b[^>]*\bid="contactStatus"[^>]*\brole="status"|<div\b[^>]*\brole="status"[^>]*\bid="contactStatus"/);
});

test('the page script posts to /api/contact', () => {
  const js = pageScript();
  assert.ok(js.length > 0, 'a script is on the page');
  assert.match(js, /\/api\/contact/);
  assert.match(js, /application\/json/);
});

test('messages are written as text, never as HTML', () => {
  const src = readFileSync(new URL('../src/pages/resume/contact.astro', import.meta.url), 'utf8');
  const lib = readFileSync(new URL('../src/lib/contact-client.mjs', import.meta.url), 'utf8');
  for (const text of [src, lib, pageScript()]) {
    assert.doesNotMatch(text, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|set:html/);
  }
  assert.match(pageScript(), /textContent/);
});

test('the page loads nothing from outside', () => {
  assert.doesNotMatch(html, /<script[^>]*\bsrc="https?:/);
  assert.doesNotMatch(html, /<link[^>]*\bhref="https?:/);
  assert.doesNotMatch(html, /cdn\.tailwindcss|fonts\.googleapis/);
});
