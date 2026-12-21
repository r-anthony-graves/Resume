import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { submitContact, validateContactFields, attachContactForm, FIELD_NAMES, MESSAGES, TIMEOUT_MS } from '../src/lib/contact-client.mjs';
import { validateContact } from '../../contact-service/validate.mjs';
import { makeContactForm, VALID } from './fake-dom.mjs';

// AbortSignal.timeout's timer does not hold the process open, so the timeout tests below would
// otherwise end the run early (every later test reported as cancelled). Keep it open until the end.
const keepAlive = setInterval(() => {}, 1000);
after(() => clearInterval(keepAlive));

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
  assert.deepEqual(Object.keys(seen.init).sort(), ['body', 'headers', 'method', 'signal']);
  assert.ok(seen.init.signal instanceof AbortSignal, 'a timeout signal is attached');
  assert.equal(seen.init.signal.aborted, false);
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

// ---- timeout ----

// A fetch that never answers on its own but obeys its abort signal, like the real one.
const hangingFetch = () => (url, init) => new Promise((_, reject) => {
  init.signal.addEventListener('abort', () => reject(init.signal.reason));
});

test('a request that takes too long is aborted and shows the fixed network message', async () => {
  const r = await submitContact(hangingFetch(), GOOD, { timeoutMs: 20 });
  assert.deepEqual(r, { ok: false, error: MESSAGES.network });
});

test('the default timeout is 20 seconds', async () => {
  assert.equal(TIMEOUT_MS, 20000);
  const real = AbortSignal.timeout;
  let asked;
  AbortSignal.timeout = (ms) => { asked = ms; return real.call(AbortSignal, ms); };
  try {
    await submitContact(reply(200, { ok: true }), GOOD);
  } finally {
    AbortSignal.timeout = real;
  }
  assert.equal(asked, 20000);
});

test('a reply whose body stalls past the timeout counts as a network failure', async () => {
  const stalled = (url, init) => Promise.resolve({
    status: 200, ok: true,
    json: () => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))),
  });
  const r = await submitContact(stalled, GOOD, { timeoutMs: 20 });
  assert.deepEqual(r, { ok: false, error: MESSAGES.network });
});

// ---- parity with the service: the client copy of the rules must not drift ----

const long = (n, ch = 'x') => ch.repeat(n);
const PARITY = [
  ['valid', GOOD],
  ['valid with all optional fields', { ...GOOD, phone: '(555) 555-5555', title: 'Dev', company: 'Co', city: 'Town', state: 'ca' }],
  ['nothing at all', {}],
  ['null body fields', { first_name: null, last_name: undefined, email: 5, subject: [], message: {} }],
  ...['first_name', 'last_name', 'email', 'subject', 'message'].map((f) => [`${f} empty`, { ...GOOD, [f]: '' }]),
  ...['first_name', 'last_name', 'email', 'subject', 'message'].map((f) => [`${f} whitespace only`, { ...GOOD, [f]: ' \t ' }]),
  ['message newlines only', { ...GOOD, message: '\n\n\n' }],
  ...[['first_name', 100], ['last_name', 100], ['title', 100], ['company', 200], ['city', 100]].flatMap(([f, max]) => [
    [`${f} at max ${max}`, { ...GOOD, [f]: long(max) }],
    [`${f} over max ${max}`, { ...GOOD, [f]: long(max + 1) }],
    [`${f} padded with spaces to over max (trim first)`, { ...GOOD, [f]: ' ' + long(max) + ' ' }],
    [`${f} with LF`, { ...GOOD, [f]: 'a\nb' }],
    [`${f} with CR`, { ...GOOD, [f]: 'a\rb' }],
    [`${f} with U+2028`, { ...GOOD, [f]: 'a\u2028b' }],
    [`${f} with U+2029`, { ...GOOD, [f]: 'a\u2029b' }],
    [`${f} with U+0085`, { ...GOOD, [f]: 'a\u0085b' }],
    [`${f} with NUL`, { ...GOOD, [f]: 'a\0b' }],
  ]),
  ['subject at 200', { ...GOOD, subject: long(200) }],
  ['subject at 201', { ...GOOD, subject: long(201) }],
  ['subject with LF', { ...GOOD, subject: 'a\nb' }],
  ['subject with U+2028', { ...GOOD, subject: 'a\u2028b' }],
  ['subject over 200 with LF', { ...GOOD, subject: long(201) + '\n' + 'a' }],
  ['message 9 chars', { ...GOOD, message: long(9) }],
  ['message 10 chars', { ...GOOD, message: long(10) }],
  ['message 9 chars padded with spaces (trim first)', { ...GOOD, message: '  ' + long(9) + '  ' }],
  ['message 2000 chars', { ...GOOD, message: long(2000) }],
  ['message 2001 chars', { ...GOOD, message: long(2001) }],
  ['message with newlines is fine', { ...GOOD, message: 'line one\nline two\r\nline three' }],
  ...['plain', 'a@b', 'a@b.c', 'a b@c.com', 'a@b .com', 'a,b@c.com', 'a@b.com,c@d.com', 'a;b@c.com', '<a>@c.com',
    'a@<c>.com', '"a"@c.com', 'a"b@c.com', 'a(b)@c.com', 'a[b]@c.com', 'a\\b@c.com', 'a:b@c.com', '@c.com', 'a@.com',
    'a@@c.com', 'a@b.co', 'A@B.COM', ' a@b.com ', 'a@b.com\n', 'a\nb@c.com', 'a@b\u2028.com',
  ].map((e) => [`email ${JSON.stringify(e)}`, { ...GOOD, email: e }]),
  ['email 254 long', { ...GOOD, email: long(242) + '@example.com' }],
  ['email 255 long', { ...GOOD, email: long(243) + '@example.com' }],
  ...['', '555-5555', '(555) 555-5555', '5555555555', '555.555.5555', '+1 555 555 5555', '123456789', '12345678901', 'abc', '(555) 555-555x'].map((ph) => [`phone ${JSON.stringify(ph)}`, { ...GOOD, phone: ph }]),
  ...['', 'CA', 'ca', ' ca ', 'C', 'CAL', 'California', '12', 'C1', 'é'].map((st) => [`state ${JSON.stringify(st)}`, { ...GOOD, state: st }]),
];

