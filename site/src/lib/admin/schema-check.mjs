// Checks edited content in the browser before a pull request is opened. It covers the parts of
// JSON Schema that resume.schema.json uses, plus the cross-checks of scripts/validate-content.mjs.
// The server build still runs the full validator; this only gives the answer sooner.
const TABLES_WITH_ID = ['education', 'work_experience', 'skills', 'projects', 'achievements',
  'certifications', 'code_samples', 'project_frameworks', 'project_demos'];

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

function isDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
// The same expression the build uses (ajv-formats, "email"), so both give the same answer.
const EMAIL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i;
const isEmail = (s) => EMAIL.test(s);

export function resolveRef(root, node) {
  let n = node;
  while (n && n.$ref) n = n.$ref.replace(/^#\//, '').split('/').reduce((o, k) => o[k], root);
  return n;
}

export function schemaErrors(root, data) {
  const errors = [];
  const walk = (rawNode, value, path) => {
    const node = resolveRef(root, rawNode);
    const say = (msg) => errors.push(`${path || '/'} ${msg}`);
    const t = typeOf(value);
    if (node.enum && !node.enum.includes(value)) return say(`must be one of: ${node.enum.join(', ')}`);
    if (node.type) {
      const allowed = [].concat(node.type);
      if (!allowed.includes(t)) return say(`must be ${allowed.join(' or ')}`);
    }
    if (t === 'string') {
      if (node.minLength && value.length < node.minLength) say(value ? `must be at least ${node.minLength} characters` : 'must not be empty');
      if (node.maxLength !== undefined && value.length > node.maxLength) say(`must be at most ${node.maxLength} characters`);
      if (node.pattern && !new RegExp(node.pattern).test(value)) say('is not in the expected form');
      if (node.format === 'date' && !isDate(value)) say('must be a date (YYYY-MM-DD)');
      if (node.format === 'email' && !isEmail(value)) say('must be an email address');
    } else if (t === 'number') {
      if (node.minimum !== undefined && value < node.minimum) say(`must be ${node.minimum} or more`);
      if (node.maximum !== undefined && value > node.maximum) say(`must be ${node.maximum} or less`);
    } else if (t === 'array') {
      if (node.maxItems !== undefined && value.length > node.maxItems) say(`must have at most ${node.maxItems} items`);
      if (node.items) value.forEach((v, i) => walk(node.items, v, `${path}/${i}`));
    } else if (t === 'object') {
      for (const key of node.required || []) if (!(key in value)) say(`is missing ${key}`);
      for (const [key, v] of Object.entries(value)) {
        if (node.properties && node.properties[key]) walk(node.properties[key], v, `${path}/${key}`);
        else if (node.additionalProperties === false) say(`has an unknown field ${key}`);
      }
    }
  };
  walk(root, data, '');
  return errors;
}

// files: { achievements: Set, certifications: Set, projects: Set } of file names that will exist.
export function crossErrors(data, files) {
  const errors = [];
  for (const table of TABLES_WITH_ID) {
    const seen = new Set();
    for (const row of data[table]) {
      if (seen.has(row.id)) errors.push(`${table}: duplicate id ${row.id}`);
      seen.add(row.id);
    }
  }
  const ids = (t) => new Set(data[t].map((r) => r.id));
  const skills = ids('skills'), projects = ids('projects'), frameworks = ids('project_frameworks');
  const has = (folder, name) => files[folder] && files[folder].has(name);
  for (const p of data.projects) {
    for (const t of p.technologies) if (!skills.has(t)) errors.push(`projects ${p.id}: unknown skill ${t}`);
    if (p.image && !has('projects', p.image)) errors.push(`projects ${p.id}: image file ${p.image} is not in public/projects`);
  }
  for (const c of data.code_samples) {
    if (!projects.has(c.project_id)) errors.push(`code_samples ${c.id}: unknown project ${c.project_id}`);
    if (!skills.has(c.technology)) errors.push(`code_samples ${c.id}: unknown skill ${c.technology}`);
  }
  for (const d of data.project_demos) {
    if (!projects.has(d.project_id)) errors.push(`project_demos ${d.id}: unknown project ${d.project_id}`);
    if (!frameworks.has(d.framework_id)) errors.push(`project_demos ${d.id}: unknown framework ${d.framework_id}`);
  }
  for (const a of data.achievements) {
    if (a.file && !has('achievements', a.file)) errors.push(`achievements ${a.id}: file ${a.file} is not in public/achievements`);
  }
  for (const c of data.certifications) {
    if (c.certificate_file && !has('certifications', c.certificate_file)) {
      errors.push(`certifications ${c.id}: file ${c.certificate_file} is not in public/certifications`);
    }
  }
  return errors;
}

// Same order as the build: a wrong shape stops before the cross-checks, which would crash on it.
export function contentErrors(schema, data, files) {
  const shape = schemaErrors(schema, data);
  return shape.length ? shape : crossErrors(data, files);
}
