// Runs api/contact.php under PHP's own web server and talks to it over HTTP, the way the contact
// page does. No real mail: PHP is pointed at a stand-in for sendmail that only saves what it is given.
// Needs `php` and `sh` on the PATH; without them (for example on Windows) every test here is skipped.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIELD_NAMES, validateContactFields } from '../js/contact-client.mjs';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const can = (cmd, args) => { try { return spawnSync(cmd, args, { stdio: 'ignore' }).status === 0; } catch { return false; } };
const skip = process.platform === 'win32' || !can('php', ['-v']) || !can('sh', ['-c', 'true'])
  ? 'needs php and sh' : false;

const GOOD = {
  first_name: 'Ada', last_name: 'Lovelace', email: 'Ada@Example.test', phone: '(555) 555-0142', title: 'Engineer',
  company: 'Analytical Engines', city: 'Long Beach', state: 'ca', subject: 'Hello there',
  message: 'This is a message that is long enough.', website: '',
};

let root; let php; let base; let origin; let phpLog = '';
const dataDir = () => join(root, 'contact-data');
const mailDir = () => join(root, 'mail');
const mails = () => (existsSync(mailDir()) ? readdirSync(mailDir()).filter((n) => n.endsWith('.eml')).sort() : [])
  .map((n) => parseMail(readFileSync(join(mailDir(), n), 'utf8'), readFileSync(join(mailDir(), n.replace('.eml', '.args')), 'utf8')));
const logLines = () => (existsSync(join(dataDir(), 'contacts.jsonl'))
  ? readFileSync(join(dataDir(), 'contacts.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

// Headers (unfolded, encoded words decoded) and the quoted-printable body as text.
function parseMail(raw, args) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/);
  const headers = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
  }
  const decodeWords = (s) => {
    const words = [...s.matchAll(/=\?UTF-8\?B\?([^?]*)\?=\s*/g)];
    return words.length ? Buffer.concat(words.map((m) => Buffer.from(m[1], 'base64'))).toString('utf8') : s;
  };
  const qp = rest.join('\n\n').replace(/=\r?\n/g, '').replace(/\r\n/g, '\n');
  const bytes = [];
  for (let i = 0; i < qp.length; i++) {
    if (qp[i] === '=' && /^[0-9A-F]{2}$/.test(qp.slice(i + 1, i + 3))) { bytes.push(parseInt(qp.slice(i + 1, i + 3), 16)); i += 2; } else bytes.push(qp.charCodeAt(i));
  }
  return { headers, subject: decodeWords(headers.subject || ''), rawSubject: headers.subject || '', body: Buffer.from(bytes).toString('utf8'), args: args.trim(), raw };
}

const freePort = () => new Promise((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
});

