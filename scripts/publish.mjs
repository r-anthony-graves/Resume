// Timed publish: fetch, build the newest commit in a fresh folder, and only after a good build
// point the live link at it. Any failure leaves the previous live site in place.
// Run it from cron / Task Scheduler every 5 minutes (see scripts/README.md).
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync, closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIN = 60 * 1000;
const IS_WIN = process.platform === 'win32';

export function readConfig(env = process.env) {
  const { RESUME_REPO: repo, RESUME_STATE: state, RESUME_LIVE: live } = env;
  if (!repo || !state || !live) throw new Error('RESUME_REPO, RESUME_STATE and RESUME_LIVE must be set');
  const keep = env.KEEP === undefined || env.KEEP === '' ? 3 : Number(env.KEEP);
  if (!Number.isInteger(keep) || keep < 1) throw new Error('KEEP must be a whole number of 1 or more');
  const ms = (name, dflt) => {
    const v = env[name] === undefined || env[name] === '' ? dflt : Number(env[name]);
    if (!Number.isFinite(v) || v <= 0) throw new Error(`${name} must be a positive number of milliseconds`);
    return v;
  };
  return {
    repo: resolve(repo), state: resolve(state), live: resolve(live),
    branch: env.RESUME_BRANCH || 'master',
    remote: env.RESUME_REMOTE || '',
    buildCmd: env.BUILD_CMD || 'npm run build',
    skipInstall: env.SKIP_INSTALL === '1',
    keep,
    stepTimeoutMs: ms('BUILD_TIMEOUT_MS', 15 * MIN),   // each of npm ci / build
    lockMaxMs: ms('LOCK_MAX_MS', 120 * MIN),           // longer than three timed steps
    env,
  };
}

function gitIn(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8', timeout: 5 * MIN, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },   // never wait for a password prompt
  }).trim();
}

const lastLines = (text, n = 5, max = 400) =>
  String(text ?? '').trim().split(/\r?\n/).slice(-n).join(' | ').slice(0, max);

function gitErrorText(e) {
  return lastLines(`${e.stderr ?? ''}${e.stdout ?? ''}` || e.message);
}

function readState(cfg, name) {
  const f = join(cfg.state, name);
  return existsSync(f) ? readFileSync(f, 'utf8').trim() : '';
}

function say(cfg, sha, result, msg = '') {
  const line = `${new Date().toISOString()} ${sha ? sha.slice(0, 8) : '-'} ${result} ${msg}`.trimEnd();
  appendFileSync(join(cfg.state, 'publish.log'), `${line}\n`);
  return { result, sha, msg };
}

// A directory lock: mkdir either creates it or fails, so two runs cannot both get it.
// A lock older than lockMaxMs belongs to a crashed run. It is renamed away first (only one
// run can win that rename), then a new lock is made, so two runs never clear each other's lock.
// Returns { held: true, stale } or { held: false }.
function acquireLock(cfg) {
  const lock = join(cfg.state, 'lock');
  let stale = false;
  try {
    mkdirSync(lock);
  } catch {
    let age;
    try { age = Date.now() - statSync(lock).mtimeMs; } catch { return { held: false }; }
    if (age < cfg.lockMaxMs) return { held: false };
    const gone = `${lock}.stale-${process.pid}`;
    try { renameSync(lock, gone); } catch { return { held: false }; }
    rmSync(gone, { recursive: true, force: true });
    try { mkdirSync(lock); } catch { return { held: false }; }
    stale = true;
  }
  writeFileSync(join(lock, 'owner'), `${process.pid} ${new Date().toISOString()}\n`);
  return { held: true, stale };
}

function releaseLock(cfg) {
  rmSync(join(cfg.state, 'lock'), { recursive: true, force: true });
}

// The remote the branch comes from: RESUME_REMOTE, else the one the clone's branch tracks, else origin.
// A `preview` branch checked out from the `preview` remote exists only there, not on origin.
function remoteFor(cfg) {
  if (cfg.remote) return cfg.remote;
  let tracked = '';
  try { tracked = gitIn(cfg.repo, ['config', '--get', `branch.${cfg.branch}.remote`]); } catch { /* tracks nothing */ }
  return tracked && tracked !== '.' ? tracked : 'origin';
}

