import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { schemaErrors, crossErrors, contentErrors } from '../src/lib/admin/schema-check.mjs';
import { fieldInfo, newItem, itemLabel, storeText, changedKeys, fileUse, labelFor, makeId } from '../src/lib/admin/model.mjs';
import { createClient, serializeContent, branchName } from '../src/lib/admin/github.mjs';
import { validateContent } from '../../scripts/validate-content.mjs';
import { buildSite, makePublicDir, readPage, writeFixture, TINY_PDF } from './helpers.mjs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const schema = JSON.parse(read('../src/content/resume.schema.json'));
// The fixture keeps one education row with an empty degree on purpose (pages must cope); the
// checks here need content that is valid to start with.
const full = () => {
  const d = JSON.parse(read('./fixtures/full.fixture.json'));
  for (const e of d.education) e.degree ||= 'Degree';
  return d;
};
const FILES = { achievements: new Set(), certifications: new Set(['fixture-cert.pdf']), projects: new Set() };

// ---- the browser check agrees with the build's validator ----

function buildSays(data) {
  const pub = makePublicDir({ 'certifications/fixture-cert.pdf': TINY_PDF });
  return validateContent({ contentPath: writeFixture(data), schemaPath: new URL('../src/content/resume.schema.json', import.meta.url).pathname, publicDir: pub });
}

test('the real content passes the browser check, and it agrees with the build on the fixture', () => {
  const real = JSON.parse(read('../src/content/resume.json'));
  assert.deepEqual(schemaErrors(schema, real), []);
  assert.deepEqual(contentErrors(schema, full(), FILES), []);
  assert.deepEqual(buildSays(full()), []);
  const raw = JSON.parse(read('./fixtures/full.fixture.json'));
  assert.equal(schemaErrors(schema, raw).length, buildSays(raw).length, 'same count on the fixture as it is');
});

const BREAKS = {
  'empty required text': (d) => { d.personal_info.first_name = ''; },
  'missing required field': (d) => { delete d.personal_info.summary; },
  'unknown field': (d) => { d.personal_info.nickname = 'x'; },
  'bad email': (d) => { d.personal_info.email = 'nobody'; },
  'email with two dots in a row': (d) => { d.personal_info.email = 'a@b..com'; },
  'email starting with a dot': (d) => { d.personal_info.email = '.a@b.com'; },
  'email with an accented letter': (d) => { d.personal_info.email = 'jos\u00e9@x.com'; },
  'bad date': (d) => { d.work_experience[0].start_date = '2024-02-30'; },
  'null where a date is required': (d) => { d.work_experience[0].start_date = null; },
  'text too long': (d) => { d.personal_info.phone = '1'.repeat(21); },
  'unknown skill level': (d) => { d.skills[0].level = 'wizard'; },
  'unknown style': (d) => { d.settings = { resume_style: 'neon' }; },
  'bad url': (d) => { d.personal_info.github = 'github.com/me'; },
  'file name with a folder': (d) => { d.certifications[0].certificate_file = 'a/b.pdf'; },
  'gpa out of range': (d) => { d.education[0].gpa = 12; },
  'too many highlights': (d) => { d.landing = { highlights: Array(5).fill({ title: 'a', detail: 'b' }) }; },
  'duplicate id': (d) => { d.skills.push({ ...d.skills[0] }); },
  'project with an unknown skill': (d) => { d.projects[0].technologies = ['nope']; },
  'file that is not uploaded': (d) => { d.certifications[0].certificate_file = 'gone.pdf'; },
};
for (const [name, breakIt] of Object.entries(BREAKS)) {
  test(`both checks refuse: ${name}`, () => {
    const d = full(); breakIt(d);
    assert.ok(contentErrors(schema, d, FILES).length > 0, 'browser check');
    assert.ok(buildSays(d).length > 0, 'build validator');
  });
}

test('a pending upload counts as an existing file', () => {
  const d = full(); d.certifications[0].certificate_file = 'new.pdf';
  assert.equal(crossErrors(d, FILES).length, 1);
  assert.deepEqual(crossErrors(d, { ...FILES, certifications: new Set(['new.pdf']) }), []);
});

// ---- form model ----

