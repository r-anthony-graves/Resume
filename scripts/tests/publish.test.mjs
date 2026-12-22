// Tests for scripts/publish.mjs. Everything runs against throwaway git repositories in a temp folder:
// a bare "origin", a "dev" clone that makes commits, and a "server clone" that publish.mjs updates.
// The build command is a tiny fake node script, so no network, no npm, no browser and no real repo is touched.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, utimesSync,
  lstatSync, readlinkSync, realpathSync, renameSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const publishJs = join(dirname(fileURLToPath(import.meta.url)), '..', 'publish.mjs');

// A committer identity for the temp repos, set here so no global git config is needed.
Object.assign(process.env, {
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
});

const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
let root, origin, dev, repo, state, live, countFile, pidFile;

// The fake build. It reads content.txt from its working directory (the fresh build folder's site/).
//   FAIL    exits 1 without writing anything
//   PARTIAL writes dist/index.html and THEN exits 1 (a half-built folder)
//   NODIST  exits 0 but writes no dist/index.html
//   HANG    records its pid and sleeps far longer than any test timeout
//   other   writes dist/index.html containing the text
const MAKE_DIST = `import { readFileSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
const c = readFileSync('content.txt', 'utf8').trim();
if (process.env.COUNTFILE) appendFileSync(process.env.COUNTFILE, 'x\\n');
if (c === 'FAIL') { console.error('boom'); process.exit(1); }
if (c === 'PARTIAL') { mkdirSync('dist', { recursive: true }); writeFileSync('dist/index.html', 'half'); process.exit(1); }
if (c === 'NODIST') process.exit(0);
if (c === 'HANG') { writeFileSync(process.env.PIDFILE, String(process.pid)); setTimeout(() => {}, 120000); }
else { mkdirSync('dist', { recursive: true }); writeFileSync('dist/index.html', c); }
`;

function commit(text) {
  writeFileSync(join(dev, 'site', 'content.txt'), text);
  git(dev, 'add', 'site/content.txt');
  git(dev, 'commit', '-m', `c ${text}`);
  git(dev, 'push', origin, 'HEAD:master');
}
function run(extraEnv = {}) {
  return spawnSync(process.execPath, [publishJs], { encoding: 'utf8', env: { ...process.env,
    RESUME_REPO: repo, RESUME_STATE: state, RESUME_LIVE: live, RESUME_BRANCH: 'master',
    BUILD_CMD: 'node make-dist.mjs', SKIP_INSTALL: '1', COUNTFILE: countFile, PIDFILE: pidFile, ...extraEnv } });
}
const liveText = () => readFileSync(join(live, 'index.html'), 'utf8');
const log = () => readFileSync(join(state, 'publish.log'), 'utf8');
const builds = () => (existsSync(countFile) ? readFileSync(countFile, 'utf8').split('\n').filter(Boolean).length : 0);
const liveTarget = () => readlinkSync(live);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const leftovers = () => readdirSync(root).filter((n) => /^live\.(new|old)/.test(n));

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'publish-')));
  origin = join(root, 'origin.git'); dev = join(root, 'dev'); repo = join(root, 'server-clone');
  state = join(root, 'state'); live = join(root, 'live');
  countFile = join(root, 'count.txt'); pidFile = join(root, 'pid.txt');
  execFileSync('git', ['init', '--bare', '-b', 'master', origin], { stdio: 'pipe' });
  mkdirSync(join(dev, 'site'), { recursive: true });
  execFileSync('git', ['init', '-b', 'master', dev], { stdio: 'pipe' });
  writeFileSync(join(dev, 'site', 'make-dist.mjs'), MAKE_DIST);
  git(dev, 'add', 'site/make-dist.mjs');
  commit('version one');
  execFileSync('git', ['clone', origin, repo], { stdio: 'pipe' });
});

afterEach(() => {
  if (existsSync(pidFile)) {
    const pid = Number(readFileSync(pidFile, 'utf8'));
    if (alive(pid)) try { process.kill(pid); } catch { /* already gone */ }
  }
  rmSync(root, { recursive: true, force: true });
});

test('the first run publishes the newest commit and leaves no lock or temp links behind', () => {
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^published /);
  assert.equal(liveText(), 'version one');
  assert.match(log(), /published/);
  assert.equal(existsSync(join(state, 'lock')), false);
  assert.deepEqual(leftovers(), []);
  assert.equal(lstatSync(live).isSymbolicLink(), true);
});

test('a second run with nothing new does nothing', () => {
  run();
  const r = run();
  assert.match(r.stdout, /unchanged/);
  assert.equal(r.status, 0);
  assert.equal((log().match(/published/g) || []).length, 1);
  assert.equal(builds(), 1);
});