// Bring the server's clone up to <remote>/<branch>, fast-forward only. Returns the commit to build.
function updateClone(cfg) {
  let current;
  try { current = gitIn(cfg.repo, ['symbolic-ref', '--short', 'HEAD']); } catch (e) {
    throw new Error(`cannot read the clone's branch: ${gitErrorText(e)}`);
  }
  if (current !== cfg.branch) {
    throw new Error(`the clone is on '${current}', not '${cfg.branch}'; live site unchanged`);
  }
  const remote = remoteFor(cfg);
  try { gitIn(cfg.repo, ['fetch', remote, cfg.branch]); } catch (e) {
    throw new Error(`git fetch of '${cfg.branch}' from '${remote}' failed: ${gitErrorText(e)}`);
  }
  try { gitIn(cfg.repo, ['merge', '--ff-only', 'FETCH_HEAD']); } catch (e) {
    throw new Error(`cannot fast-forward the clone to ${remote}/${cfg.branch}`
      + ' (remote history was rewritten or the clone has diverged); live site unchanged: ' + gitErrorText(e));
  }
  return gitIn(cfg.repo, ['rev-parse', 'HEAD']);
}

function killTree(child) {
  if (IS_WIN) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } }
}

// Run one shell command with its output sent to a file (not a pipe, so a hung grandchild
// cannot keep us waiting). Kills the whole process tree at the timeout.
function runStep(cfg, command, cwd, outFile) {
  return new Promise((resolveStep) => {
    const fd = openSync(outFile, 'a');
    let timedOut = false;
    const child = spawn(command, {
      cwd, shell: true, env: cfg.env, stdio: ['ignore', fd, fd], detached: !IS_WIN, windowsHide: true,
    });
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, cfg.stepTimeoutMs);
    const done = (code, err) => {
      clearTimeout(timer);
      closeSync(fd);
      resolveStep({ ok: code === 0 && !timedOut && !err, code, timedOut, err });
    };
    child.on('error', (err) => done(null, err));
    child.on('exit', (code) => done(code));
  });
}

// Swap the live link to a finished build. The new link is made next to the live one under a
// temporary name. On Linux the rename replaces the old link in one atomic step. Windows will not
// rename over a directory junction, so there the old link is moved aside first (two quick renames,
// and the old link is put back if the second one fails).
function swapLink(link, target) {
  const tmp = `${link}.new`;
  const old = `${link}.old`;
  checkLivePath(link);
  removeLink(tmp);
  removeLink(old);
  makeLink(tmp, target);
  try {
    renameSync(tmp, link);
    return;
  } catch (e) {
    if (!existsSync(link) && !isLink(link)) { removeLink(tmp); throw e; }
  }
  renameSync(link, old);
  try {
    renameSync(tmp, link);
  } catch (e) {
    renameSync(old, link);
    removeLink(tmp);
    throw e;
  }
  removeLink(old);
}

// 'junction' needs no admin rights on Windows; it is ignored on Linux (an ordinary symlink).
function makeLink(link, target) {
  symlinkSync(target, link, 'junction');
}

// Under the lock, before deciding anything: fail fast if the live path is a real folder, and
// bring back a missing live link (crash between the two Windows renames, or deleted by hand).
// Returns a short note of what was repaired, or ''.
function prepareLive(cfg) {
  checkLivePath(cfg.live);
  if (existsSync(cfg.live)) return '';
  const old = `${cfg.live}.old`;
  if (isLink(old) && existsSync(old)) {
    removeLink(cfg.live);   // a dangling link, if any
    renameSync(old, cfg.live);
    return 'repaired the live link from the previous link (live.old)';
  }
  const last = readState(cfg, 'last_published');
  const target = join(cfg.state, 'builds', last);
  if (last && existsSync(target)) {
    removeLink(cfg.live);
    makeLink(cfg.live, target);
    return `repaired the missing live link (pointed at build ${last.slice(0, 8)})`;
  }
  return '';
}

// The live path may be missing or a link. A real folder or file there is never touched.
function checkLivePath(link) {
  if (existsSync(link) && !isLink(link)) {
    throw new Error(`the live path ${link} exists and is not a link; refusing to replace it`);
  }
}

function isLink(p) {
  try { return lstatSync(p).isSymbolicLink(); } catch { return false; }
}

function removeLink(p) {
  if (isLink(p)) { try { unlinkSync(p); } catch { rmSync(p, { recursive: true, force: true }); } }
}

// Newest first, ordered by the publish history (a text file, one commit per line).
function prune(cfg, buildsDir, current) {
  const history = readState(cfg, 'history').split('\n').filter(Boolean).reverse();
  const keepSet = new Set([...new Set([current, ...history])].slice(0, cfg.keep));
  for (const name of readdirSync(buildsDir)) {
    if (!keepSet.has(name)) rmSync(join(buildsDir, name), { recursive: true, force: true });
  }
}

