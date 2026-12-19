import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvFile } from '../env-file.mjs';

const tmpEnv = (text) => {
  const p = join(mkdtempSync(join(tmpdir(), 'envfile-')), '.env');
  writeFileSync(p, text);
  return p;
};

test('values from the file are loaded', () => {
  const env = {};
  const names = loadEnvFile(tmpEnv('SMTP_HOST=mail.example.com\nPORT=9000\n# comment\nMAIL_TO="a@example.com"\n'), env);
  assert.deepEqual(env, { SMTP_HOST: 'mail.example.com', PORT: '9000', MAIL_TO: 'a@example.com' });
  assert.deepEqual(names.sort(), ['MAIL_TO', 'PORT', 'SMTP_HOST']);
});

test('a real environment variable wins over the file', () => {
  const env = { SMTP_HOST: 'real.example.com' };
  const names = loadEnvFile(tmpEnv('SMTP_HOST=file.example.com\nPORT=9000\n'), env);
  assert.equal(env.SMTP_HOST, 'real.example.com');
  assert.equal(env.PORT, '9000');
  assert.deepEqual(names, ['PORT']);
});

test('a missing file is fine', () => {
  const env = { A: '1' };
  assert.deepEqual(loadEnvFile(join(tmpdir(), 'no-such-dir-xyz', '.env'), env), []);
  assert.deepEqual(env, { A: '1' });
});

test('the values are never printed or returned', () => {
  const secret = 'made-up-secret-value-123';
  const out = [];
  const origLog = console.log, origErr = console.error, origWarn = console.warn;
  console.log = console.error = console.warn = (...a) => out.push(a.join(' '));
  let names;
  try { names = loadEnvFile(tmpEnv(`SMTP_PASS=${secret}\n`), {}); }
  finally { console.log = origLog; console.error = origErr; console.warn = origWarn; }
  assert.deepEqual(out, []);
  assert.ok(!JSON.stringify(names).includes(secret));
});
