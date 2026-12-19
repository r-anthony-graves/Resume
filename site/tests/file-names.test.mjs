import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite, readPage, makePublicDir, TINY_PDF, TINY_PNG } from './helpers.mjs';
import { publicFileUrl } from '../src/lib/resume.ts';

// File names with a space, '&' or '+' must be encoded in every link and src. '#' and '?' are pinned
// in the helper test only: '?' is not a legal Windows file name, and Astro's own build stops on a
// public file whose name contains '#' (it reads the name as a URL), so a full build cannot cover them.
const PDF = 'my cert 1.pdf';
const PNG = 'badge &2.png';
const CERT = 'cert +3.pdf';
let out;

before(() => {
  const data = JSON.parse(readFileSync('tests/fixtures/resume.fixture.json', 'utf8'));
  data.achievements = [
    { id: 'a1', title: 'Odd PDF', description: '', date_achieved: '2024-06-01', file: PDF },
    { id: 'a2', title: 'Odd PNG', description: '', date_achieved: '2023-01-15', file: PNG },
  ];
  data.certifications = [
    { id: 'c1', name: 'Odd Cert', issuing_organization: 'Org', completion_date: '2024-03-01',
      credential_url: '', description: '', certificate_file: CERT },
  ];
  const content = join(mkdtempSync(join(tmpdir(), 'site-content-')), 'resume.json');
  writeFileSync(content, JSON.stringify(data));
  const pub = makePublicDir({
    [`achievements/${PDF}`]: TINY_PDF, [`achievements/${PNG}`]: TINY_PNG, [`certifications/${CERT}`]: TINY_PDF,
  });
  out = buildSite(content, pub);
});

test('publicFileUrl encodes the name but not the folder', () => {
  assert.equal(publicFileUrl('achievements', PDF), '/achievements/my%20cert%201.pdf');
  assert.equal(publicFileUrl('achievements', 'my cert #1.pdf'), '/achievements/my%20cert%20%231.pdf');
  assert.equal(publicFileUrl('achievements', 'q?.png'), '/achievements/q%3F.png');
  assert.equal(publicFileUrl('certifications', 'a&b.png'), '/certifications/a%26b.png');
  assert.equal(publicFileUrl('certifications', 'plain.pdf'), '/certifications/plain.pdf');
});

test('the achievements page encodes src, href and data-file, and the files are in the build', () => {
  const html = readPage(out, 'resume/achievements/');
  const pdf = '/achievements/my%20cert%201.pdf', png = '/achievements/badge%20%262.png';
  assert.ok(html.includes(`data-file="${pdf}"`), 'pdf data-file');
  assert.ok(html.includes(`href="${pdf}"`), 'pdf href');
  assert.ok(html.includes(`data-file="${png}"`), 'png data-file');
  assert.ok(html.includes(`src="${png}"`), 'png img src');
  assert.ok(!html.includes('my cert 1'), 'no raw name in any attribute');
  // The viewer script assigns el.dataset.file straight to iframe/img src: it must be the encoded URL.
  assert.equal(decodeURIComponent(pdf.split('/').pop()), PDF);
  assert.ok(existsSync(join(out, 'achievements', PDF)));
  assert.ok(existsSync(join(out, 'achievements', PNG)));
});

test('certification links on the achievements and education pages are encoded', () => {
  for (const page of ['resume/achievements/', 'resume/education/']) {
    const html = readPage(out, page);
    assert.ok(html.includes('href="/certifications/cert%20%2B3.pdf"'), page);
    assert.ok(!html.includes('cert +3'), page);
  }
  assert.ok(existsSync(join(out, 'certifications', CERT)));
});
