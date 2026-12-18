import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submitContact, validateContactFields, FIELD_NAMES } from '../src/lib/contact-client.mjs';

// Fake fetch: answers with a fixed status and body. No real network is used.
const reply = (status, body) => async () => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const GOOD = {
  first_name: 'Ada', last_name: 'Tester', email: 'ada@example.com', phone: '', title: '', company: '',
  city: '', state: '', subject: 'Hello there', message: 'A made-up message of enough length.', website: '',
};

test('success: a 200 with ok true', async () => {
  assert.deepEqual(await submitContact(reply(200, { ok: true }), GOOD), { ok: true });
});

test('success needs the 200 status as well as ok:true in the body', async () => {
  const r = await submitContact(reply(500, { ok: true }), GOOD);
  assert.equal(r.ok, false);
  assert.ok(r.error);
});

test('400 with field errors comes back by field name', async () => {
  const r = await submitContact(reply(400, { ok: false, errors: { email: 'Please enter a valid email address', message: 'Too short' } }), GOOD);
  assert.deepEqual(r, { ok: false, errors: { email: 'Please enter a valid email address', message: 'Too short' } });
});

test('400 errors for unknown fields or non-text values are dropped', async () => {
  const r = await submitContact(reply(400, { ok: false, errors: { email: 'Bad', evil: 'x', subject: { a: 1 } } }), GOOD);
  assert.deepEqual(r, { ok: false, errors: { email: 'Bad' } });
});

test('400 with only unusable errors gives one friendly message', async () => {
  const r = await submitContact(reply(400, { ok: false, errors: { evil: 'x' } }), GOOD);
  assert.equal(r.ok, false);
  assert.equal(r.errors, undefined);
  assert.match(r.error, /check/i);
});

test('429 shows a fixed message, not the server text', async () => {
  const r = await submitContact(reply(429, { ok: false, error: 'SERVER-INTERNAL-429' }), GOOD);
  assert.equal(r.ok, false);
  assert.match(r.error, /too many/i);
  assert.doesNotMatch(r.error, /SERVER-INTERNAL/);
});

test('502 shows a fixed message, not the server text', async () => {
  const r = await submitContact(reply(502, { ok: false, error: 'SERVER-INTERNAL-502 smtp.example' }), GOOD);
  assert.equal(r.ok, false);
  assert.match(r.error, /could not send/i);
  assert.doesNotMatch(r.error, /SERVER-INTERNAL|smtp/);
});

test('403 shows a fixed message', async () => {
  const r = await submitContact(reply(403, { ok: false }), GOOD);
  assert.equal(r.ok, false);
  assert.match(r.error, /could not be sent|not allowed|email me/i);
});

test('the three fixed messages are different from each other', async () => {
  const msgs = new Set();
  for (const s of [403, 429, 502]) msgs.add((await submitContact(reply(s, { ok: false }), GOOD)).error);
  assert.equal(msgs.size, 3);
});

test('a network failure gives a friendly message and does not throw', async () => {
  const r = await submitContact(async () => { throw new TypeError('Failed to fetch'); }, GOOD);
  assert.equal(r.ok, false);
  assert.match(r.error, /try again/i);
  assert.doesNotMatch(r.error, /Failed to fetch/);
});

test('a reply that is not JSON gives a friendly message and does not throw', async () => {
  const notJson = async () => ({ status: 502, ok: false, json: async () => { throw new SyntaxError('Unexpected token <'); } });
  const r = await submitContact(notJson, GOOD);
  assert.equal(r.ok, false);
  assert.match(r.error, /could not send/i);
  assert.doesNotMatch(r.error, /Unexpected token/);
});

test('a 200 that is not JSON is not treated as success', async () => {
  const r = await submitContact(async () => ({ status: 200, ok: true, json: async () => { throw new SyntaxError('x'); } }), GOOD);
  assert.equal(r.ok, false);
});

test('a JSON reply that is not an object is not treated as success', async () => {
  const r = await submitContact(reply(200, null), GOOD);
  assert.equal(r.ok, false);
});

