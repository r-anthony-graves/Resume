import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdmin, saveToGit, version } from '../admin.mjs';

const site = resolve(dirname(fileURLToPath(import.meta.url)), '../../site');
const CONTENT = 'site/src/content/resume.json';
let root, server, calls, deployResult;

const content = () => readFileSync(join(root, CONTENT), 'utf8');
const style = () => JSON.parse(content()).settings?.resume_style;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'admin-'));
  mkdirSync(join(root, 'site/src/content'), { recursive: true });
  cpSync(join(site, 'src/content/resume.schema.json'), join(root, 'site/src/content/resume.schema.json'));
  const data = JSON.parse(readFileSync(join(site, 'tests/fixtures/empty.fixture.json'), 'utf8'));
  data.settings = { resume_style: 'profile' };
  writeFileSync(join(root, CONTENT), JSON.stringify(data, null, 2) + '\n');
  mkdirSync(join(root, 'pages/admin/styles'), { recursive: true });
  writeFileSync(join(root, 'pages/admin/styles/index.html'), 'styles page');
  writeFileSync(join(root, 'secret.txt'), 'secret');
  calls = [];
  deployResult = async () => ({ ok: true, output: '' });
  server = createAdmin({
    root, siteDir: () => join(root, 'pages'),
    deploy: () => { calls.push(['deploy', style()]); return deployResult(); },
    save: (paths, message) => { calls.push(['save', paths, message]); return ''; },
    rebuild: async () => { calls.push(['rebuild']); return { ok: true }; },
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
});
afterEach(async () => { await new Promise((r) => server.close(r)); rmSync(root, { recursive: true, force: true }); });

