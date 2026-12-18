import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateContent } from '../validate-content.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const schemaPath = join(here, '../../site/src/content/resume.schema.json');
const cliPath = join(here, '../validate-content.mjs');

function fixture(mutate = () => {}, files = ['cert.pdf', 'badge.png']) {
  const dir = mkdtempSync(join(tmpdir(), 'resume-'));
  const pub = join(dir, 'public');
  mkdirSync(join(pub, 'achievements'), { recursive: true });
  mkdirSync(join(pub, 'certifications'), { recursive: true });
  mkdirSync(join(pub, 'projects'), { recursive: true });
  for (const f of files) {
    writeFileSync(join(pub, 'achievements', f), 'x');
    writeFileSync(join(pub, 'certifications', f), 'x');
  }
  const data = {
    personal_info: { first_name: 'Test', last_name: 'Person', headline: 'Tester', email: 't@example.com',
      phone: '(555) 010-0000', city: 'Testville', state: 'CA', summary: 'Hello' },
    education: [], work_experience: [],
    skills: [{ id: 's1', name: 'JS', level: 'expert' }],
    projects: [{ id: 'p1', title: 'P', description: 'd', technologies: ['s1'], project_url: '',
      github_url: '', image: null, start_date: '2024-01-01', end_date: null }],
    achievements: [
      { id: 'a1', title: 'A', description: 'line1\nline2', date_achieved: '2024-05-01', file: 'cert.pdf' },
      { id: 'a2', title: 'B', description: '', date_achieved: null, file: 'badge.png' },
    ],
    certifications: [
      { id: 'c1', name: 'Cert One', issuing_organization: 'Test Org', completion_date: '2024-03-01',
        credential_url: '', description: '', certificate_file: 'cert.pdf' },
      { id: 'c2', name: 'Cert Two', issuing_organization: 'Test Org', completion_date: null,
        credential_url: '', description: '', certificate_file: null },
    ],
    code_samples: [], project_frameworks: [], project_demos: [],
  };
  mutate(data);
  const contentPath = join(dir, 'resume.json');
  writeFileSync(contentPath, JSON.stringify(data));
  return { contentPath, schemaPath, publicDir: pub };
}

test('valid content has no errors', () => {
  assert.deepEqual(validateContent(fixture()), []);
});

test('a bad skill level is rejected', () => {
  const errs = validateContent(fixture((d) => { d.skills[0].level = 'wizard'; }));
  assert.ok(errs.some((e) => e.includes('/skills/0/level')), errs.join('\n'));
});

test('an achievement file that is not on disk is rejected', () => {
  const errs = validateContent(fixture((d) => { d.achievements[0].file = 'missing.pdf'; }));
  assert.ok(errs.some((e) => e.includes('missing.pdf')), errs.join('\n'));
});

test('an achievement file with a bad extension is rejected', () => {
  const errs = validateContent(fixture((d) => { d.achievements[0].file = 'x.exe'; }, ['x.exe', 'badge.png']));
  assert.ok(errs.length > 0);
});

test('duplicate ids in one table are rejected', () => {
  const errs = validateContent(fixture((d) => { d.achievements[1].id = 'a1'; }));
  assert.ok(errs.some((e) => e.includes('duplicate id a1')), errs.join('\n'));
});

test('a certification file that is not on disk is rejected', () => {
  const errs = validateContent(fixture((d) => { d.certifications[0].certificate_file = 'missing.pdf'; }));
  assert.ok(errs.some((e) => e.includes('certifications c1') && e.includes('missing.pdf')), errs.join('\n'));
});

test('duplicate certification ids are rejected', () => {
  const errs = validateContent(fixture((d) => { d.certifications[1].id = 'c1'; }));
  assert.ok(errs.some((e) => e.includes('certifications: duplicate id c1')), errs.join('\n'));
});