test('a new commit replaces the live site and the older build stays for rollback', () => {
  run();
  commit('version two');
  assert.equal(run().status, 0);
  assert.equal(liveText(), 'version two');
  assert.equal(readdirSync(join(state, 'builds')).length, 2);
});

test('a commit that fails to build leaves the old site up, the pointer untouched, and exits 1', () => {
  run();
  const before = liveTarget();
  commit('FAIL');
  const r = run();
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^failed /);
  assert.equal(liveText(), 'version one');
  assert.equal(liveTarget(), before);
  assert.match(log(), /failed/);
  assert.equal(existsSync(join(state, 'lock')), false);
  assert.deepEqual(leftovers(), []);
});

test('a half-built dist from a build that exits non-zero is never published', () => {
  commit('PARTIAL');
  const r = run();
  assert.equal(r.status, 1);
  assert.equal(existsSync(live), false);
  const b = join(state, 'builds');
  assert.deepEqual(existsSync(b) ? readdirSync(b) : [], []);
});

test('a build that exits 0 but makes no dist/index.html is a failure', () => {
  commit('NODIST');
  const r = run();
  assert.equal(r.status, 1);
  assert.equal(existsSync(live), false);
  assert.match(log(), /failed .*index\.html/);
});

test('the same bad commit is not rebuilt every time, and a fix is picked up', () => {
  run();
  commit('FAIL');
  run();
  assert.equal(builds(), 2);
  const again = run();
  assert.match(again.stdout, /skipped-failed/);
  assert.equal(again.status, 0);
  assert.equal(builds(), 2, 'the failed commit must not be built again');
  commit('fixed');
  assert.equal(run().status, 0);
  assert.equal(liveText(), 'fixed');
});

test('a held lock makes the run stop without touching anything', () => {
  mkdirSync(join(state, 'lock'), { recursive: true });
  const r = run();
  assert.match(r.stdout, /busy/);
  assert.equal(r.status, 0);
  assert.equal(existsSync(live), false);
  assert.equal(builds(), 0);
  assert.equal(existsSync(join(state, 'lock')), true, 'the other run still owns its lock');
});

test('a stale lock from a crashed run is cleared and the run goes ahead', () => {
  const lock = join(state, 'lock');
  mkdirSync(lock, { recursive: true });
  const old = new Date(Date.now() - 3 * 60 * 60 * 1000);
  utimesSync(lock, old, old);
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^published /);
  assert.equal(liveText(), 'version one');
  assert.match(log(), /stale lock/);
  assert.equal(existsSync(lock), false);
});

test('only the newest KEEP builds are kept, and they are the newest commits', () => {
  for (const t of ['a', 'b', 'c', 'd', 'e']) { commit(t); assert.equal(run({ KEEP: '3' }).status, 0); }
  const kept = readdirSync(join(state, 'builds')).sort();
  const newest = ['HEAD', 'HEAD~1', 'HEAD~2'].map((r) => git(dev, 'rev-parse', r)).sort();
  assert.deepEqual(kept, newest);
  assert.equal(liveText(), 'e');
});

test('an invalid KEEP stops before anything is built', () => {
  for (const bad of ['0', 'abc', '-1']) {
    const r = run({ KEEP: bad });
    assert.equal(r.status, 1, `KEEP=${bad}`);
    assert.match(r.stderr, /KEEP/);
  }
  assert.equal(builds(), 0);
  assert.equal(existsSync(live), false);
});

