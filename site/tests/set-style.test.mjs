import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withStyle, currentStyle, toBase64, fromBase64, checkOwner, setSiteStyle, CONTENT_PATH } from '../src/lib/set-style.mjs';

const FILE = '{\n  "settings": {\n    "resume_style": "profile"\n  },\n  "name": "Ré Graves"\n}\n';

test('withStyle changes only the style value', () => {
  assert.equal(withStyle(FILE, 'bento'), FILE.replace('"profile"', '"bento"'));
  assert.equal(currentStyle(withStyle('{"a":1}', 'redline')), 'redline');
});

test('base64 round-trips non-ASCII text', () => {
  assert.equal(fromBase64(toBase64(FILE)), FILE);
  assert.equal(fromBase64(Buffer.from(FILE).toString('base64').replace(/(.{60})/g, '$1\n')), FILE);
});

const fakeGitHub = ({ push = true, status = 200 } = {}) => {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    const reply = (code, body) => ({ ok: code < 300, status: code, json: async () => body });
    if (status !== 200) return reply(status, { message: 'Bad credentials' });
    if (url.endsWith('/repos/r-anthony-graves/Resume')) return reply(200, { permissions: { push } });
    if (url.includes(`/contents/${CONTENT_PATH}`) && !init.method) return reply(200, { sha: 'abc', content: Buffer.from(FILE).toString('base64') });
    if (init.method === 'PUT') return reply(200, { commit: { sha: 'new1' } });
    return reply(404, { message: 'Not Found' });
  };
  return { f, calls };
};

test('checkOwner accepts a token with write access and refuses the rest', async () => {
  assert.equal(await checkOwner('t', fakeGitHub().f), true);
  await assert.rejects(checkOwner('t', fakeGitHub({ push: false }).f), /cannot change/);
  await assert.rejects(checkOwner('t', fakeGitHub({ status: 401 }).f), /did not accept/);
});

test('setSiteStyle commits the new style to master with the file sha', async () => {
  const gh = fakeGitHub();
  assert.equal(await setSiteStyle('tok', 'bento', gh.f), 'new1');
  const put = gh.calls.find((c) => c.init.method === 'PUT');
  const body = JSON.parse(put.init.body);
  assert.equal(body.sha, 'abc');
  assert.equal(body.branch, 'master');
  assert.equal(fromBase64(body.content), FILE.replace('"profile"', '"bento"'));
  assert.equal(put.init.headers.Authorization, 'Bearer tok');
  assert.ok(gh.calls.every((c) => c.url.startsWith('https://api.github.com/')));
});

test('setSiteStyle does nothing when the style is already set, and refuses odd keys', async () => {
  const gh = fakeGitHub();
  assert.equal(await setSiteStyle('tok', 'profile', gh.f), 'unchanged');
  assert.ok(!gh.calls.some((c) => c.init.method === 'PUT'));
  await assert.rejects(setSiteStyle('tok', '../x', gh.f), /Unknown style/);
});
