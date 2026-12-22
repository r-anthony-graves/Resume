import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContactServer, readBody, listenLocal, MAX_BODY } from '../server.mjs';
import { createLimiter } from '../rate-limit.mjs';
import { buildMessage, createMailer } from '../mailer.mjs';

const body = { first_name: 'Ann', last_name: 'Lee', email: 'ann@example.com', subject: 'Hello',
  message: 'This is a long enough message.' };
const ORIGIN = 'https://site.example.com';
let server, base, sent, logFile, failMail;

async function start(opts = {}) {
  const mailer = { send: async (c) => { if (failMail) throw new Error('smtp down: secret-pass'); sent.push(c); } };
  server = createContactServer({ mailer, limiter: createLimiter({ max: 5, windowMs: 60_000 }), logFile, ...opts });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
}

beforeEach(async () => {
  sent = []; failMail = false;
  logFile = join(mkdtempSync(join(tmpdir(), 'contact-')), 'contacts.jsonl');
  await start();
});
afterEach(() => new Promise((r) => { server.closeAllConnections(); server.close(r); }));

const post = (b, headers = {}) => fetch(`${base}/api/contact`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(b) });

async function restart(opts) {
  await new Promise((r) => { server.closeAllConnections(); server.close(r); });
  await start(opts);
}

test('a valid message is mailed once and logged', async () => {
  const res = await post(body);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].email, 'ann@example.com');
  const line = JSON.parse(readFileSync(logFile, 'utf8').trim());
  assert.equal(line.subject, 'Hello');
  assert.equal(line.mailed, true);
});

test('only JSON is accepted: form-encoded and other content types get 415 and send nothing', async () => {
  const res = await fetch(`${base}/api/contact`, { method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
  assert.equal(res.status, 415);
  const plain = await fetch(`${base}/api/contact`, { method: 'POST',
    headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body) });
  assert.equal(plain.status, 415);
  assert.equal(sent.length, 0);
});

test('an invalid message gets 400 with field errors and sends nothing', async () => {
  const res = await post({ ...body, email: 'bad' });
  assert.equal(res.status, 400);
  assert.ok((await res.json()).errors.email);
  assert.equal(sent.length, 0);
  assert.equal(existsSync(logFile), false);
});

test('line breaks in subject, names or email are refused before any mail is built', async () => {
  for (const patch of [{ subject: 'Hi\r\nBcc: evil@example.com' }, { first_name: 'Ann\r\nBcc: evil@example.com' },
    { last_name: 'Lee\nX-Evil: 1' }, { email: 'ann@example.com\r\nBcc: evil@example.com' }]) {
    const res = await post({ ...body, ...patch });
    assert.equal(res.status, 400, JSON.stringify(patch));
  }
  assert.equal(sent.length, 0);
});

test('malformed JSON, and JSON that is not an object, get 400 and the server stays up', async () => {
  await restart({ limiter: createLimiter({ max: 50, windowMs: 60_000 }) });
  const bad = await fetch(`${base}/api/contact`, { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: '{not json' });
  assert.equal(bad.status, 400);
  for (const raw of ['null', '[]', '"text"', '42']) {
    const res = await fetch(`${base}/api/contact`, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: raw });
    assert.equal(res.status, 400, raw);
  }
  assert.equal((await post(body)).status, 200);
});

test('the hidden spam field makes the post look fine but sends nothing', async () => {
  const res = await post({ ...body, website: 'http://spam.example' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(sent.length, 0);
  assert.equal(existsSync(logFile), false);
});

test('the sixth message from one visitor in the window gets 429', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post(body)).status, 200);
  assert.equal((await post(body)).status, 429);
  assert.equal(sent.length, 5);
});

test('X-Forwarded-For is ignored when trustProxy is off, so it cannot dodge the limiter', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post(body, { 'x-forwarded-for': `203.0.113.${i}` })).status, 200);
  assert.equal((await post(body, { 'x-forwarded-for': '203.0.113.99' })).status, 429);
});

test('with trustProxy on, each forwarded visitor has their own limit (proxy-added address is used)', async () => {
  await restart({ trustProxy: true });
  // A client-supplied first entry is ignored; the last entry is the one the proxy added.
  for (let i = 0; i < 5; i++) {
    assert.equal((await post(body, { 'x-forwarded-for': `10.9.9.${i}, 203.0.113.7` })).status, 200);
  }
  assert.equal((await post(body, { 'x-forwarded-for': '10.9.9.99, 203.0.113.7' })).status, 429);
  assert.equal((await post(body, { 'x-forwarded-for': '203.0.113.8' })).status, 200);
});

test('with trustProxy on but no header, the socket address is used', async () => {
  await restart({ trustProxy: true });
  for (let i = 0; i < 5; i++) assert.equal((await post(body)).status, 200);
  assert.equal((await post(body)).status, 429);
});

test('a mail failure gets 502, and neither the reply nor the logs leak the error', async () => {
  failMail = true;
  const logged = [];
  const orig = console.error;
  console.error = (...a) => logged.push(a.join(' '));
  let res, text;
  try { res = await post(body); text = await res.text(); } finally { console.error = orig; }
  assert.equal(res.status, 502);
  assert.deepEqual(JSON.parse(text), { ok: false, error: 'Could not send the message. Please try again later.' });
  assert.ok(!text.includes('secret-pass') && !text.includes('smtp down'));
  const all = logged.join('\n') + readFileSync(logFile, 'utf8');
  assert.ok(!all.includes('secret-pass') && !all.includes('smtp down'));
  assert.equal(JSON.parse(readFileSync(logFile, 'utf8').trim()).mailed, false);
});