const post = (body, headers = {}) => fetch(base, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin, ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

before(async () => {
  if (skip) return;
  root = mkdtempSync(join(tmpdir(), 'contact-php-'));
  // Same layout as on the web host: <root>/site is the web root, contact-data/ ends up beside it.
  cpSync(join(SITE, 'api'), join(root, 'site', 'api'), { recursive: true });
  mkdirSync(mailDir());
  const sendmail = join(root, 'fake-sendmail.sh');
  writeFileSync(sendmail, [
    '#!/bin/sh',
    `dir='${mailDir()}'`,
    '[ -f "$dir/refuse" ] && { cat > /dev/null; exit 1; }',
    'name="$dir/$(date +%s%N)-$$"',
    'printf "%s\\n" "$*" > "$name.args"',
    'cat > "$name.eml"',
  ].join('\n') + '\n');
  chmodSync(sendmail, 0o755);
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  base = `${origin}/api/contact.php`;
  php = spawn('php', ['-d', `sendmail_path=sh ${sendmail}`, '-d', 'display_errors=0', '-d', 'log_errors=1',
    '-S', `127.0.0.1:${port}`, '-t', join(root, 'site')], { stdio: ['ignore', 'ignore', 'pipe'] });
  php.stderr.on('data', (d) => { phpLog += d; });
  for (let i = 0; i < 100; i++) {
    try { await fetch(base); return; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  throw new Error('php -S did not start');
});

after(() => {
  if (php) php.kill();
  if (root) rmSync(root, { recursive: true, force: true });
});

// Every test starts with an empty mailbox, log and rate limit, and the default settings.
beforeEach(() => {
  if (skip) return;
  rmSync(mailDir(), { recursive: true, force: true });
  mkdirSync(mailDir());
  rmSync(dataDir(), { recursive: true, force: true });
  rmSync(join(root, 'site', 'api', 'contact-config.php'), { force: true });
});

test('a valid message is mailed once, with the visitor as Reply-To, and kept in the log', { skip }, async () => {
  const res = await post(GOOD);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.match(res.headers.get('content-type'), /^application\/json/);
  assert.equal(res.headers.get('cache-control'), 'no-store');

  const sent = mails();
  assert.equal(sent.length, 1);
  const m = sent[0];
  assert.equal(m.headers.to, 'r_anthony@raygraves.com');
  assert.equal(m.headers.from, 'r_anthony@raygraves.com');
  assert.equal(m.headers['reply-to'], 'ada@example.test');
  assert.equal(m.subject, 'Contact Form: Hello there');
  assert.match(m.headers['content-type'], /text\/plain; charset=UTF-8/);
  assert.equal(m.args, '-fr_anthony@raygraves.com', 'the envelope sender is the site address');
  assert.equal(m.body.trim(), [
    'New contact form submission:', '', 'From: Ada Lovelace', 'Email: ada@example.test', 'Phone: 5555550142',
    'Title: Engineer', 'Company: Analytical Engines', 'Location: Long Beach CA', '', 'Message:',
    'This is a message that is long enough.', '', 'Sent via: Portfolio Contact Form',
  ].join('\n'));

  const log = logLines();
  assert.equal(log.length, 1);
  assert.equal(log[0].mailed, true);
  assert.equal(log[0].email, 'ada@example.test');
  assert.equal(log[0].state, 'CA');
  assert.ok(!Number.isNaN(Date.parse(log[0].at)));
  assert.ok(!('website' in log[0]));
});

test('the log and rate file sit outside the web root, private, with a deny rule beside them', { skip }, async () => {
  await post(GOOD);
  assert.ok(existsSync(join(root, 'contact-data', 'contacts.jsonl')), 'beside site/, not inside it');
  assert.ok(!existsSync(join(root, 'site', 'contact-data')));
  for (const name of ['contacts.jsonl', 'rate.json']) {
    assert.equal(statSync(join(dataDir(), name)).mode & 0o777, 0o600, name);
  }
  assert.equal(statSync(dataDir()).mode & 0o777, 0o700);
  assert.match(readFileSync(join(dataDir(), '.htaccess'), 'utf8'), /Require all denied/);
  assert.ok(!readFileSync(join(dataDir(), 'rate.json'), 'utf8').includes('127.0.0.1'), 'addresses are stored hashed');
});

test('optional fields left empty read "Not provided"', { skip }, async () => {
  await post({ ...GOOD, phone: '', title: '', company: '', city: '', state: '' });
  const { body } = mails()[0];
  for (const label of ['Phone', 'Title', 'Company', 'Location']) assert.ok(body.includes(`${label}: Not provided`), label);
});

test('only POST is accepted', { skip }, async () => {
  for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS']) {
    const res = await fetch(base, { method, headers: { origin } });
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get('allow'), 'POST');
    assert.deepEqual(await res.json(), { ok: false });
  }
  assert.equal(mails().length, 0);
});

test('a request that does not come from a page of this site is refused', { skip }, async () => {
  const send = (headers) => fetch(base, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(GOOD) });
  assert.equal((await send({ origin: 'https://evil.example.net' })).status, 403, 'another site');
  assert.equal((await send({ origin: 'null' })).status, 403, 'a sandboxed page');
  assert.equal((await send({})).status, 403, 'no Origin and no Referer');
  assert.equal((await send({ origin: `http://127.0.0.1.evil.example:${new URL(origin).port}` })).status, 403, 'look-alike host');
  assert.equal((await send({ referer: 'https://evil.example.net/resume/contact/' })).status, 403, 'Referer from another site');
  assert.equal(mails().length, 0);
  assert.equal(logLines().length, 0);
  assert.equal((await send({ referer: `${origin}/resume/contact/` })).status, 200, 'an old browser that sends only Referer');
});

