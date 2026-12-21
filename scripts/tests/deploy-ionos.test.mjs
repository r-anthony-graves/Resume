import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fingerprint, readSettings, listLocal, planMirror, publicFiles, installedBrowser, DEFAULT_ENDPOINT } from '../deploy-ionos.mjs';

test('fingerprint matches the OpenSSH SHA256 format (base64, no padding)', () => {
  const key = Buffer.from('made-up host key');
  const expected = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
  assert.equal(fingerprint(key), expected);
  assert.ok(!fingerprint(key).endsWith('='));
});

test('settings: host, user and password are required; the rest has defaults', () => {
  const none = readSettings({});
  assert.equal(none.ok, false);
  assert.deepEqual(none.missing, ['IONOS_SFTP_HOST', 'IONOS_SFTP_USER', 'IONOS_SFTP_PASSWORD']);
  const r = readSettings({ IONOS_SFTP_HOST: 'h', IONOS_SFTP_USER: 'u', IONOS_SFTP_PASSWORD: 'p' });
  assert.equal(r.ok, true);
  assert.equal(r.settings.port, 22);
  assert.equal(r.settings.siteDir, '/resume/site');
  assert.equal(r.settings.endpoint, DEFAULT_ENDPOINT);
  assert.equal(r.settings.fingerprint, '');
});

test('settings: a trailing slash on the remote folder is dropped', () => {
  const r = readSettings({ IONOS_SFTP_HOST: 'h', IONOS_SFTP_USER: 'u', IONOS_SFTP_PASSWORD: 'p', IONOS_REMOTE_DIR: '/web/' });
  assert.equal(r.settings.siteDir, '/web/site');
});

test('listLocal returns sorted POSIX paths, dotfiles included', () => {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-'));
  try {
    mkdirSync(join(dir, 'resume'));
    writeFileSync(join(dir, 'index.html'), '');
    writeFileSync(join(dir, '.htaccess'), '');
    writeFileSync(join(dir, 'resume', 'index.html'), '');
    assert.deepEqual(listLocal(dir), ['.htaccess', 'index.html', 'resume/index.html']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('planMirror uploads everything and removes only what the build no longer has', () => {
  const plan = planMirror(
    ['index.html', 'resume/index.html', '_astro/a.css'],
    ['index.html', 'old/page.html', '_astro/old.css', 'resume/index.html'],
    ['old', '_astro', 'resume', 'old/deep'],
  );
  assert.deepEqual(plan.upload, ['index.html', 'resume/index.html', '_astro/a.css']);
  assert.deepEqual(plan.deleteFiles, ['old/page.html', '_astro/old.css']);
  assert.deepEqual(plan.deleteDirs, ['old/deep', 'old'], 'deepest first, kept folders untouched');
});

test('the admin pages are never uploaded, and copies already online are removed', () => {
  const files = publicFiles(['admin/index.html', 'admin/styles/bento/index.html', 'index.html', 'resume/index.html']);
  assert.deepEqual(files, ['index.html', 'resume/index.html']);
  const plan = planMirror(files, ['index.html', 'admin/index.html', 'admin/styles/index.html'], ['admin', 'admin/styles', 'resume']);
  assert.deepEqual(plan.deleteFiles, ['admin/index.html', 'admin/styles/index.html']);
  assert.deepEqual(plan.deleteDirs, ['admin/styles', 'admin']);
});

test('installedBrowser finds Edge, then Chrome, or nothing', () => {
  const env = { 'ProgramFiles(x86)': 'C:\\PF86', ProgramFiles: 'C:\\PF' };
  assert.match(installedBrowser(env, () => true), /^C:\\PF86\\Microsoft\\Edge\\.*msedge\.exe$/);
  assert.match(installedBrowser(env, (p) => p.includes('chrome')), /chrome\.exe$/);
  assert.equal(installedBrowser(env, () => false), undefined);
});