test('missing configuration is reported and nothing runs', () => {
  const r = run({ RESUME_LIVE: '' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /RESUME_REPO, RESUME_STATE and RESUME_LIVE/);
  assert.equal(builds(), 0);
});

test('a build that hangs is killed at the timeout, counts as a failure, and the old site stays', () => {
  run();
  const before = liveTarget();
  commit('HANG');
  const started = Date.now();
  const r = run({ BUILD_TIMEOUT_MS: '4000' });
  assert.equal(r.status, 1);
  assert.ok(Date.now() - started < 60000, 'the run must not wait for the hanging build');
  assert.match(log(), /timed out/);
  assert.equal(liveText(), 'version one');
  assert.equal(liveTarget(), before);
  assert.equal(existsSync(pidFile), true, 'the fake build did start');
  assert.equal(alive(Number(readFileSync(pidFile, 'utf8'))), false, 'the hung build process was killed');
  assert.equal(existsSync(join(state, 'lock')), false);
  const again = run();
  assert.match(again.stdout, /skipped-failed/);
});

test('rewritten remote history fails safely (fast-forward only) and the live site is unchanged', () => {
  commit('version two');
  run();
  const before = liveTarget();
  git(dev, 'reset', '--hard', 'HEAD~1');
  // A different file than content.txt, so a plain merge would succeed and the test can tell it from ff-only.
  writeFileSync(join(dev, 'site', 'other.txt'), 'rewritten');
  git(dev, 'add', 'site/other.txt');
  git(dev, 'commit', '-m', 'rewritten');
  git(dev, 'push', '--force', origin, 'HEAD:master');
  const r = run();
  assert.equal(r.status, 1);
  assert.match(log(), /fast-forward/);
  assert.equal(liveText(), 'version two');
  assert.equal(liveTarget(), before);
  assert.equal(existsSync(join(state, 'lock')), false);
});

test('a real folder at the live path is never deleted or replaced', () => {
  mkdirSync(live);
  writeFileSync(join(live, 'keep.txt'), 'precious');
  const r = run();
  assert.equal(r.status, 1);
  assert.equal(readFileSync(join(live, 'keep.txt'), 'utf8'), 'precious');
  assert.equal(lstatSync(live).isSymbolicLink(), false);
  assert.match(log(), /not a link/);
  assert.deepEqual(leftovers(), []);
});

test('the server clone is only fast-forwarded to the published commit', () => {
  commit('version two');
  run();
  assert.equal(git(repo, 'rev-parse', 'HEAD'), git(dev, 'rev-parse', 'HEAD'));
  assert.equal(git(repo, 'status', '--porcelain'), '');
});

test('a missing live link is put back (deleted by hand) and the run is still unchanged', () => {
  run();
  const target = liveTarget();
  rmSync(live, { recursive: true, force: true });   // removes the link only; the build folder stays
  assert.equal(existsSync(live), false);
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^unchanged /);
  assert.equal(lstatSync(live).isSymbolicLink(), true);
  assert.equal(liveTarget(), target);
  assert.equal(liveText(), 'version one');
  assert.match(log(), /repaired/);
  assert.equal(builds(), 1, 'repairing must not rebuild');
});

test('a live link left as live.old by a crash during the swap is restored', () => {
  run();
  const target = liveTarget();
  renameSync(live, `${live}.old`);   // what a crash between the two Windows renames leaves
  assert.equal(existsSync(live), false);
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^unchanged /);
  assert.equal(liveTarget(), target);
  assert.equal(liveText(), 'version one');
  assert.deepEqual(leftovers(), []);
  assert.match(log(), /repaired/);
});

test('a dangling live.old with no build to point at does not crash the run', () => {
  run();
  renameSync(live, `${live}.old`);
  rmSync(join(state, 'builds'), { recursive: true, force: true });
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^unchanged /);
  assert.equal(existsSync(live), false);
  assert.equal(existsSync(join(state, 'lock')), false);
});

test('a real folder at the live path fails fast: the build command is never run', () => {
  mkdirSync(live);
  writeFileSync(join(live, 'keep.txt'), 'precious');
  const r = run();
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^failed /);
  assert.match(log(), /not a link/);
  assert.equal(builds(), 0, 'the fake build writes the marker file when it runs');
  assert.equal(existsSync(join(state, 'work')), false, 'no work folder was made');
  assert.equal(readFileSync(join(live, 'keep.txt'), 'utf8'), 'precious');
  assert.equal(existsSync(join(state, 'lock')), false);
});

test('a branch that lives on another remote is fetched from there, not from origin', () => {
  const other = join(root, 'preview.git');
  execFileSync('git', ['init', '--bare', '-b', 'preview', other], { stdio: 'pipe' });
  git(dev, 'push', other, 'HEAD:preview');
  git(repo, 'remote', 'add', 'preview', other);
  git(repo, 'fetch', 'preview');
  git(repo, 'checkout', '-b', 'preview', 'preview/preview');
  writeFileSync(join(dev, 'site', 'content.txt'), 'from preview');
  git(dev, 'commit', '-am', 'preview only');
  git(dev, 'push', other, 'HEAD:preview');

  const r = run({ RESUME_BRANCH: 'preview' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(liveText(), 'from preview');

  // Without tracking it falls back to origin, says where it looked, and RESUME_REMOTE settles it.
  git(repo, 'branch', '--unset-upstream');
  assert.match(run({ RESUME_BRANCH: 'preview' }).stdout, /'preview' from 'origin' failed/);
  assert.match(run({ RESUME_BRANCH: 'preview', RESUME_REMOTE: 'preview' }).stdout, /unchanged/);
});
