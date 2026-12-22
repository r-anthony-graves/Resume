// Wires the contact form on resume/contact/ to the contact service.
import { attachContactForm } from './contact-client.mjs';

const form = document.getElementById('contactForm');
attachContactForm({
  form,
  button: document.getElementById('contactSubmit'),
  status: document.getElementById('contactStatus'),
  fetchFn: (url, init) => window.fetch(url, init),
  endpoint: form?.getAttribute('action') || undefined,
});