test('parity table is large enough to mean something', () => {
  assert.ok(PARITY.length >= 100, `only ${PARITY.length} cases`);
});

for (const [label, input] of PARITY) {
  test(`parity with contact-service/validate.mjs: ${label}`, () => {
    const server = validateContact(input);
    const serverErrors = server.ok ? {} : server.errors;
    // Same fields in error, and (the service words are copied exactly) the same wording.
    assert.deepEqual(validateContactFields(input), serverErrors);
  });
}

// ---- attachContactForm: the submit behavior, run against a tiny fake DOM and a fake fetch ----

const answer = (status, body) => async () => ({ status, ok: status < 300, json: async () => body });
const ticks = () => new Promise((r) => setImmediate(r));

function setup(fetchFn, values = VALID) {
  const dom = makeContactForm(values);
  const sent = [];
  const wrapped = async (url, init) => { sent.push({ url, init }); return fetchFn(url, init); };
  attachContactForm({ form: dom.form, button: dom.button, status: dom.status, fetchFn: wrapped });
  return { ...dom, sent };
}
const notes = (dom) => dom.form.children.flatMap((f) => f.children.filter((c) => c.className.includes('field-error')));

test('attach turns off the browser pop-ups and listens for submit', () => {
  const dom = makeContactForm(VALID);
  attachContactForm({ form: dom.form, button: dom.button, status: dom.status, fetchFn: answer(200, { ok: true }) });
  assert.equal(dom.form.noValidate, true);
  assert.equal(typeof dom.listeners.submit, 'function');
});

test('submit is intercepted so the page does not navigate', async () => {
  const t = setup(answer(200, { ok: true }));
  await t.submit();
  assert.equal(t.submit.prevented, 1);
});

test('a double submit sends one request; the button is disabled meanwhile', async () => {
  let release;
  const t = setup(() => new Promise((res) => { release = () => res({ status: 200, ok: true, json: async () => ({ ok: true }) }); }));
  const first = t.submit();
  assert.equal(t.button.disabled, true, 'disabled while sending');
  assert.equal(t.status.textContent, MESSAGES.sending);
  const second = t.submit(); // second click while the first is in flight
  await ticks();
  assert.equal(t.sent.length, 1);
  assert.equal(t.submit.prevented, 2, 'the second submit is still stopped from navigating');
  release(); await first; await second;
  assert.equal(t.button.disabled, false);
  assert.equal(t.form.getAttribute('aria-busy'), null);
});

test('after the first send finishes, a new submit sends again', async () => {
  const t = setup(answer(502, { ok: false }));
  await t.submit(); await t.submit();
  assert.equal(t.sent.length, 2);
});

