// Builds the editing forms from resume.schema.json. Every value is written with textContent or
// .value, never as HTML, so content cannot inject markup into the admin page.
import { resolveRef } from './schema-check.mjs';
import { fieldInfo, labelFor, newItem, itemLabel, storeText } from './model.mjs';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'open') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

let fieldCount = 0;

// ctx: { root, data, touch(), files: { folder: { existing: [], pending: Map } }, upload(folder, File) }
export function renderObject(rawNode, obj, ctx, table = '') {
  const node = resolveRef(ctx.root, rawNode);
  const required = new Set(node.required || []);
  const grid = h('div', { class: 'form-grid' });
  for (const [key, rawProp] of Object.entries(node.properties)) {
    const info = fieldInfo(ctx.root, table, key, rawProp);
    if (info.kind === 'id') continue;
    grid.append(renderField(key, info, obj, required.has(key), ctx, table, rawProp));
  }
  return grid;
}

function renderField(key, info, obj, required, ctx, table, rawProp) {
  const id = `f${++fieldCount}`;
  const label = h('label', { for: id }, labelFor(key), !required && info.kind !== 'boolean' ? h('span', { class: 'optional' }, ' (optional)') : null);
  const wide = ['text', 'json', 'group', 'list', 'refs'].includes(info.kind);
  const field = h('div', { class: `field${wide ? ' field-wide' : ''}` });
  const set = (fn) => { fn(); ctx.touch(); };
  const text = (type, extra = {}) => h('input', {
    id, type, value: obj[key] ?? '', maxlength: info.node.maxLength, ...extra,
    oninput: (e) => set(() => storeText(obj, key, e.target.value, info, required)),
  });

  if (info.kind === 'group' || info.kind === 'list') {
    // An optional block that is absent is only added to the content once something in it changes.
    const child = obj[key] ?? (info.kind === 'list' ? [] : {});
    const inner = { ...ctx, touch: () => { if (!(key in obj)) obj[key] = child; ctx.touch(); } };
    const body = info.kind === 'list'
      ? renderList(info.node, child, inner, key)
      : renderObject(rawProp, child, inner, key);
    field.append(h('fieldset', { class: 'admin-group' }, h('legend', {}, labelFor(key)), body));
    return field;
  }
  if (info.kind === 'boolean') {
    field.append(h('label', { class: 'admin-check' },
      h('input', { id, type: 'checkbox', checked: obj[key] === true, onchange: (e) => set(() => { obj[key] = e.target.checked; }) }),
      ' ', labelFor(key)));
    return field;
  }
  field.append(label);
  if (info.kind === 'text') {
    field.append(h('textarea', { id, rows: key === 'code' || key === 'source_code' ? 12 : 5, maxlength: info.node.maxLength,
      value: obj[key] ?? '', oninput: (e) => set(() => storeText(obj, key, e.target.value, info, required)) }));
  } else if (info.kind === 'enum') {
    field.append(h('select', { id, onchange: (e) => set(() => { obj[key] = e.target.value; }) },
      info.options.map((o) => h('option', { value: o, selected: obj[key] === o }, o.charAt(0).toUpperCase() + o.slice(1)))));
  } else if (info.kind === 'date') {
    field.append(text('date'));
  } else if (info.kind === 'number') {
    field.append(h('input', { id, type: 'number', step: '0.01', min: info.node.minimum, max: info.node.maximum, value: obj[key] ?? '',
      oninput: (e) => set(() => { obj[key] = e.target.value === '' ? (info.nullable ? null : 0) : Number(e.target.value); }) }));
  } else if (info.kind === 'url') {
    field.append(text('url', { placeholder: 'https://' }));
  } else if (info.kind === 'email') {
    field.append(text('email'));
  } else if (info.kind === 'ref') {
    const rows = ctx.data[info.table] || [];
    const known = rows.some((r) => r.id === obj[key]);
    field.append(h('select', { id, onchange: (e) => set(() => { obj[key] = e.target.value; }) },
      !known ? h('option', { value: obj[key] ?? '', selected: true }, obj[key] ? `(missing) ${obj[key]}` : '(choose)') : null,
      rows.map((r) => h('option', { value: r.id, selected: r.id === obj[key] }, itemLabel(r)))));
  } else if (info.kind === 'refs') {
    const rows = ctx.data[info.table] || [];
    const chosen = new Set(obj[key] || []);
    const toggle = (rid, on) => set(() => {
      if (on) chosen.add(rid); else chosen.delete(rid);
      // Keep the order of the skills list, then any id that no longer has a skill.
      obj[key] = [...rows.map((r) => r.id).filter((x) => chosen.has(x)), ...[...chosen].filter((x) => !rows.some((r) => r.id === x))];
    });
    label.removeAttribute('for');
    field.append(h('div', { class: 'admin-checks' }, rows.map((r) => h('label', { class: 'admin-check' },
      h('input', { type: 'checkbox', checked: chosen.has(r.id), onchange: (e) => toggle(r.id, e.target.checked) }), ' ', r.name))));
  } else if (info.kind === 'file') {
    field.append(renderFileField(id, key, info, obj, ctx, set));
  } else if (info.kind === 'json') {
    const err = h('span', { class: 'field-error' });
    field.append(h('textarea', { id, rows: 5, class: 'admin-code', value: JSON.stringify(obj[key] ?? {}, null, 2),
      oninput: (e) => {
        try {
          const v = JSON.parse(e.target.value);
          if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
          err.textContent = ''; set(() => { obj[key] = v; });
        } catch { err.textContent = 'Not a JSON object yet; the last valid value is kept.'; }
      } }), err);
  } else {
    field.append(text('text'));
  }
  if (info.node.maxLength && ['string', 'text'].includes(info.kind)) field.append(h('small', { class: 'admin-hint' }, `Up to ${info.node.maxLength} characters`));
  return field;
}