test('the request is exactly: /api/contact, POST, JSON content type, the fields, nothing else', async () => {
  let seen;
  const fake = async (url, init) => { seen = { url, init }; return { status: 200, ok: true, json: async () => ({ ok: true }) }; };
  await submitContact(fake, GOOD);
  assert.equal(seen.url, '/api/contact');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(seen.init.body), GOOD);
  assert.deepEqual(Object.keys(seen.init).sort(), ['body', 'headers', 'method']);
  assert.deepEqual(Object.keys(seen.init.headers), ['Content-Type']);
});

test('the honeypot value is sent through untouched', async () => {
  let body;
  await submitContact(async (u, init) => { body = JSON.parse(init.body); return { status: 200, ok: true, json: async () => ({ ok: true }) }; },
    { ...GOOD, website: 'bot-value' });
  assert.equal(body.website, 'bot-value');
});

test('FIELD_NAMES lists the ten form fields', () => {
  assert.deepEqual([...FIELD_NAMES].sort(),
    ['city', 'company', 'email', 'first_name', 'last_name', 'message', 'phone', 'state', 'subject', 'title']);
});

// ---- client-side validation: same rules and wording as contact-service/validate.mjs ----

test('valid input has no errors', () => {
  assert.deepEqual(validateContactFields(GOOD), {});
});

test('required fields are reported with the service wording', () => {
  assert.deepEqual(validateContactFields({}), {
    first_name: 'First name is required', last_name: 'Last name is required', email: 'Email is required',
    subject: 'Subject is required', message: 'Message is required',
  });
});

test('whitespace only counts as empty', () => {
  const e = validateContactFields({ ...GOOD, first_name: '   ', message: '\n\n' });
  assert.equal(e.first_name, 'First name is required');
  assert.equal(e.message, 'Message is required');
});

test('email must look like an address', () => {
  for (const bad of ['plain', 'a@b', 'a b@c.com', 'a@b.c', '<x>@y.com']) {
    assert.equal(validateContactFields({ ...GOOD, email: bad }).email, 'Please enter a valid email address', bad);
  }
  assert.equal(validateContactFields({ ...GOOD, email: 'a@b.co' }).email, undefined);
});

test('phone is optional but must have 10 digits when given', () => {
  assert.equal(validateContactFields({ ...GOOD, phone: '' }).phone, undefined);
  assert.equal(validateContactFields({ ...GOOD, phone: '(555) 555-5555' }).phone, undefined);
  assert.equal(validateContactFields({ ...GOOD, phone: '555-5555' }).phone, 'Please enter a valid 10-digit phone number.');
});

test('message length is 10 to 2000', () => {
  assert.equal(validateContactFields({ ...GOOD, message: 'too short' }).message, 'Message must be at least 10 characters long.');
  assert.equal(validateContactFields({ ...GOOD, message: 'x'.repeat(10) }).message, undefined);
  assert.equal(validateContactFields({ ...GOOD, message: 'x'.repeat(2000) }).message, undefined);
  assert.equal(validateContactFields({ ...GOOD, message: 'x'.repeat(2001) }).message, 'Message cannot exceed 2000 characters.');
});

test('subject is limited to 200 characters and one line', () => {
  assert.equal(validateContactFields({ ...GOOD, subject: 'x'.repeat(200) }).subject, undefined);
  assert.equal(validateContactFields({ ...GOOD, subject: 'x'.repeat(201) }).subject, 'Subject cannot exceed 200 characters');
  assert.equal(validateContactFields({ ...GOOD, subject: 'a\nb' }).subject, 'Subject must be one line');
});

test('one-line fields are limited and cannot hold line breaks', () => {
  assert.equal(validateContactFields({ ...GOOD, first_name: 'x'.repeat(101) }).first_name, 'This field cannot exceed 100 characters');
  assert.equal(validateContactFields({ ...GOOD, company: 'x'.repeat(201) }).company, 'This field cannot exceed 200 characters');
  assert.equal(validateContactFields({ ...GOOD, city: 'a\nb' }).city, 'This field must be one line');
});

test('state must be a two-letter code when given', () => {
  assert.equal(validateContactFields({ ...GOOD, state: 'CA' }).state, undefined);
  assert.equal(validateContactFields({ ...GOOD, state: 'California' }).state, 'Use the two-letter state code');
});