test('each field gets the right kind of input', () => {
  const kind = (table, key) => fieldInfo(schema, table, key, schema.properties[table].items.properties[key]).kind;
  assert.equal(kind('projects', 'id'), 'id');
  assert.equal(kind('projects', 'technologies'), 'refs');
  assert.equal(kind('projects', 'image'), 'file');
  assert.equal(kind('projects', 'start_date'), 'date');
  assert.equal(kind('projects', 'github_url'), 'url');
  assert.equal(kind('projects', 'description'), 'text');
  assert.equal(kind('projects', 'title'), 'string');
  assert.equal(kind('skills', 'level'), 'enum');
  assert.equal(kind('education', 'gpa'), 'number');
  assert.equal(kind('achievements', 'file'), 'file');
  assert.equal(kind('certifications', 'certificate_file'), 'file');
  assert.equal(kind('code_samples', 'project_id'), 'ref');
  assert.equal(kind('project_demos', 'configuration'), 'json');
  assert.equal(fieldInfo(schema, 'personal_info', 'email', schema.properties.personal_info.properties.email).kind, 'email');
  assert.equal(fieldInfo(schema, '', 'landing', schema.properties.landing).kind, 'group');
  assert.equal(labelFor('field_of_study'), 'Field of study');
});

test('a new row of every table has the right shape (only empty required text is left to fix)', () => {
  for (const [table, node] of Object.entries(schema.properties)) {
    if (node.type !== 'array') continue;
    const item = newItem(schema, table, node.items, () => 'newid');
    const d = full(); d[table].push(item);
    const errors = schemaErrors(schema, d);
    assert.ok(errors.every((e) => e.endsWith('must not be empty') || e.endsWith('is not in the expected form')), `${table}: ${errors}`);
    assert.equal(item.id, 'newid');
  }
});

test('storeText: null where allowed, key removed for optional must-not-be-empty text, else the text', () => {
  const landing = { lede: 'x' };
  storeText(landing, 'lede', '', fieldInfo(schema, 'landing', 'lede', schema.properties.landing.properties.lede), false);
  assert.deepEqual(landing, {});
  const cert = {}; const certProps = schema.properties.certifications.items.properties;
  storeText(cert, 'completion_date', '', fieldInfo(schema, 'certifications', 'completion_date', certProps.completion_date), true);
  storeText(cert, 'name', '', fieldInfo(schema, 'certifications', 'name', certProps.name), true);
  assert.deepEqual(cert, { completion_date: null, name: '' });
});

test('labels, changed keys and file use', () => {
  assert.equal(itemLabel({ position: 'Analyst', company: 'Acme' }), 'Analyst, Acme');
  assert.equal(itemLabel({}), '(untitled)');
  const a = full(), b = full(); b.skills[0].name += '!'; b.settings = { resume_style: 'board' };
  assert.deepEqual(changedKeys(a, b).sort(), ['settings', 'skills']);
  assert.equal(fileUse(a).certifications['fixture-cert.pdf'], 1);
});

test('a new id is made without crypto.randomUUID, which plain HTTP pages do not have', () => {
  const noUuid = { getRandomValues: (a) => a.fill(171) };
  assert.equal(makeId(noUuid), 'ab'.repeat(16));
  assert.match(makeId(), /^[0-9a-f]{32}$/);
  assert.deepEqual(schemaErrors(schema, { ...full(), skills: [{ id: makeId(noUuid), name: 'x', level: 'expert' }] }), []);
});

// ---- GitHub client ----

function fakeGitHub(routes) {
  const calls = [];
  const fetch = async (url, init) => {
    const path = url.replace('https://api.github.com/repos/o/r', '');
    calls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : null, headers: init.headers });
    const hit = routes[`${init.method} ${path}`];
    if (!hit) return { ok: false, status: 404, json: async () => ({ message: 'Not Found' }) };
    const value = typeof hit === 'function' ? hit(calls.at(-1)) : hit;
    return { ok: true, status: 200, json: async () => value, text: async () => value };
  };
  return { calls, client: createClient({ token: 't0k', owner: 'o', repo: 'r', fetch }) };
}

test('content is written the way the file is kept: two spaces and a final newline', () => {
  const text = read('../src/content/resume.json');
  assert.equal(serializeContent(JSON.parse(text)), text);
  assert.equal(branchName(new Date('2026-12-20T02:30:02.123Z')), 'admin/edit-20261220-023002Z');
});

