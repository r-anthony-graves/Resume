// Tests for the server side of the commit preview (scripts/preview/setup-server.sh, post-receive,
// build-preview.sh). Everything runs in a temp folder against throwaway git repositories and a fake
// build, so no network, no npm, no browser, no nginx and no real /srv/resume path is touched.
// Linux only: the wrapper needs flock, which Git Bash on Windows does not have. Run it on the server.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const setupSh = join(here, '..', 'preview', 'setup-server.sh');
const publishJs = join(here, '..', 'publish.mjs');
const hasFlock = spawnSync('flock', ['--version'], { stdio: 'ignore' }).status === 0;
const opts = { skip: hasFlock ? false : 'needs flock (run on the Linux server)' };

Object.assign(process.env, {
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
});

// The fake build, run in the fresh build folder's site/. content.txt decides what happens:
//   FAIL      prints "boom" to stderr and exits 1
//   SLOW ...  waits 1.5 s, then builds like any other text
//   other     writes dist/index.html containing the text
const MAKE_DIST = `import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
const c = readFileSync('content.txt', 'utf8').trim();
if (c === 'FAIL') { console.error('boom'); process.exit(1); }
const done = () => { mkdirSync('dist', { recursive: true }); writeFileSync('dist/index.html', c); };
if (c.startsWith('SLOW')) setTimeout(done, 1500); else done();
`;

let tmp, root, dev, env;
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const setup = () => spawnSync('bash', [setupSh], { encoding: 'utf8', env });
const liveText = () => readFileSync(join(root, 'live', 'index.html'), 'utf8');
const status = () => readFileSync(join(root, 'status', 'index.txt'), 'utf8');
const head = () => git(dev, 'rev-parse', 'HEAD');

function write(text) {
  writeFileSync(join(dev, 'site', 'content.txt'), text);
  git(dev, 'add', 'site/content.txt');
}
function commit(text) { write(text); git(dev, 'commit', '-m', `c ${text}`); }
const pushArgs = () => ['-C', dev, 'push', '--force', join(root, 'incoming.git'), 'HEAD:refs/heads/preview'];
const push = () => spawnSync('git', pushArgs(), { encoding: 'utf8', env });
const pushAsync = () => new Promise((resolve) => {
  spawn('git', pushArgs(), { env, stdio: 'ignore' }).on('exit', (code) => resolve(code));
});

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'preview-')));
  root = join(tmp, 'preview'); dev = join(tmp, 'dev');
  env = { ...process.env, PREVIEW_ROOT: root, PREVIEW_SKIP_NGINX: '1', PUBLISH_SCRIPT: publishJs,
    BUILD_CMD: 'node make-dist.mjs', SKIP_INSTALL: '1' };
  mkdirSync(join(dev, 'site'), { recursive: true });
  execFileSync('git', ['init', '-b', 'work', dev], { stdio: 'pipe' });
  writeFileSync(join(dev, 'site', 'make-dist.mjs'), MAKE_DIST);
  git(dev, 'add', 'site/make-dist.mjs');
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

test('new commit is built and shown', opts, () => {
  assert.equal(setup().status, 0);
  assert.match(status(), /^result: no build yet$/m);
  commit('marker A');
  const r = push();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(liveText(), 'marker A');
  assert.match(status(), new RegExp(`^commit: ${head()}$`, 'm'));
  assert.match(status(), /^result: published$/m);
  assert.match(status(), /^time: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/m);
});

test('amended commit replaces the preview', opts, () => {
  setup(); commit('marker A'); push();
  const first = head();
  write('marker B');
  git(dev, 'commit', '--amend', '-m', 'c marker B');
  assert.notEqual(head(), first);
  assert.equal(push().status, 0);
  assert.equal(liveText(), 'marker B');
  assert.match(status(), new RegExp(`^commit: ${head()}$`, 'm'));
  assert.match(status(), /^result: published$/m);
});

test('failed build keeps the old preview', opts, () => {
  setup(); commit('marker A'); push();
  commit('FAIL');
  assert.equal(push().status, 0, 'the push itself still succeeds');
  assert.equal(liveText(), 'marker A');
  assert.match(status(), new RegExp(`^commit: ${head()}$`, 'm'));
  assert.match(status(), /^result: failed$/m);
  assert.match(status(), /boom/);
});

test('two pushes at once both finish', opts, async () => {
  setup();
  commit('SLOW C');
  const first = pushAsync();
  await new Promise((r) => setTimeout(r, 500));
  commit('marker D');
  const second = pushAsync();
  assert.deepEqual(await Promise.all([first, second]), [0, 0]);
  assert.equal(liveText(), 'marker D');
  assert.match(status(), new RegExp(`^commit: ${head()}$`, 'm'));
});

test('setup is safe to run twice', opts, () => {
  setup(); commit('marker A'); push();
  const before = status();
  const again = setup();
  assert.equal(again.status, 0, again.stderr);
  assert.equal(liveText(), 'marker A');
  assert.equal(status(), before);
  commit('marker E');
  assert.equal(push().status, 0);
  assert.equal(liveText(), 'marker E');
});
