// Tests for the PC side of the commit preview (scripts/preview/install-local.sh, post-commit, push.sh).
// Everything runs in a temp folder: a throwaway clone and a bare repository standing in for the server.
// No network and no real remote is touched.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const previewDir = join(here, '..', 'preview');
const installSh = join(previewDir, 'install-local.sh');
const pushSh = join(previewDir, 'push.sh');

Object.assign(process.env, {
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
});

let tmp, dev, remote;
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const sh = (script, env = {}) => spawnSync('sh', [script], { cwd: dev, encoding: 'utf8', env: { ...process.env, ...env } });
const install = (url = remote) => sh(installSh, { PREVIEW_URL: url });
const hookPath = () => join(dev, '.git', 'hooks', 'post-commit');
const logPath = () => join(dev, '.git', 'preview.log');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const remoteTip = () => {
  try { return git(remote, 'rev-parse', '--verify', '--quiet', 'refs/heads/preview'); } catch { return ''; }
};
async function waitFor(check, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (check()) return true; await sleep(100); }
  return check();
}
function commit(text, ...extra) {
  writeFileSync(join(dev, 'file.txt'), text);
  git(dev, 'add', 'file.txt');
  const started = Date.now();
  const r = spawnSync('git', ['-C', dev, 'commit', ...extra, '-m', text], { encoding: 'utf8' });
  return { status: r.status, ms: Date.now() - started, stderr: r.stderr };
}

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'preview-local-')));
  dev = join(tmp, 'dev'); remote = join(tmp, 'incoming.git');
  execFileSync('git', ['init', '--bare', '-b', 'preview', remote], { stdio: 'pipe' });
  execFileSync('git', ['init', '-b', 'work', dev], { stdio: 'pipe' });
});
afterEach(async () => {
  await sleep(300);   // let a background push let go of its files (Windows)
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('commit reaches the preview remote', async () => {
  const r = install();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(commit('one').status, 0);
  const head = git(dev, 'rev-parse', 'HEAD');
  assert.ok(await waitFor(() => remoteTip() === head), 'the bare repository never received the commit');
  assert.match(readFileSync(logPath(), 'utf8'), new RegExp(`^push ${head} \\d{4}-\\d\\d-\\d\\dT`));
});

test('amended commit reaches the preview remote', async () => {
  install();
  commit('one');
  const first = git(dev, 'rev-parse', 'HEAD');
  assert.ok(await waitFor(() => remoteTip() === first));
  assert.equal(commit('two', '--amend').status, 0);
  const head = git(dev, 'rev-parse', 'HEAD');
  assert.notEqual(head, first);
  assert.ok(await waitFor(() => remoteTip() === head), 'the amended commit never arrived');
});

test('commit succeeds when the remote is unreachable', async () => {
  install(join(tmp, 'no-such-repository.git'));
  const r = commit('one');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.ms < 5000, `commit took ${r.ms} ms`);
  assert.ok(await waitFor(() => existsSync(logPath()) && readFileSync(logPath(), 'utf8').split('\n').filter(Boolean).length > 1),
    'preview.log never recorded the failed push');
});

test('installer refuses to replace a different hook', () => {
  writeFileSync(hookPath(), '#!/bin/sh\necho mine\n');
  const r = install();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /post-commit/);
  assert.equal(readFileSync(hookPath(), 'utf8'), '#!/bin/sh\necho mine\n');
});

test('installer is safe to run twice', () => {
  assert.equal(install().status, 0);
  const again = install();
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(git(dev, 'remote').split('\n'), ['preview']);
  assert.equal(git(dev, 'remote', 'get-url', 'preview'), remote);
});

test('push.sh sends the current commit in the foreground', () => {
  install();
  rmSync(hookPath());            // only push.sh may deliver this commit
  commit('one');
  const r = sh(pushSh);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(remoteTip(), git(dev, 'rev-parse', 'HEAD'));
});

test('push.sh reports failure when the remote is unreachable', () => {
  install(join(tmp, 'no-such-repository.git'));
  rmSync(hookPath());
  commit('one');
  assert.notEqual(sh(pushSh).status, 0);
});