test('an education row with no start date is accepted', () => {
  const errs = validateContent(fixture((d) => {
    d.education = [{ id: 'e1', institution: 'Test U', degree: 'BS', field_of_study: '', start_date: null,
      end_date: '2020-05-01', gpa: null, description: '' }];
  }));
  assert.deepEqual(errs, []);
});

test('a project that names a skill that does not exist is rejected', () => {
  const errs = validateContent(fixture((d) => { d.projects[0].technologies = ['nope']; }));
  assert.ok(errs.some((e) => e.includes('nope')), errs.join('\n'));
});

test('a code sample that names a project that does not exist is rejected', () => {
  const errs = validateContent(fixture((d) => {
    d.code_samples = [{ id: 'c1', project_id: 'zzz', technology: 's1', code: 'x', filename: 'a.js', description: '' }];
  }));
  assert.ok(errs.some((e) => e.includes('zzz')), errs.join('\n'));
});

test('a project image that is not in public/projects is rejected', () => {
  const errs = validateContent(fixture((d) => { d.projects[0].image = 'missing-shot.png'; }));
  assert.ok(errs.some((e) => e.includes('projects p1') && e.includes('missing-shot.png')
    && e.includes('public/projects')), errs.join('\n'));
});

test('a project image that is in public/projects is accepted', () => {
  const f = fixture((d) => { d.projects[0].image = 'shot.png'; });
  writeFileSync(join(f.publicDir, 'projects', 'shot.png'), 'x');
  assert.deepEqual(validateContent(f), []);
});

test('a code sample that names a skill that does not exist is rejected', () => {
  const errs = validateContent(fixture((d) => {
    d.code_samples = [{ id: 'c1', project_id: 'p1', technology: 'no-such-skill', code: 'x', filename: 'a.js', description: '' }];
  }));
  assert.ok(errs.some((e) => e.includes('code_samples c1') && e.includes('no-such-skill')), errs.join('\n'));
});

const withDemo = (demo) => (d) => {
  d.project_frameworks = [{ id: 'f1', name: 'Fw', icon: null, description: '', language: 'JS' }];
  d.project_demos = [{ id: 'd1', project_id: 'p1', framework_id: 'f1', source_code: '', configuration: {},
    demo_url: '', ...demo }];
};

test('a project demo with real project and framework ids is accepted', () => {
  assert.deepEqual(validateContent(fixture(withDemo({}))), []);
});

test('a project demo that names a project that does not exist is rejected', () => {
  const errs = validateContent(fixture(withDemo({ project_id: 'ghost-project' })));
  assert.ok(errs.some((e) => e.includes('project_demos d1') && e.includes('ghost-project')), errs.join('\n'));
});

test('a project demo that names a framework that does not exist is rejected', () => {
  const errs = validateContent(fixture(withDemo({ framework_id: 'ghost-framework' })));
  assert.ok(errs.some((e) => e.includes('project_demos d1') && e.includes('ghost-framework')), errs.join('\n'));
});

test('a missing top-level section is rejected', () => {
  const errs = validateContent(fixture((d) => { delete d.achievements; }));
  assert.ok(errs.length > 0);
});

test('a missing certifications section is rejected', () => {
  const errs = validateContent(fixture((d) => { delete d.certifications; }));
  assert.ok(errs.some((e) => e.includes('certifications')), errs.join('\n'));
});

const runCli = (f) => spawnSync(process.execPath,
  [cliPath, '--content', f.contentPath, '--schema', f.schemaPath, '--public', f.publicDir],
  { encoding: 'utf8' });

test('the CLI exits 1 and lists problems for a bad file', () => {
  const r = runCli(fixture((d) => { d.skills[0].level = 'wizard'; }));
  assert.equal(r.status, 1);
  assert.ok(r.stderr.split('\n').some((l) => l.startsWith('  - ')), r.stderr);
});

test('the CLI exits 0 and says valid for a good file', () => {
  const r = runCli(fixture());
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /resume\.json is valid/);
});
