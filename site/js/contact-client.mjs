// Browser-side helpers for the contact form. No DOM here, so everything can be tested with a fake fetch.
// What these talk to is api/contact.php on the same host as the pages (POST, JSON in, JSON out).
// The contact page names it in the form's action; it only accepts requests from this site's own pages.

export const FIELD_NAMES = Object.freeze([
  'first_name', 'last_name', 'email', 'phone', 'title', 'company', 'city', 'state', 'subject', 'message',
]);

// Fixed messages. Server text is never shown to the visitor (it could carry internals).
export const MESSAGES = Object.freeze({
  network: 'Could not reach the server. Please try again later.',
  rateLimited: 'Too many messages have been sent from your connection. Please try again later.',
  refused: 'Your message could not be sent from this page. Please email me directly instead.',
  generic: 'Could not send the message. Please try again later.',
  fixErrors: 'Please check the fields marked below and try again.',
  sending: 'Sending...',
  success: 'Message sent successfully! Thank you for contacting me. I will get back to you soon.',
  correct: 'Please correct the fields marked below.',
});

export const TIMEOUT_MS = 20_000;
export const DEFAULT_ENDPOINT = '/api/contact.php';

const isText = (v) => typeof v === 'string' && v !== '';

// Sends the fields as JSON. Never throws; resolves { ok: true } or { ok: false, errors } or { ok: false, error }.
// The request is cut off after timeoutMs (default 20 s) and counts as a network failure.
export async function submitContact(fetchFn, fields, { timeoutMs = TIMEOUT_MS, endpoint = DEFAULT_ENDPOINT } = {}) {
  // AbortSignal.timeout is missing in older browsers (before Chrome 103 / Safari 16): fall back to a
  // controller and a timer, cleared when the whole exchange (including reading the body) is over.
  let timer = null;
  let signal;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    signal = AbortSignal.timeout(timeoutMs);
  } else {
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
    signal = controller.signal;
  }
  try {
    return await exchange(fetchFn, fields, signal, endpoint);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function exchange(fetchFn, fields, signal, endpoint) {
  let res;
  try {
    res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
      signal,
    });
  } catch {
    return { ok: false, error: MESSAGES.network };
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    // The body stalled until the timeout: same as no answer. Otherwise it was not JSON
    // (proxy error page, empty body): fall through to the status.
    if (signal.aborted) return { ok: false, error: MESSAGES.network };
    data = null;
  }
  const body = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (res.status === 200 && body.ok === true) return { ok: true };

  if (res.status === 400 && body.errors && typeof body.errors === 'object' && !Array.isArray(body.errors)) {
    const errors = {};
    for (const name of FIELD_NAMES) {
      if (Object.hasOwn(body.errors, name) && isText(body.errors[name])) errors[name] = body.errors[name];
    }
    if (Object.keys(errors).length) return { ok: false, errors };
    return { ok: false, error: MESSAGES.fixErrors };
  }
  if (res.status === 429) return { ok: false, error: MESSAGES.rateLimited };
  if (res.status === 403) return { ok: false, error: MESSAGES.refused };
  return { ok: false, error: MESSAGES.generic };
}

// ---- Validation before sending. api/contact.php has the same rules, limits and wording
// (tests/contact-api.test.mjs compares the two); it stays the authority and re-checks everything. ----
const EMAIL = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\]{2,}$/;
const LINE_BREAK = /[\r\n\u0085\u2028\u2029\0]/;
const ONE_LINE = { first_name: 100, last_name: 100, title: 100, company: 200, city: 100 };
const s = (v) => (typeof v === 'string' ? v.trim() : '');