test('the body has to be JSON holding one object, and not too large', { skip }, async () => {
  const fresh = () => rmSync(dataDir(), { recursive: true, force: true });
  assert.equal((await post(JSON.stringify(GOOD), { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post(new URLSearchParams(GOOD).toString(), { 'content-type': 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal((await post(JSON.stringify(GOOD), { 'content-type': 'application/json; charset=utf-8' })).status, 200);
  for (const bad of ['{not json', '[1,2]', '"text"', '42', 'null', '']) {
    fresh();
    assert.equal((await post(bad)).status, 400, bad);
  }
  fresh();
  assert.equal((await post({ ...GOOD, message: 'x'.repeat(11_000) })).status, 413);
  assert.equal(mails().length, 1);
});

test('the spam trap: a filled hidden field gets a friendly answer and nothing else', { skip }, async () => {
  for (const website of ['http://spam.example', 5, true, { a: 1 }]) {
    rmSync(dataDir(), { recursive: true, force: true });
    const res = await post({ ...GOOD, website });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  }
  assert.equal(mails().length, 0);
  assert.equal(logLines().length, 0);
  assert.equal((await post({ ...GOOD, website: '   ' })).status, 200);
  assert.equal(mails().length, 1, 'only spaces in the hidden field is a real visitor');
});

test('wrong fields come back by name, in the words the page itself uses', { skip }, async () => {
  const cases = [
    {},
    { ...GOOD, first_name: '', last_name: '   ' },
    { ...GOOD, email: 'not-an-email' },
    { ...GOOD, email: 'a@b.c' },
    { ...GOOD, email: 'two@example.test, other@example.test' },
    { ...GOOD, email: '"x"@example.test' },
    { ...GOOD, email: `${'a'.repeat(250)}@example.test` },
    { ...GOOD, phone: '555-12' },
    { ...GOOD, phone: '+1 (555) 555-0142' },
    { ...GOOD, state: 'California' },
    { ...GOOD, state: 'c1' },
    { ...GOOD, subject: '' },
    { ...GOOD, subject: 's'.repeat(201) },
    { ...GOOD, subject: 'two\nlines' },
    { ...GOOD, subject: 'sneaky\r\nBcc: other@example.test' },
    { ...GOOD, message: 'short' },
    { ...GOOD, message: 'm'.repeat(2001) },
    { ...GOOD, first_name: 'n'.repeat(101), title: 't'.repeat(101), company: 'c'.repeat(201), city: 'c'.repeat(101) },
    { ...GOOD, first_name: 'Ada\nBcc: x@example.test', city: 'Long\u2028Beach', company: 'A\u0000B' },
    { ...GOOD, first_name: 42, last_name: null, email: ['a@example.test'], message: { text: 'long enough text here' } },
    { ...GOOD, first_name: '\u{1F600}'.repeat(51) },
  ];
  for (const fields of cases) {
    rmSync(dataDir(), { recursive: true, force: true });
    const expected = validateContactFields(fields);
    assert.ok(Object.keys(expected).length > 0, `a case that the page accepts: ${JSON.stringify(fields).slice(0, 80)}`);
    const res = await post(fields);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { ok: false, errors: expected }, JSON.stringify(fields).slice(0, 80));
  }
  assert.equal(mails().length, 0);
  assert.equal(logLines().length, 0);
});

test('what the page accepts, this accepts too (limits counted the same way)', { skip }, async () => {
  const cases = [
    { ...GOOD, first_name: 'n'.repeat(100), subject: 's'.repeat(200), message: 'm'.repeat(2000) },
    { ...GOOD, first_name: '\u{1F600}'.repeat(50), message: '1234567890' },
    { ...GOOD, first_name: '\u00a0 Ada \u3000', email: '  ADA@EXAMPLE.TEST  ', phone: '555.555.0142' },
    { ...GOOD, message: 'line one\nline two\r\nline three' },
  ];
  for (const fields of cases) {
    rmSync(dataDir(), { recursive: true, force: true });
    assert.deepEqual(validateContactFields(fields), {});
    assert.equal((await post(fields)).status, 200, JSON.stringify(fields).slice(0, 80));
  }
  const log = logLines();
  assert.equal(log[0].first_name, 'Ada');
  assert.equal(log[0].email, 'ada@example.test');
  assert.equal(log[0].phone, '5555550142');
  assert.ok(mails().at(-1).body.includes('line one\nline two\nline three'));
});

test('every field the page sends is read, and nothing else is kept', { skip }, async () => {
  await post({ ...GOOD, extra: 'ignored', admin: true });
  assert.deepEqual(Object.keys(logLines()[0]).sort(), ['at', 'mailed', ...FIELD_NAMES].sort());
});

test('names, subject and message in any language arrive intact', { skip }, async () => {
  const subject = `Grüße aus Köln — ${'日本語のテキスト'.repeat(6)} 😀`;
  const res = await post({ ...GOOD, first_name: 'Zoë', last_name: 'Nuñez', subject, message: 'Ça va très bien, merci. 你好，世界。' });
  assert.equal(res.status, 200);
  const m = mails()[0];
  assert.equal(m.subject, `Contact Form: ${subject}`);
  assert.ok(!/[^\x20-\x7E]/.test(m.rawSubject), 'the header itself is plain ASCII');
  for (const line of m.raw.split(/\r?\n/)) assert.ok(line.length <= 78, `a line of ${line.length} characters`);
  assert.ok(m.body.includes('From: Zoë Nuñez'));
  assert.ok(m.body.includes('Ça va très bien, merci. 你好，世界。'));
  assert.equal(logLines()[0].subject, subject);
});

test('an address with characters outside ASCII is kept in the text but not used as a header', { skip }, async () => {
  assert.equal((await post({ ...GOOD, email: 'zoë@example.test' })).status, 200);
  const m = mails()[0];
  assert.equal(m.headers['reply-to'], undefined);
  assert.ok(m.body.includes('Email: zoë@example.test'));
});

test('when the mail system refuses, the visitor is told and the message is still kept', { skip }, async () => {
  writeFileSync(join(mailDir(), 'refuse'), '');
  const res = await post(GOOD);
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { ok: false, error: 'Could not send the message. Please try again later.' });
  const log = logLines();
  assert.equal(log.length, 1);
  assert.equal(log[0].mailed, false);
  assert.equal(log[0].subject, 'Hello there');
  assert.match(phpLog, /contact: mail refused/);
  assert.ok(!phpLog.includes('ada@example.test'), 'no visitor details in the server log');
});

test('the sixth message in an hour from one address is turned away', { skip }, async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post(GOOD)).status, 200);
  const res = await post(GOOD);
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { ok: false, error: 'Too many messages. Please try again later.' });
  assert.equal(mails().length, 5);
  assert.equal(logLines().length, 5);
});

