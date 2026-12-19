import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateContent, schemaErrorLines } from '../validate-content.mjs';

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

// ---- ids become page folders, links and file names ----
test('ids that are not plain names are rejected', () => {
  for (const bad of ['../x', 'a b', 'a/b', '', 'a?b#', 'x'.repeat(65)]) {
    const errs = validateContent(fixture((d) => { d.skills[0].id = bad; d.projects[0].technologies = [bad]; }));
    assert.ok(errs.some((e) => e.includes('/skills/0/id')), `${JSON.stringify(bad)}: ${errs.join('\n')}`);
  }
});

test('plain, uuid-like and integer-string ids are accepted', () => {
  for (const good of ['s1', '42', '3f2b8c1e-5d4a-4b6e-9a10-0123456789ab', '3f2b8c1e5d4a4b6e9a100123456789ab',
    'a_b-C', 'x'.repeat(64)]) {
    const errs = validateContent(fixture((d) => { d.skills[0].id = good; d.projects[0].technologies = [good]; }));
    assert.deepEqual(errs, [], good);
  }
});

test('a project image must be a plain file name', () => {
  for (const bad of ['../shot.png', 'a/b.png', 'shot.exe', 'shot']) {
    const errs = validateContent(fixture((d) => { d.projects[0].image = bad; }));
    assert.ok(errs.some((e) => e.includes('/projects/0/image')), `${bad}: ${errs.join('\n')}`);
  }
});

// ---- the url type refuses anything but http(s) ----
const URL_SLOTS = [
  ['personal_info.linkedin', (d, v) => { d.personal_info.linkedin = v; }, '/personal_info/linkedin'],
  ['personal_info.github', (d, v) => { d.personal_info.github = v; }, '/personal_info/github'],
  ['personal_info.portfolio', (d, v) => { d.personal_info.portfolio = v; }, '/personal_info/portfolio'],
  ['projects.project_url', (d, v) => { d.projects[0].project_url = v; }, '/projects/0/project_url'],
  ['projects.github_url', (d, v) => { d.projects[0].github_url = v; }, '/projects/0/github_url'],
  ['project_demos.demo_url', (d, v) => withDemo({ demo_url: v })(d), '/project_demos/0/demo_url'],
  ['certifications.credential_url', (d, v) => { d.certifications[0].credential_url = v; }, '/certifications/0/credential_url'],
];

test('javascript: urls are refused wherever the schema uses its url type', () => {
  for (const [name, set, where] of URL_SLOTS) {
    for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'https://ok.example.com/\njavascript:alert(1)',
      'data:text/html,x']) {
      const errs = validateContent(fixture((d) => set(d, bad)));
      assert.ok(errs.some((e) => e.includes(where)), `${name} ${JSON.stringify(bad)}: ${errs.join('\n')}`);
    }
    assert.deepEqual(validateContent(fixture((d) => set(d, 'https://example.com/ok'))), [], name);
  }
});

// ---- a validator that says no but gives no reason must not pass ----
test('invalid with no listed errors still produces an error line', () => {
  assert.deepEqual(schemaErrorLines({ errors: null }), ['schema validation failed']);
  assert.deepEqual(schemaErrorLines({ errors: [] }), ['schema validation failed']);
  assert.deepEqual(schemaErrorLines({ errors: [{ instancePath: '/a', message: 'bad' }] }), ['/a bad']);
});

// ---- the optional landing block (home page copy) ----
const FULL_LANDING = {
  lede: 'A short lede.',
  highlights: [{ title: 'T1', detail: 'd1' }, { title: 'T2', detail: 'd2' }, { title: 'T3', detail: 'd3' }],
  journey_title: 'My journey',
  journey: [{ title: 'J1', body: 'b1', tag: 'g1' }, { title: 'J2', body: 'b2', tag: 'g2' }],
};
const withLanding = (landing) => (d) => { d.landing = landing; };

test('a full landing block is accepted', () => {
  assert.deepEqual(validateContent(fixture(withLanding(FULL_LANDING))), []);
});

test('content with no landing block is still accepted', () => {
  assert.deepEqual(validateContent(fixture()), []);
});

test('an empty landing block and a partial one are accepted', () => {
  assert.deepEqual(validateContent(fixture(withLanding({}))), []);
  assert.deepEqual(validateContent(fixture(withLanding({ lede: 'Only a lede' }))), []);
  assert.deepEqual(validateContent(fixture(withLanding({ highlights: [], journey: [] }))), []);
});