test('loading reads the content at the branch\'s commit and sends the token only as a header', async () => {
  const { client, calls } = fakeGitHub({
    'GET /git/ref/heads/master': { object: { sha: 'abc' } },
    'GET /contents/site/src/content/resume.json?ref=abc': '{"a":1}',
    'GET /contents/site/public/achievements?ref=abc': [{ type: 'file', name: 'b.png' }, { type: 'dir', name: 'x' }, { type: 'file', name: 'a.png' }],
  });
  assert.deepEqual(await client.loadContent('master'), { sha: 'abc', text: '{"a":1}', data: { a: 1 } });
  assert.deepEqual(await client.listFolder('achievements', 'abc'), ['a.png', 'b.png']);
  assert.deepEqual(await client.listFolder('projects', 'abc'), [], 'a folder that does not exist is empty');
  for (const c of calls) {
    assert.equal(c.headers.Authorization, 'Bearer t0k');
    assert.ok(!c.path.includes('t0k'));
  }
});

test('saving makes one commit on a new branch and a pull request; the base branch is never written', async () => {
  const { client, calls } = fakeGitHub({
    'GET /git/commits/abc': { tree: { sha: 'tree0' } },
    'POST /git/blobs': (c) => ({ sha: `blob-${c.body.encoding}` }),
    'POST /git/trees': { sha: 'tree1' },
    'POST /git/commits': { sha: 'commit1' },
    'POST /git/refs': {},
    'POST /pulls': { number: 7, html_url: 'https://example.test/pull/7' },
  });
  const result = await client.savePullRequest({ baseBranch: 'master', baseSha: 'abc', content: '{}\n', title: 'Admin: update skills',
    uploads: [{ folder: 'certifications', name: 'c.pdf', base64: 'QQ==' }], branch: 'admin/edit-x' });
  assert.deepEqual(result, { number: 7, url: 'https://example.test/pull/7', branch: 'admin/edit-x' });
  const body = (path) => calls.find((c) => c.method === 'POST' && c.path === path).body;
  assert.deepEqual(body('/git/trees'), { base_tree: 'tree0', tree: [
    { path: 'site/src/content/resume.json', mode: '100644', type: 'blob', sha: 'blob-utf-8' },
    { path: 'site/public/certifications/c.pdf', mode: '100644', type: 'blob', sha: 'blob-base64' }] });
  assert.deepEqual(body('/git/commits'), { message: 'Admin: update skills', tree: 'tree1', parents: ['abc'] });
  assert.deepEqual(body('/git/refs'), { ref: 'refs/heads/admin/edit-x', sha: 'commit1' });
  assert.deepEqual(body('/pulls'), { title: 'Admin: update skills', body: '', head: 'admin/edit-x', base: 'master' });
  assert.ok(calls.every((c) => !['PATCH', 'PUT', 'DELETE'].includes(c.method)));
});

test('when the pull request cannot be opened, the new branch is removed again', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    const path = url.replace('https://api.github.com/repos/o/r', '');
    calls.push(`${init.method} ${path}`);
    if (init.method === 'POST' && path === '/pulls') return { ok: false, status: 403, json: async () => ({ message: 'Resource not accessible' }) };
    return { ok: true, status: 200, json: async () => ({ sha: 's', tree: { sha: 't' } }) };
  };
  const client = createClient({ token: 't', owner: 'o', repo: 'r', fetch });
  await assert.rejects(client.savePullRequest({ baseBranch: 'master', baseSha: 'abc', content: '{}\n', title: 'x', branch: 'admin/edit-x' }),
    (e) => e.status === 403 && /could not be opened/.test(e.message) && !/was left on GitHub/.test(e.message));
  assert.equal(calls.at(-1), 'DELETE /git/refs/heads/admin/edit-x');
});

test('a refused token gives a plain message', async () => {
  const fetch = async () => ({ ok: false, status: 401, json: async () => ({ message: 'Bad credentials' }) });
  await assert.rejects(createClient({ token: 'x', owner: 'o', repo: 'r', fetch }).checkAccess(),
    (e) => e.status === 401 && /token was refused/.test(e.message));
});

// ---- the built page ----

test('the admin page is built, kept out of search engines and out of every other page', () => {
  const pub = makePublicDir({ 'certifications/fixture-cert.pdf': TINY_PDF, 'images/BlackTurtleNeck.jpeg': TINY_PDF });
  const out = buildSite('tests/fixtures/full.fixture.json', pub);
  const html = readPage(out, 'admin/');
  assert.match(html, /<meta name="robots" content="noindex, nofollow"/);
  assert.match(html, /id="admin-app"/);
  assert.match(html, /<script type="module" src="\/_astro\//);
  for (const p of ['/', 'resume/', 'resume/contact/']) {
    const other = readPage(out, p);
    assert.ok(!other.includes('/admin'), `${p} links to the admin page`);
    assert.ok(!other.includes('name="robots"'), `${p} must stay indexable`);
  }
});