// A raw request, so the path, Host and Origin go out exactly as written.
function call(method, path, body, headers = {}) {
  const port = server.address().port;
  const own = { Host: `localhost:${port}`, ...(method === 'POST' ? { Origin: `http://localhost:${port}`, 'Content-Type': 'application/json' } : {}) };
  return new Promise((done, fail) => {
    const req = request({ port, host: '127.0.0.1', method, path, agent: false, headers: { ...own, ...headers } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => { let json; try { json = JSON.parse(text); } catch { /* a page */ } done({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    req.on('error', fail);
    req.end(body && JSON.stringify(body));
  });
}

test('setting a style writes it, deploys, then records it in git', async () => {
  const r = await call('POST', '/api/admin/style', { style: 'bento' });
  assert.equal(r.status, 200, r.text);
  assert.equal(style(), 'bento');
  assert.deepEqual(calls, [['deploy', 'bento'], ['save', [CONTENT], 'content: set the résumé style to bento'], ['rebuild']]);
});

test('a failed upload puts the file back, says why and records nothing', async () => {
  const before = content();
  deployResult = async () => ({ ok: false, output: 'Building...\nIONOS refused the user name or password in ionos/.env.\n' });
  const r = await call('POST', '/api/admin/style', { style: 'bento' });
  assert.equal(r.status, 502);
  assert.match(r.json.message, /refused the user name or password/);
  assert.equal(content(), before);
  assert.deepEqual(calls.map((c) => c[0]), ['deploy']);
});

test('unknown styles are refused', async () => {
  assert.equal((await call('POST', '/api/admin/style', { style: 'nope' })).status, 400);
  assert.deepEqual(calls, []);
});

test('only one change is published at a time', async () => {
  let finish;
  deployResult = () => new Promise((r) => { finish = () => r({ ok: true, output: '' }); });
  const first = call('POST', '/api/admin/style', { style: 'bento' });
  while (!finish) await new Promise((r) => setTimeout(r, 5));
  assert.equal((await call('POST', '/api/admin/style', { style: 'board' })).status, 409);
  finish();
  assert.equal((await first).status, 200);
  assert.equal(style(), 'bento');
});

test('other websites cannot call it', async () => {
  const post = (h) => call('POST', '/api/admin/style', { style: 'bento' }, h);
  assert.equal((await post({ Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post({ 'Content-Type': 'text/plain' })).status, 403);
  assert.equal((await post({ Host: 'evil.example' })).status, 403);
  assert.equal((await call('GET', '/api/admin', null, { Host: 'evil.example' })).status, 403);
  assert.deepEqual(calls, []);
});

test('pages come only from the built site', async () => {
  assert.equal((await call('GET', '/admin/styles/')).text, 'styles page');
  assert.equal((await call('GET', '/')).headers.location, '/admin/styles/');
  for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/nope']) assert.equal((await call('GET', p)).status, 404, p);
});

test('saving content writes the text and uploads, and refuses stale, invalid or misplaced data', async () => {
  const info = (await call('GET', '/api/admin')).json;
  assert.equal(info.local, true);
  assert.equal(info.version, version(content()));
  const before = content();
  const data = JSON.parse(info.text);
  data.personal_info.first_name = 'Changed';
  const edit = { version: info.version, content: JSON.stringify(data, null, 2) + '\n', title: 'Admin: test', uploads: [] };
  const up = (folder, name) => ({ ...edit, uploads: [{ folder, name, base64: 'aGk=' }] });

  assert.equal((await call('POST', '/api/admin/content', { ...edit, version: 'old' })).status, 409);
  assert.equal((await call('POST', '/api/admin/content', { ...edit, content: '{}' })).status, 400);
  assert.equal((await call('POST', '/api/admin/content', up('projects', '../x.png'))).status, 400);
  assert.equal((await call('POST', '/api/admin/content', up('constructor', 'x.png'))).status, 400);
  assert.equal(content(), before);
  assert.deepEqual(calls, []);

  const r = await call('POST', '/api/admin/content', up('projects', 'x.png'));
  assert.equal(r.status, 200, r.text);
  assert.equal(content(), edit.content);
  assert.equal(readFileSync(join(root, 'site/public/projects/x.png'), 'utf8'), 'hi');
  assert.deepEqual(calls[1], ['save', [CONTENT, 'site/public/projects/x.png'], 'Admin: test']);
});

test('a failed save removes a new upload again', async () => {
  const info = (await call('GET', '/api/admin')).json;
  deployResult = async () => ({ ok: false, output: 'no' });
  await call('POST', '/api/admin/content', { version: info.version, content: info.text, uploads: [{ folder: 'projects', name: 'x.png', base64: 'aGk=' }] });
  assert.ok(!existsSync(join(root, 'site/public/projects/x.png')));
});

test('saveToGit commits only the given files and pushes master; other branches are left alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'admin-git-'));
  try {
    const work = join(dir, 'work');
    const git = (...a) => execFileSync('git', a, { cwd: work, encoding: 'utf8', stdio: 'pipe' }).trim();
    execFileSync('git', ['init', '-q', '--bare', '-b', 'master', join(dir, 'origin')]);
    execFileSync('git', ['init', '-q', '-b', 'master', work]);
    git('config', 'user.name', 'T'); git('config', 'user.email', 't@example.com'); git('config', 'commit.gpgsign', 'false');
    git('remote', 'add', 'origin', join(dir, 'origin'));
    writeFileSync(join(work, 'a'), '1'); writeFileSync(join(work, 'b'), '1');
    git('add', '.'); git('commit', '-qm', 'first'); git('push', '-q', 'origin', 'master');

    writeFileSync(join(work, 'a'), '2'); writeFileSync(join(work, 'b'), '2');
    assert.equal(saveToGit(work, ['a'], 'change a'), '');
    assert.equal(git('ls-remote', 'origin', 'master').split('\t')[0], git('rev-parse', 'HEAD'));
    assert.equal(git('status', '--porcelain'), 'M b');

    const same = git('rev-parse', 'HEAD');
    assert.equal(saveToGit(work, ['a'], 'published again, nothing changed'), '');
    assert.equal(git('rev-parse', 'HEAD'), same);

    git('commit', '-qam', 'own work'); writeFileSync(join(work, 'a'), '3');
    assert.match(saveToGit(work, ['a'], 'x'), /not pushed/);

    git('checkout', '-qb', 'other'); writeFileSync(join(work, 'a'), '4');
    const head = git('rev-parse', 'HEAD');
    assert.match(saveToGit(work, ['a'], 'x'), /on the branch other/);
    assert.equal(git('rev-parse', 'HEAD'), head);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
