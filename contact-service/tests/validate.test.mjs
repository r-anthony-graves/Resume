import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateContact } from '../validate.mjs';

const good = { first_name: 'Ann', last_name: 'Lee', email: ' ANN@Example.com ', subject: 'Hello',
  message: 'This is a long enough message.' };

test('a minimal valid message passes and is cleaned', () => {
  const r = validateContact(good);
  assert.equal(r.ok, true);
  assert.equal(r.value.email, 'ann@example.com');
  assert.equal(r.value.phone, '');
});

test('required fields are reported by name', () => {
  const r = validateContact({});
  assert.equal(r.ok, false);
  for (const f of ['first_name', 'last_name', 'email', 'subject', 'message']) assert.ok(r.errors[f], f);
});

test('email must look like an email', () => {
  assert.ok(validateContact({ ...good, email: 'nope' }).errors.email);
});

test('email may not hold address-list or header characters', () => {
  for (const e of ['a@example.com\r\nBcc: x@y.zz', 'a@example.com,b@example.com', '"a b"@example.com',
    'Ann <a@example.com>', 'a(c)@example.com']) {
    assert.ok(validateContact({ ...good, email: e }).errors.email, JSON.stringify(e));
  }
});

test('email is at most 254 characters', () => {
  const long = `${'a'.repeat(250)}@example.com`;
  assert.ok(validateContact({ ...good, email: long }).errors.email);
});

test('phone is optional but must have 10 digits when given, and is stored as digits', () => {
  assert.equal(validateContact({ ...good, phone: '(555) 010-0000' }).value.phone, '5550100000');
  assert.ok(validateContact({ ...good, phone: '12345' }).errors.phone);
});

test('message length is 10 to 2000 after trimming', () => {
  assert.ok(validateContact({ ...good, message: '   short   ' }).errors.message);
  assert.ok(validateContact({ ...good, message: 'x'.repeat(2001) }).errors.message);
  assert.equal(validateContact({ ...good, message: 'x'.repeat(2000) }).ok, true);
});

test('subject is at most 200 characters and may not contain line breaks', () => {
  assert.ok(validateContact({ ...good, subject: 'x'.repeat(201) }).errors.subject);
  assert.ok(validateContact({ ...good, subject: 'a\r\nBcc: x@y.z' }).errors.subject);
  assert.ok(validateContact({ ...good, subject: 'a\nBcc: x@y.z' }).errors.subject);
});

test('names and other one-line fields may not contain line breaks', () => {
  for (const f of ['first_name', 'last_name', 'title', 'company', 'city']) {
    assert.ok(validateContact({ ...good, [f]: 'a\r\nBcc: x@y.zz' }).errors[f], f);
  }
});

test('one-line fields have the same length limits as the old form', () => {
  assert.ok(validateContact({ ...good, first_name: 'x'.repeat(101) }).errors.first_name);
  assert.ok(validateContact({ ...good, last_name: 'x'.repeat(101) }).errors.last_name);
  assert.ok(validateContact({ ...good, title: 'x'.repeat(101) }).errors.title);
  assert.ok(validateContact({ ...good, company: 'x'.repeat(201) }).errors.company);
  assert.ok(validateContact({ ...good, city: 'x'.repeat(101) }).errors.city);
  assert.equal(validateContact({ ...good, company: 'x'.repeat(200) }).ok, true);
});

test('state, when given, is a two-letter code', () => {
  assert.equal(validateContact({ ...good, state: 'ca' }).value.state, 'CA');
  assert.ok(validateContact({ ...good, state: 'California' }).errors.state);
});

test('non-string values are treated as empty, not as a crash', () => {
  const r = validateContact({ ...good, phone: { a: 1 }, title: ['x'], email: 5 });
  assert.equal(r.ok, false);
  assert.ok(r.errors.email);
  assert.equal(validateContact({ ...good, phone: { a: 1 }, title: ['x'] }).value.phone, '');
});
