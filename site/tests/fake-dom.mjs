// A tiny stand-in for the few DOM pieces the contact form code touches. Not a general DOM.
export class FakeElement {
  constructor(doc, tag = 'div') {
    this.ownerDocument = doc; this.tagName = tag; this.parent = null; this.children = [];
    this.attrs = new Map(); this.id = ''; this.value = ''; this.disabled = false; this.textContent = '';
    this._classes = new Set();
    const self = this;
    this.classList = {
      add: (c) => self._classes.add(c), remove: (c) => self._classes.delete(c), contains: (c) => self._classes.has(c),
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  setAttribute(k, v) { this.attrs.set(k, String(v)); if (k === 'id') this.id = String(v); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  removeAttribute(k) { this.attrs.delete(k); }
  hasAttribute(k) { return this.attrs.has(k); }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  closest(sel) {
    const cls = sel.replace(/^\./, '');
    for (let n = this; n; n = n.parent) if (n.classList.contains(cls)) return n;
    return null;
  }
  focus() { this.ownerDocument.focused = this; }
  // Every text node under this element (to prove a string never reached the page).
  allText() { return [this.textContent, ...this.children.map((c) => c.allText())].join('\n'); }
}

export class FakeDocument {
  constructor() { this.focused = null; }
  createElement(tag) { return new FakeElement(this, tag); }
}

// A form with one input inside a ".field" wrapper per name, plus the status area and button.
export function makeContactForm(values = {}) {
  const doc = new FakeDocument();
  const form = doc.createElement('form');
  const inputs = {};
  const names = ['first_name', 'last_name', 'email', 'phone', 'title', 'company', 'city', 'state', 'subject', 'message', 'website'];
  for (const n of names) {
    const field = form.appendChild(doc.createElement('div')); field.className = 'field';
    const input = field.appendChild(doc.createElement(n === 'message' ? 'textarea' : 'input'));
    input.name = n; input.value = values[n] ?? '';
    inputs[n] = input;
  }
  const listeners = {};
  form.noValidate = false; form.resets = 0;
  form.elements = { namedItem: (n) => (Object.hasOwn(inputs, n) ? inputs[n] : null) };
  form.addEventListener = (type, fn) => { listeners[type] = fn; };
  form.reset = () => { form.resets++; for (const i of Object.values(inputs)) i.value = ''; };
  const button = doc.createElement('button');
  const status = doc.createElement('div');
  const submit = () => listeners.submit({ preventDefault() { submit.prevented++; } });
  submit.prevented = 0;
  return { doc, form, inputs, button, status, submit, listeners };
}

export const VALID = {
  first_name: 'Ada', last_name: 'Tester', email: 'ada@example.com', subject: 'Hello there',
  message: 'A made-up message of enough length.',
};