test('the hour is counted per message: old ones stop counting', { skip }, async () => {
  for (let i = 0; i < 5; i++) await post(GOOD);
  const file = join(dataDir(), 'rate.json');
  const hits = JSON.parse(readFileSync(file, 'utf8'));
  const [key] = Object.keys(hits);
  hits[key][0] -= 3601;
  hits.gone = [hits[key][0]];
  writeFileSync(file, JSON.stringify(hits));
  assert.equal((await post(GOOD)).status, 200, 'one slot is free again');
  assert.equal((await post(GOOD)).status, 429);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))), [key], 'addresses with nothing recent are forgotten');
});

test('a damaged rate file does not stop messages', { skip }, async () => {
  mkdirSync(dataDir(), { recursive: true });
  writeFileSync(join(dataDir(), 'rate.json'), '{broken');
  assert.equal((await post(GOOD)).status, 200);
  assert.equal(mails().length, 1);
});

test('contact-config.php sets where mail goes and comes from; a bad value falls back', { skip }, async () => {
  const config = join(root, 'site', 'api', 'contact-config.php');
  writeFileSync(config, "<?php\nreturn ['mail_to' => 'owner@example.test', 'mail_from' => 'form@example.test'];\n");
  await post(GOOD);
  let m = mails().at(-1);
  assert.equal(m.headers.to, 'owner@example.test');
  assert.equal(m.headers.from, 'form@example.test');
  assert.equal(m.args, '-fform@example.test');

  writeFileSync(config, "<?php\nreturn ['mail_to' => \"a@example.test\\nBcc: b@example.test\", 'mail_from' => 'x -oQ/tmp'];\n");
  await post(GOOD);
  m = mails().at(-1);
  assert.equal(m.headers.to, 'r_anthony@raygraves.com');
  assert.equal(m.args, '-fr_anthony@raygraves.com');

  writeFileSync(config, "<?php\nreturn ['mail_to' => \"owner@example.test\\n\", 'mail_from' => 42];\n");
  await post(GOOD);
  m = mails().at(-1);
  assert.equal(m.headers.to, 'r_anthony@raygraves.com', 'a trailing line break is not a plain address either');
  assert.equal(m.headers.from, 'r_anthony@raygraves.com');

  const direct = await fetch(`${origin}/api/contact-config.php`);
  assert.equal(await direct.text(), '', 'opened directly, the settings file shows nothing');
});

test('replies never carry PHP warnings or paths', { skip }, async () => {
  mkdirSync(dataDir(), { recursive: true });
  chmodSync(dataDir(), 0o500);
  try {
    const res = await post(GOOD);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { ok: true }, 'mail still goes out when the log cannot be written');
    assert.ok(!text.includes(root));
  } finally { chmodSync(dataDir(), 0o700); }
});