function describeFailure(label, r) {
  if (r.timedOut) return `${label} timed out`;
  if (r.err) return `${label} could not start: ${r.err.message}`;
  return `${label} exited with code ${r.code}`;
}

// Install (unless skipped) and build inside the fresh work folder. Returns an error text or ''.
async function installAndBuild(cfg, work) {
  const outFile = join(cfg.state, 'build.log');
  writeFileSync(outFile, '');
  const steps = [];
  if (!cfg.skipInstall) {
    for (const d of ['scripts', 'site']) steps.push([`npm ci (${d})`, 'npm ci', join(work, d)]);
  }
  steps.push(['build', cfg.buildCmd, join(work, 'site')]);
  for (const [label, cmd, cwd] of steps) {
    const r = await runStep(cfg, cmd, cwd, outFile);
    if (!r.ok) return `${describeFailure(label, r)}: ${lastLines(readFileSync(outFile, 'utf8'))}`;
  }
  if (!existsSync(join(work, 'site', 'dist', 'index.html'))) return 'the build made no dist/index.html';
  return '';
}

function addWorktree(cfg, work, sha) {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(dirname(work), { recursive: true });
  gitIn(cfg.repo, ['worktree', 'prune']);
  gitIn(cfg.repo, ['worktree', 'add', '--detach', work, sha]);
}

function removeWorktree(cfg, work) {
  try { gitIn(cfg.repo, ['worktree', 'remove', '--force', work]); } catch { rmSync(work, { recursive: true, force: true }); }
  try { gitIn(cfg.repo, ['worktree', 'prune']); } catch { /* nothing to prune */ }
}

// Copy the finished dist next to the other builds under a temp name, then rename it into place,
// so the live link can only ever point at a complete folder.
function storeBuild(cfg, work, sha) {
  const buildsDir = join(cfg.state, 'builds');
  const tmp = join(buildsDir, `.tmp-${sha}`);
  const dest = join(buildsDir, sha);
  mkdirSync(buildsDir, { recursive: true });
  rmSync(tmp, { recursive: true, force: true });
  cpSync(join(work, 'site', 'dist'), tmp, { recursive: true });
  rmSync(dest, { recursive: true, force: true });
  renameSync(tmp, dest);
  return { buildsDir, dest };
}

export async function publish(env = process.env) {
  const cfg = readConfig(env);
  mkdirSync(cfg.state, { recursive: true });
  const lock = acquireLock(cfg);
  if (!lock.held) return say(cfg, '', 'busy', 'another run holds the lock');
  let work = '';
  let sha = '';
  try {
    if (lock.stale) say(cfg, '', 'note', 'cleared a stale lock left by a crashed run');
    try {
      const note = prepareLive(cfg);
      if (note) say(cfg, '', 'note', note);
    } catch (e) { return say(cfg, '', 'failed', e.message); }
    try { sha = updateClone(cfg); } catch (e) { return say(cfg, '', 'failed', e.message); }
    if (sha === readState(cfg, 'last_published')) return say(cfg, sha, 'unchanged');
    if (sha === readState(cfg, 'last_failed')) return say(cfg, sha, 'skipped-failed', 'waiting for a newer commit');

    work = join(cfg.state, 'work', sha.slice(0, 12));
    try { addWorktree(cfg, work, sha); } catch (e) { return say(cfg, sha, 'failed', `worktree: ${gitErrorText(e)}`); }

    const problem = await installAndBuild(cfg, work);
    if (problem) {
      writeFileSync(join(cfg.state, 'last_failed'), sha);
      return say(cfg, sha, 'failed', problem);
    }
    // Only now, after a good build, can the live pointer move.
    try {
      const { buildsDir, dest } = storeBuild(cfg, work, sha);
      swapLink(cfg.live, dest);
      writeFileSync(join(cfg.state, 'last_published'), sha);
      appendFileSync(join(cfg.state, 'history'), `${sha}\n`);
      rmSync(join(cfg.state, 'last_failed'), { force: true });
      prune(cfg, buildsDir, sha);
    } catch (e) {
      return say(cfg, sha, 'failed', `could not publish: ${lastLines(e.message)}`);
    }
    return say(cfg, sha, 'published');
  } finally {
    if (work) removeWorktree(cfg, work);
    releaseLock(cfg);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  publish().then((r) => {
    console.log(`${r.result} ${r.sha ? r.sha.slice(0, 8) : ''}${r.msg && r.result === 'failed' ? ` ${r.msg.slice(0, 200)}` : ''}`.trim());
    process.exit(r.result === 'failed' ? 1 : 0);
  }, (e) => {
    console.error(e.message);
    process.exit(1);
  });
}
