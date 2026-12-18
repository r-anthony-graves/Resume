import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMailer, transportOptions, buildMessage } from '../mailer.mjs';

const env = { SMTP_HOST: 'smtp.example.com', MAIL_TO: 'owner@example.com', MAIL_FROM: 'site@example.com' };
const contact = { first_name: 'Ann', last_name: 'Lee', email: 'ann@example.com', phone: '', title: '', company: '',
  city: '', state: '', subject: 'Hello', message: 'This is a long enough message.' };

test('send hands nodemailer the right addresses, subject and plain text only', async () => {
  const calls = [];
  const mailer = createMailer(env, { transport: { sendMail: async (m) => { calls.push(m); } } });
  await mailer.send(contact);
  assert.equal(calls.length, 1);
  const m = calls[0];
  assert.equal(m.to, 'owner@example.com');            // MAIL_TO
  assert.equal(m.from, 'site@example.com');           // MAIL_FROM
  assert.equal(m.replyTo, 'ann@example.com');         // the visitor, so a reply goes to them
  assert.equal(m.subject, 'Contact Form: Hello');
  assert.equal(m.text, buildMessage(contact));
  assert.ok(!('html' in m), 'no html part');
});

test('the visitor can never choose the recipient or sender', async () => {
  const calls = [];
  const mailer = createMailer(env, { transport: { sendMail: async (m) => { calls.push(m); } } });
  await mailer.send({ ...contact, to: 'evil@example.net', from: 'evil@example.net' });
  assert.equal(calls[0].to, 'owner@example.com');
  assert.equal(calls[0].from, 'site@example.com');
});

test('TLS is required when a login is set and the connection is not already secure', () => {
  const login = { ...env, SMTP_USER: 'user@example.com', SMTP_PASS: 'not-a-real-password' };
  assert.equal(transportOptions(login).requireTLS, true);
  assert.equal(transportOptions({ ...login, SMTP_SECURE: '0' }).requireTLS, true);
  assert.equal(transportOptions({ ...login, SMTP_SECURE: '1' }).requireTLS, false);
  assert.equal(transportOptions(env).requireTLS, false);          // no login, nothing to protect
});

test('the connection settings come from the environment', () => {
  const o = transportOptions({ ...env, SMTP_PORT: '2525', SMTP_SECURE: '1', SMTP_USER: 'u', SMTP_PASS: 'p' });
  assert.equal(o.host, 'smtp.example.com');
  assert.equal(o.port, 2525);
  assert.equal(o.secure, true);
  assert.deepEqual(o.auth, { user: 'u', pass: 'p' });
  assert.equal(transportOptions(env).port, 587);
  assert.equal(transportOptions(env).auth, undefined);
});