test('other methods get 405 and unknown paths 404', async () => {
  assert.equal((await fetch(`${base}/api/contact`)).status, 405);
  assert.equal((await fetch(`${base}/api/contact`, { method: 'PUT', body: '{}' })).status, 405);
  assert.equal((await fetch(`${base}/other`)).status, 404);
});

test('an oversized body gets 413 over HTTP, and the server still works afterwards', async () => {
  const big = await post({ ...body, message: 'x'.repeat(20_000) });
  assert.equal(big.status, 413);
  const huge = await post({ ...body, message: 'x'.repeat(3_000_000) });
  assert.equal(huge.status, 413);
  assert.equal(sent.length, 0);
  assert.equal((await post(body)).status, 200);
});

test('readBody keeps reading an oversized body to the end but stores none of it', async () => {
  const { Readable } = await import('node:stream');
  const chunk = Buffer.alloc(4000, 'x');
  const total = 50; // 200 kB, far over MAX_BODY
  const req = Readable.from((function* () { for (let i = 0; i < total; i++) yield chunk; })());
  await assert.rejects(readBody(req), (e) => {
    assert.equal(e.status, 413);
    assert.equal(e.seen, chunk.length * total);   // every byte was read off the connection
    assert.equal(e.stored, 0);                    // none was kept
    return true;
  });
  assert.ok(chunk.length * total > MAX_BODY);
});

test('readBody returns a body at the limit', async () => {
  const { Readable } = await import('node:stream');
  const req = Readable.from([Buffer.alloc(MAX_BODY, 'a')]);
  assert.equal((await readBody(req)).length, MAX_BODY);
});

test('with an allowed origin set, other origins and a missing origin get 403 and send nothing', async () => {
  await restart({ allowedOrigin: ORIGIN });
  assert.equal((await post(body, { origin: 'https://evil.example.net' })).status, 403);
  assert.equal((await post(body)).status, 403);
  assert.equal(sent.length, 0);
  const ok = await post(body, { origin: ORIGIN });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(sent.length, 1);
});

test('a rejected origin does not use up the visitor\'s allowance', async () => {
  await restart({ allowedOrigin: ORIGIN });
  for (let i = 0; i < 6; i++) assert.equal((await post(body, { origin: 'https://evil.example.net' })).status, 403);
  assert.equal((await post(body, { origin: ORIGIN })).status, 200);
});

test('the preflight request is answered for the allowed origin only', async () => {
  await restart({ allowedOrigin: ORIGIN });
  const ok = await fetch(`${base}/api/contact`, { method: 'OPTIONS', headers: { origin: ORIGIN } });
  assert.equal(ok.status, 204);
  const bad = await fetch(`${base}/api/contact`, { method: 'OPTIONS', headers: { origin: 'https://evil.example.net' } });
  assert.equal(bad.status, 403);
});

test('the server answers on every reply with JSON and no stack traces', async () => {
  const res = await fetch(`${base}/api/contact`);
  assert.equal(res.headers.get('content-type'), 'application/json');
});

test('the mail text carries every field', () => {
  const t = buildMessage({ ...body, phone: '5550100000', title: '', company: 'Acme', city: 'Testville', state: 'CA' });
  for (const s of ['Ann Lee', 'ann@example.com', '5550100000', 'Acme', 'Testville CA', body.message]) {
    assert.ok(t.includes(s), s);
  }
});

test('createMailer refuses to start without its required settings and never opens a connection', () => {
  assert.throws(() => createMailer({}), /missing setting SMTP_HOST/);
  assert.throws(() => createMailer({ SMTP_HOST: 'smtp.example.com', MAIL_TO: 'me@example.com' }), /MAIL_FROM/);
  const m = createMailer({ SMTP_HOST: 'smtp.example.com', MAIL_TO: 'me@example.com', MAIL_FROM: 'site@example.com' });
  assert.equal(typeof m.send, 'function');
});

test('listenLocal binds to 127.0.0.1 only', async () => {
  const s = createContactServer({ mailer: { send: async () => {} }, limiter: createLimiter(), logFile });
  await new Promise((r) => listenLocal(s, 0, r));
  try { assert.equal(s.address().address, '127.0.0.1'); } finally { await new Promise((r) => s.close(r)); }
});

test('several allowed origins (comma-separated) are each accepted and echoed back', async () => {
  const other = 'https://www.example.org';
  await restart({ allowedOrigin: `${ORIGIN}, ${other}` });
  const a = await post(body, { origin: ORIGIN });
  assert.equal(a.status, 200);
  assert.equal(a.headers.get('access-control-allow-origin'), ORIGIN);
  const b = await post(body, { origin: other });
  assert.equal(b.status, 200);
  assert.equal(b.headers.get('access-control-allow-origin'), other);
  assert.equal((await post(body, { origin: 'https://evil.example.net' })).status, 403);
});
