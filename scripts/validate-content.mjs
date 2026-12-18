import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormatsMod from 'ajv-formats';

const Ajv = Ajv2020.default ?? Ajv2020;
const addFormats = addFormatsMod.default ?? addFormatsMod;

const TABLES_WITH_ID = ['education', 'work_experience', 'skills', 'projects', 'achievements',
  'certifications', 'code_samples', 'project_frameworks', 'project_demos'];

// Ajv 8 reports errors on the compiled validator, not on the Ajv instance. A validator that
// said "invalid" but listed no errors must still fail, never pass silently.
export function schemaErrorLines(validate) {
  const lines = (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`);
  return lines.length ? lines : ['schema validation failed'];
}

export function validateContent({ contentPath, schemaPath, publicDir }) {
  const errors = [];
  let data;
  try {
    data = JSON.parse(readFileSync(contentPath, 'utf8'));
  } catch (e) {
    return [`resume.json cannot be read: ${e.message}`];
  }
  const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  if (!validate(data)) {
    errors.push(...schemaErrorLines(validate));
    return errors; // shape is wrong: later checks would crash
  }

  for (const table of TABLES_WITH_ID) {
    const seen = new Set();
    for (const row of data[table]) {
      if (seen.has(row.id)) errors.push(`${table}: duplicate id ${row.id}`);
      seen.add(row.id);
    }
  }

  const ids = (t) => new Set(data[t].map((r) => r.id));
  const skills = ids('skills'), projects = ids('projects'), frameworks = ids('project_frameworks');
  for (const p of data.projects) {
    for (const t of p.technologies) if (!skills.has(t)) errors.push(`projects ${p.id}: unknown skill ${t}`);
    if (p.image && !existsSync(join(publicDir, 'projects', p.image))) {
      errors.push(`projects ${p.id}: image file ${p.image} is not in public/projects`);
    }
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
    if (a.file && !existsSync(join(publicDir, 'achievements', a.file))) {
      errors.push(`achievements ${a.id}: file ${a.file} is not in public/achievements`);
    }
  }
  for (const c of data.certifications) {
    if (c.certificate_file && !existsSync(join(publicDir, 'certifications', c.certificate_file))) {
      errors.push(`certifications ${c.id}: file ${c.certificate_file} is not in public/certifications`);
    }
  }
  return errors;
}

// CLI: validate the real site files (or those named by --content/--schema/--public).
// Exit 1 on any error so the build stops.
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const get = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'site');
  const errors = validateContent({
    contentPath: get('--content') ?? join(root, 'src/content/resume.json'),
    schemaPath: get('--schema') ?? join(root, 'src/content/resume.schema.json'),
    publicDir: get('--public') ?? join(root, 'public'),
  });
  if (errors.length) {
    console.error(`resume.json is invalid (${errors.length} problem${errors.length > 1 ? 's' : ''}):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log('resume.json is valid');
}
