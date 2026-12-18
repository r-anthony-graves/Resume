// No quotes, brackets, commas or other address-list characters: one plain address only.
const EMAIL = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\]{2,}$/;
const LINE_BREAK = /[\r\n\u0085\u2028\u2029\0]/;
const s = (v) => (typeof v === 'string' ? v.trim() : '');

// Same limits as the Django form and model this service replaces.
const ONE_LINE = {
  first_name: 100, last_name: 100, title: 100, company: 200, city: 100,
};

export function validateContact(body = {}) {
  const errors = {};
  const src = body && typeof body === 'object' ? body : {};
  const v = {
    first_name: s(src.first_name), last_name: s(src.last_name), email: s(src.email).toLowerCase(),
    phone: s(src.phone), title: s(src.title), company: s(src.company), city: s(src.city),
    state: s(src.state).toUpperCase(), subject: s(src.subject), message: s(src.message),
  };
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
  if (v.phone) {
    const digits = v.phone.replace(/\D/g, '');
    if (digits.length !== 10) errors.phone = 'Please enter a valid 10-digit phone number.';
    v.phone = digits;
  }
  if (v.state && !/^[A-Z]{2}$/.test(v.state)) errors.state = 'Use the two-letter state code';
  if (!v.subject) errors.subject = 'Subject is required';
  else if (v.subject.length > 200) errors.subject = 'Subject cannot exceed 200 characters';
  else if (LINE_BREAK.test(v.subject)) errors.subject = 'Subject must be one line';
  if (!v.message) errors.message = 'Message is required';
  else if (v.message.length < 10) errors.message = 'Message must be at least 10 characters long.';
  else if (v.message.length > 2000) errors.message = 'Message cannot exceed 2000 characters.';
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: v };
}