function renderFileField(id, key, info, obj, ctx, set) {
  const wrap = h('div', { class: 'admin-file' });
  const draw = () => {
    const store = ctx.files[info.folder];
    const names = [...new Set([...store.existing, ...store.pending.keys()])].sort();
    const current = obj[key];
    const picker = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg', class: 'admin-file-input', 'aria-label': `Upload a file for ${labelFor(key)}`,
      onchange: async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const name = await ctx.upload(info.folder, file);
        if (name) set(() => { obj[key] = name; });
        draw();
      } });
    wrap.replaceChildren(
      h('select', { id, onchange: (e) => set(() => { obj[key] = e.target.value || null; }) },
        h('option', { value: '', selected: !current }, '(none)'),
        current && !names.includes(current) ? h('option', { value: current, selected: true }, `(missing) ${current}`) : null,
        names.map((n) => h('option', { value: n, selected: n === current }, store.pending.has(n) ? `${n} (new upload)` : n))),
      picker);
  };
  draw();
  return wrap;
}

// A list of rows, each a collapsible card with move and delete buttons.
export function renderList(arrayNode, arr, ctx, table) {
  const itemSchema = arrayNode.items;
  const box = h('div', { class: 'admin-list' });
  let openIndex = -1;
  const change = (fn, open = -1) => { fn(); openIndex = open; ctx.touch(); draw(); };
  const move = (i, by) => change(() => { const [row] = arr.splice(i, 1); arr.splice(i + by, 0, row); }, i + by);
  function draw() {
    const full = arrayNode.maxItems !== undefined && arr.length >= arrayNode.maxItems;
    box.replaceChildren(
      ...arr.map((item, i) => {
        const title = h('span', { class: 'admin-item-title' }, itemLabel(item));
        const inner = { ...ctx, touch: () => { title.textContent = itemLabel(item); ctx.touch(); } };
        return h('details', { class: 'admin-item', open: i === openIndex },
          h('summary', {}, title,
            h('span', { class: 'admin-item-actions' },
              h('button', { type: 'button', class: 'icon-btn', disabled: i === 0, 'aria-label': `Move ${itemLabel(item)} up`, onclick: (e) => { e.preventDefault(); move(i, -1); } }, '↑'),
              h('button', { type: 'button', class: 'icon-btn', disabled: i === arr.length - 1, 'aria-label': `Move ${itemLabel(item)} down`, onclick: (e) => { e.preventDefault(); move(i, 1); } }, '↓'),
              h('button', { type: 'button', class: 'icon-btn admin-danger', 'aria-label': `Delete ${itemLabel(item)}`,
                onclick: (e) => { e.preventDefault(); if (confirm(`Delete "${itemLabel(item)}"?`)) change(() => arr.splice(i, 1)); } }, '✕'))),
          renderObject(itemSchema, item, inner, table));
      }),
      arr.length === 0 ? h('p', { class: 'meta' }, 'Nothing here yet.') : null,
      h('button', { type: 'button', class: 'btn btn-outline btn-small', disabled: full,
        onclick: () => change(() => arr.push(newItem(ctx.root, table, itemSchema)), arr.length) },
        full ? `Limit of ${arrayNode.maxItems} reached` : '+ Add'));
  }
  draw();
  return box;
}