export function validateContactFields(fields = {}) {
  const errors = {};
  const v = {};
  for (const name of FIELD_NAMES) v[name] = s(fields[name]);
  v.email = v.email.toLowerCase();
  v.state = v.state.toUpperCase();

  if (!v.first_name) errors.first_name = 'First name is required';
  if (!v.last_name) errors.last_name = 'Last name is required';
  for (const [f, max] of Object.entries(ONE_LINE)) {
    if (errors[f]) continue;
    if (LINE_BREAK.test(v[f])) errors[f] = 'This field must be one line';
    else if (v[f].length > max) errors[f] = `This field cannot exceed ${max} characters`;
  }
  if (!v.email) errors.email = 'Email is required';
  else if (v.email.length > 254 || !EMAIL.test(v.email) || LINE_BREAK.test(v.email)) {
    errors.email = 'Please enter a valid email address';
  }
  if (v.phone && v.phone.replace(/\D/g, '').length !== 10) errors.phone = 'Please enter a valid 10-digit phone number.';
  if (v.state && !/^[A-Z]{2}$/.test(v.state)) errors.state = 'Use the two-letter state code';
  if (!v.subject) errors.subject = 'Subject is required';
  else if (v.subject.length > 200) errors.subject = 'Subject cannot exceed 200 characters';
  else if (LINE_BREAK.test(v.subject)) errors.subject = 'Subject must be one line';
  if (!v.message) errors.message = 'Message is required';
  else if (v.message.length < 10) errors.message = 'Message must be at least 10 characters long.';
  else if (v.message.length > 2000) errors.message = 'Message cannot exceed 2000 characters.';
  return errors;
}

// ---- Form behavior. The page script only calls this; it is kept here so it can be tested with a fake DOM. ----

// Wires the submit handler. form: the <form>; button: its submit button; status: the message area;
// fetchFn: the browser's fetch. Messages are always written with textContent, never parsed as HTML.
export function attachContactForm({ form, button, status, fetchFn, endpoint = DEFAULT_ENDPOINT }) {
  if (!form || !button || !status) return null;
  // Our own messages replace the browser's pop-ups; api/contact.php re-checks everything anyway.
  form.noValidate = true;
  let sending = false;
  let notes = [];
  let marked = [];

  function say(text, kind) {
    status.textContent = text;
    status.className = kind ? `alert alert-${kind}` : '';
    status.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  }

  function clearErrors() {
    for (const n of notes) { n.closest('.field')?.classList.remove('has-error'); n.remove(); }
    for (const i of marked) { i.removeAttribute('aria-invalid'); i.removeAttribute('aria-describedby'); }
    notes = []; marked = [];
  }

  // Marks the named fields with their messages (in form order); returns the first input marked.
  function showFieldErrors(errors) {
    let first = null;
    for (const name of FIELD_NAMES) {
      if (!Object.hasOwn(errors, name)) continue;
      const input = form.elements.namedItem(name);
      const field = input?.closest('.field');
      if (!field) continue;
      const note = form.ownerDocument.createElement('span');
      note.className = 'field-error';
      note.setAttribute('id', `err_${name}`);
      note.textContent = errors[name];
      field.classList.add('has-error');
      field.appendChild(note);
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', `err_${name}`);
      notes.push(note); marked.push(input);
      first = first || input;
    }
    return first;
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (sending) return;
    clearErrors();

    const fields = {};
    for (const name of [...FIELD_NAMES, 'website']) {
      const el = form.elements.namedItem(name);
      fields[name] = el ? String(el.value ?? '') : '';
    }

    const problems = validateContactFields(fields);
    if (Object.keys(problems).length) {
      say(MESSAGES.correct, 'error');
      showFieldErrors(problems)?.focus();
      return;
    }

    sending = true;
    button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    say(MESSAGES.sending, '');
    try {
      const r = await submitContact(fetchFn, fields, { endpoint });
      if (r.ok) {
        form.reset();
        say(MESSAGES.success, 'success');
      } else if (r.errors) {
        say(MESSAGES.correct, 'error');
        showFieldErrors(r.errors)?.focus();
      } else {
        say(r.error, 'error');
      }
    } finally {
      sending = false;
      button.disabled = false;
      form.removeAttribute('aria-busy');
    }
  }

  form.addEventListener('submit', onSubmit);
  return { submit: onSubmit };
}
