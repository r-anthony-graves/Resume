// What kind of input each field of resume.schema.json gets, and how new rows start out.
// No DOM here, so it can be tested in Node.
import { resolveRef } from './schema-check.mjs';
import { FILE_FOLDERS } from './config.mjs';

// Fields that hold the id of a row in another table.
const REF_TABLES = { project_id: 'projects', framework_id: 'project_frameworks', technology: 'skills' };
const LONG_TEXT = new Set(['description', 'summary', 'body', 'code', 'source_code', 'lede']);
const LABELS = {
  gpa: 'GPA', zip_code: 'ZIP code', address1: 'Address line 1', address2: 'Address line 2',
  linkedin: 'LinkedIn URL', github: 'GitHub URL', portfolio: 'Portfolio URL', project_url: 'Project URL',
  github_url: 'GitHub URL', credential_url: 'Credential URL', demo_url: 'Demo URL', lede: 'Intro text',
  project_id: 'Project', framework_id: 'Framework', technology: 'Skill', technologies: 'Skills used',
  certificate_file: 'Certificate file', journey_title: 'Journey heading', date_achieved: 'Date achieved',
};

export function labelFor(key) {
  if (LABELS[key]) return LABELS[key];
  const words = key.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const refName = (node) => (node.$ref ? node.$ref.split('/').pop() : '');
const nullable = (node) => [].concat(node.type || []).includes('null');

// { kind, nullable, table?, folder?, options?, node } for one property of a row in `table`.
export function fieldInfo(root, table, key, rawNode) {
  const node = resolveRef(root, rawNode);
  const ref = refName(rawNode);
  const info = { kind: 'string', nullable: nullable(node), node };
  const types = [].concat(node.type || []);
  if (key === 'id' && ref === 'id') info.kind = 'id';
  else if (REF_TABLES[key]) Object.assign(info, { kind: 'ref', table: REF_TABLES[key] });
  else if (key === 'technologies') Object.assign(info, { kind: 'refs', table: 'skills' });
  else if (node.enum) Object.assign(info, { kind: 'enum', options: node.enum });
  else if (types.includes('boolean')) info.kind = 'boolean';
  else if (node.format === 'date') info.kind = 'date';
  else if (types.includes('number')) info.kind = 'number';
  else if (types.includes('array')) info.kind = 'list';
  else if (types.includes('object')) info.kind = node.properties ? 'group' : 'json';
  else if (node.pattern && FILE_FOLDERS[table] && FILE_FOLDERS[table].field === key) Object.assign(info, { kind: 'file', folder: table });
  else if (ref === 'url') info.kind = 'url';
  else if (node.format === 'email') info.kind = 'email';
  else if (LONG_TEXT.has(key) || (node.maxLength ?? Infinity) > 255) info.kind = 'text';
  return info;
}

// crypto.randomUUID exists only on HTTPS and localhost; getRandomValues also works on plain HTTP,
// which is how the LAN preview is served.
export function makeId(cryptoObj = globalThis.crypto) {
  if (typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID().replace(/-/g, '');
  return Array.from(cryptoObj.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

const today = () => new Date().toISOString().slice(0, 10);

// A new row with every required field present, so it only fails the checks a person must fix
// (an empty title, say), never on shape.
export function newItem(root, table, itemSchema, idFn = makeId) {
  const node = resolveRef(root, itemSchema);
  const item = {};
  for (const key of node.required || []) {
    const info = fieldInfo(root, table, key, node.properties[key]);
    if (info.kind === 'id') item[key] = idFn();
    else if (info.nullable) item[key] = null;
    else if (info.kind === 'enum') item[key] = info.options[0];
    else if (info.kind === 'date') item[key] = today();
    else if (info.kind === 'refs' || info.kind === 'list') item[key] = [];
    else if (info.kind === 'json' || info.kind === 'group') item[key] = {};
    else if (info.kind === 'boolean') item[key] = false;
    else if (info.kind === 'number') item[key] = 0;
    else item[key] = '';
  }
  return item;
}

export function itemLabel(item) {
  const main = item.title || item.name || item.position || item.degree || item.filename || '';
  const extra = item.company || item.institution || '';
  return [main, extra].filter(Boolean).join(', ') || '(untitled)';
}

// What an edited text field stores: null where the schema allows it, no key at all for an optional
// field that may not be empty, otherwise the text.
export function storeText(obj, key, text, info, required) {
  if (text === '' && info.nullable) obj[key] = null;
  else if (text === '' && !required && (info.node.minLength || 0) >= 1) delete obj[key];
  else obj[key] = text;
}

// Top-level keys of the content that differ between two versions.
export function changedKeys(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
}

// Which rows point at each file: { achievements: { 'a.png': 2 }, ... }.
export function fileUse(data) {
  const use = {};
  for (const [folder, { table, field }] of Object.entries(FILE_FOLDERS)) {
    use[folder] = {};
    for (const row of data[table] || []) if (row[field]) use[folder][row[field]] = (use[folder][row[field]] || 0) + 1;
  }
  return use;
}