test('the request carries the form values including the empty spam field', async () => {
  const t = setup(answer(200, { ok: true }), { ...VALID, state: 'CA' });
  await t.submit();
  assert.equal(t.sent[0].url, '/api/contact');
  assert.deepEqual(JSON.parse(t.sent[0].init.body), {
    first_name: 'Ada', last_name: 'Tester', email: 'ada@example.com', phone: '', title: '', company: '', city: '',
    state: 'CA', subject: 'Hello there', message: 'A made-up message of enough length.', website: '',
  });
});

test('success: the form is reset, the success text shows, the button is enabled again', async () => {
  const t = setup(answer(200, { ok: true }));
  await t.submit();
  assert.equal(t.form.resets, 1);
  assert.equal(t.inputs.first_name.value, '');
  assert.equal(t.status.textContent, MESSAGES.success);
  assert.match(t.status.className, /alert-success/);
  assert.equal(t.status.getAttribute('role'), 'status');
  assert.equal(t.button.disabled, false);
});

test('failures do not reset the form and leave the button enabled', async () => {
  const cases = [
    answer(400, { ok: false, errors: { email: 'Bad' } }), answer(429, { ok: false }), answer(502, { ok: false }),
    answer(403, { ok: false }), async () => { throw new TypeError('offline'); },
    async () => ({ status: 200, ok: true, json: async () => { throw new SyntaxError('x'); } }),
  ];
  for (const f of cases) {
    const t = setup(f);
    await t.submit();
    assert.equal(t.sent.length, 1);
    assert.equal(t.button.disabled, false);
    assert.equal(t.form.resets, 0);
    assert.equal(t.inputs.first_name.value, 'Ada', 'what the visitor typed is kept');
    assert.match(t.status.className, /alert-error/);
    assert.equal(t.status.getAttribute('role'), 'alert');
  }
});

test('400 field errors mark the right fields and focus the first one in form order', async () => {
  const t = setup(answer(400, { ok: false, errors: { message: 'Message is required', email: 'Please enter a valid email address' } }));
  await t.submit();
  for (const n of ['email', 'message']) {
    const input = t.inputs[n];
    assert.equal(input.getAttribute('aria-invalid'), 'true', n);
    assert.equal(input.getAttribute('aria-describedby'), `err_${n}`, n);
    assert.ok(input.closest('.field').classList.contains('has-error'), n);
  }
  for (const n of ['first_name', 'subject', 'phone']) {
    assert.equal(t.inputs[n].getAttribute('aria-invalid'), null, n);
    assert.ok(!t.inputs[n].closest('.field').classList.contains('has-error'), n);
  }
  assert.deepEqual(notes(t).map((n) => [n.id, n.textContent]).sort(),
    [['err_email', 'Please enter a valid email address'], ['err_message', 'Message is required']]);
  assert.equal(t.doc.focused, t.inputs.email, 'email comes before message in the form');
  assert.equal(t.status.textContent, MESSAGES.correct);
  assert.match(t.status.className, /alert-error/);
});

test('errors for names outside the field list are ignored', async () => {
  const t = setup(answer(400, { ok: false, errors: { email: 'Bad', evil: 'EVIL-TEXT', website: 'EVIL-WEBSITE' } }));
  await t.submit();
  assert.deepEqual(notes(t).map((n) => n.id), ['err_email']);
  assert.ok(!t.form.allText().includes('EVIL'));
  assert.equal(t.inputs.website.getAttribute('aria-invalid'), null);

  const t2 = setup(answer(400, { ok: false, errors: { evil: 'EVIL-TEXT' } }));
  await t2.submit();
  assert.equal(notes(t2).length, 0);
  assert.equal(t2.status.textContent, MESSAGES.fixErrors);
  assert.equal(t2.doc.focused, null);
});

test('a server error string is never shown, only the fixed text', async () => {
  const secret = 'SERVER-SECRET smtp.internal.example';
  const expected = [[429, MESSAGES.rateLimited], [502, MESSAGES.generic], [403, MESSAGES.refused], [500, MESSAGES.generic]];
  for (const [status, text] of expected) {
    const t = setup(answer(status, { ok: false, error: secret }));
    await t.submit();
    assert.equal(t.status.textContent, text, String(status));
    assert.ok(!t.status.allText().includes('SERVER-SECRET'));
    assert.ok(!t.form.allText().includes('SERVER-SECRET'));
  }
  const net = setup(async () => { throw new Error('SERVER-SECRET boom'); });
  await net.submit();
  assert.equal(net.status.textContent, MESSAGES.network);
});

