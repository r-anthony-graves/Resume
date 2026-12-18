// Browser-side helpers for the contact form. No DOM here, so everything can be tested with a fake fetch.
// The service these talk to is contact-service/ (POST /api/contact, JSON in, JSON out).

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
});

const isText = (v) => typeof v === 'string' && v !== '';

// Sends the fields as JSON. Never throws; resolves { ok: true } or { ok: false, errors } or { ok: false, error }.
export async function submitContact(fetchFn, fields) {
  let res;
  try {
    res = await fetchFn('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
    });
  } catch {
    return { ok: false, error: MESSAGES.network };
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null; // not JSON (proxy error page, empty body): fall through to the status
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

// ---- Validation before sending. Mirrors contact-service/validate.mjs (same limits and wording);
// the service stays the authority and re-checks everything. ----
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