test('more than 4 highlights are refused, 4 are accepted', () => {
  const item = { title: 'T', detail: 'd' };
  const errs = validateContent(fixture(withLanding({ highlights: [item, item, item, item, item] })));
  assert.ok(errs.some((e) => e.includes('/landing/highlights')), errs.join('\n'));
  assert.deepEqual(validateContent(fixture(withLanding({ highlights: [item, item, item, item] }))), []);
});

test('more than 8 journey cards are refused', () => {
  const card = { title: 'T', body: 'b', tag: 'g' };
  const errs = validateContent(fixture(withLanding({ journey: Array(9).fill(card) })));
  assert.ok(errs.some((e) => e.includes('/landing/journey')), errs.join('\n'));
});

test('an unknown key is refused in landing and in its items', () => {
  const cases = [
    [{ extra: 'x' }, '/landing'],
    [{ highlights: [{ title: 'T', detail: 'd', extra: 'x' }] }, '/landing/highlights/0'],
    [{ journey: [{ title: 'T', body: 'b', tag: 'g', extra: 'x' }] }, '/landing/journey/0'],
  ];
  for (const [landing, where] of cases) {
    const errs = validateContent(fixture(withLanding(landing)));
    assert.ok(errs.some((e) => e.includes(where) && e.includes('additional properties')), `${where}: ${errs.join('\n')}`);
  }
});

test('an empty string is refused in every landing text field', () => {
  const cases = [
    [{ lede: '' }, '/landing/lede'],
    [{ highlights: [{ title: '', detail: 'd' }] }, '/landing/highlights/0/title'],
    [{ highlights: [{ title: 'T', detail: '' }] }, '/landing/highlights/0/detail'],
    [{ journey_title: '' }, '/landing/journey_title'],
    [{ journey: [{ title: '', body: 'b', tag: 'g' }] }, '/landing/journey/0/title'],
    [{ journey: [{ title: 'T', body: '', tag: 'g' }] }, '/landing/journey/0/body'],
    [{ journey: [{ title: 'T', body: 'b', tag: '' }] }, '/landing/journey/0/tag'],
  ];
  for (const [landing, where] of cases) {
    const errs = validateContent(fixture(withLanding(landing)));
    assert.ok(errs.some((e) => e.includes(where)), `${where}: ${errs.join('\n')}`);
  }
});

test('a non-string landing field is refused', () => {
  const cases = [
    [{ lede: 5 }, '/landing/lede'],
    [{ lede: null }, '/landing/lede'],
    [{ highlights: [{ title: 1, detail: 'd' }] }, '/landing/highlights/0/title'],
    [{ journey_title: ['x'] }, '/landing/journey_title'],
    [{ journey: [{ title: 'T', body: { x: 1 }, tag: 'g' }] }, '/landing/journey/0/body'],
    [{ highlights: 'nope' }, '/landing/highlights'],
  ];
  for (const [landing, where] of cases) {
    const errs = validateContent(fixture(withLanding(landing)));
    assert.ok(errs.some((e) => e.includes(where)), `${where}: ${errs.join('\n')}`);
  }
});

test('landing text over its length limit is refused', () => {
  const cases = [
    [{ lede: 'x'.repeat(401) }, '/landing/lede'],
    [{ journey: [{ title: 'T', body: 'x'.repeat(801), tag: 'g' }] }, '/landing/journey/0/body'],
  ];
  for (const [landing, where] of cases) {
    const errs = validateContent(fixture(withLanding(landing)));
    assert.ok(errs.some((e) => e.includes(where)), `${where}: ${errs.join('\n')}`);
  }
  assert.deepEqual(validateContent(fixture(withLanding({ lede: 'x'.repeat(400) }))), []);
});

test('a full settings block is valid, and so is an empty one', () => {
  assert.deepEqual(validateContent(fixture((d) => { d.settings = { resume_style: 'profile', contact_form: false,
    show_pdf_link: false, sections: { education: false, experience: true, skills: false, achievements: true, projects: false } }; })), []);
  assert.deepEqual(validateContent(fixture((d) => { d.settings = {}; })), []);
});

test('settings refuses an unknown style, wrong types and unknown keys', () => {
  const bad = [
    { resume_style: 'neon' },
    { resume_style: 'Board' },
    { contact_form: 'yes' },
    { show_pdf_link: 1 },
    { sections: { skills: 'off' } },
    { sections: { blog: false } },
    { theme: 'dark' },
  ];
  for (const settings of bad) {
    const errors = validateContent(fixture((d) => { d.settings = settings; }));
    assert.ok(errors.length > 0 && errors.some((e) => e.startsWith('/settings')), JSON.stringify(settings));
  }
  assert.ok(validateContent(fixture((d) => { d.settings = []; })).length > 0);
});