test('server field text is placed as text, not parsed', async () => {
  const t = setup(answer(400, { ok: false, errors: { email: '<img src=x onerror=boom()>' } }));
  await t.submit();
  assert.equal(notes(t)[0].textContent, '<img src=x onerror=boom()>');
  assert.equal(notes(t)[0].children.length, 0);
});

test('invalid input is caught before sending: nothing is sent, fields are marked, first is focused', async () => {
  const t = setup(answer(200, { ok: true }), { ...VALID, email: 'nope', message: 'short' });
  await t.submit();
  assert.equal(t.sent.length, 0);
  assert.equal(t.inputs.email.getAttribute('aria-invalid'), 'true');
  assert.equal(t.inputs.message.getAttribute('aria-invalid'), 'true');
  assert.deepEqual(notes(t).map((n) => n.textContent),
    ['Please enter a valid email address', 'Message must be at least 10 characters long.']);
  assert.equal(t.doc.focused, t.inputs.email);
  assert.equal(t.button.disabled, false);
});

test('earlier errors are cleared on the next submit (notes, red border, aria attributes)', async () => {
  const t = setup(async () => ({ status: 200, ok: true, json: async () => ({ ok: true }) }), { ...VALID, email: 'nope' });
  await t.submit();
  assert.equal(notes(t).length, 1);
  t.inputs.email.value = 'ada@example.com';
  await t.submit();
  assert.equal(t.sent.length, 1);
  assert.equal(notes(t).length, 0);
  assert.equal(t.inputs.email.getAttribute('aria-invalid'), null);
  assert.equal(t.inputs.email.getAttribute('aria-describedby'), null);
  assert.ok(!t.inputs.email.closest('.field').classList.contains('has-error'));
});

test('a timed-out request shows the fixed network message and frees the button', async () => {
  // The page's fetch is wrapped so the request's signal is a short one; the rest is the real path.
  const dom = makeContactForm(VALID);
  const fast = (url, init) => hangingFetch()(url, { ...init, signal: AbortSignal.timeout(10) });
  attachContactForm({ form: dom.form, button: dom.button, status: dom.status, fetchFn: fast });
  await dom.submit();
  assert.equal(dom.status.textContent, MESSAGES.network);
  assert.equal(dom.button.disabled, false);
});

test('an error for a field the page does not have is skipped without breaking the others', async () => {
  const t = setup(answer(400, { ok: false, errors: { phone: 'Phone text', email: 'Email text' } }));
  const real = t.form.elements.namedItem;
  t.form.elements.namedItem = (n) => (n === 'phone' ? null : real(n));
  await t.submit();
  assert.deepEqual(notes(t).map((n) => n.id), ['err_email']);
  assert.ok(!t.form.allText().includes('Phone text'));
  assert.equal(t.button.disabled, false);
});

// ---- browsers without AbortSignal.timeout (before Chrome 103 / Safari 16) ----
async function withoutAbortTimeout(fn) {
  const real = AbortSignal.timeout;
  AbortSignal.timeout = undefined;
  try { return await fn(); } finally { AbortSignal.timeout = real; }
}

test('without AbortSignal.timeout the request still carries a signal and succeeds', async () => {
  let seen;
  const fetchFn = async (url, init) => {
    seen = init;
    return { status: 200, json: async () => ({ ok: true }) };
  };
  const r = await withoutAbortTimeout(() => submitContact(fetchFn, GOOD));
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(Object.keys(seen).sort(), ['body', 'headers', 'method', 'signal']);
  assert.ok(seen.signal instanceof AbortSignal);
});

test('without AbortSignal.timeout a request that takes too long is still cut off', async () => {
  const r = await withoutAbortTimeout(() => submitContact(hangingFetch(), GOOD, { timeoutMs: 20 }));
  assert.deepEqual(r, { ok: false, error: MESSAGES.network });
});

test('without AbortSignal.timeout a stalled body counts as a network failure', async () => {
  const stalled = (url, init) => Promise.resolve({
    status: 200,
    json: () => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))),
  });
  const r = await withoutAbortTimeout(() => submitContact(stalled, GOOD, { timeoutMs: 20 }));
  assert.deepEqual(r, { ok: false, error: MESSAGES.network });
});

test('the request goes to the endpoint given (contact service on another host)', async () => {
  let seen;
  const fake = async (url, init) => { seen = { url, init }; return { status: 200, ok: true, json: async () => ({ ok: true }) }; };
  const r = await submitContact(fake, GOOD, { endpoint: 'https://forms.example.net/api/contact' });
  assert.equal(r.ok, true);
  assert.equal(seen.url, 'https://forms.example.net/api/contact');
});
