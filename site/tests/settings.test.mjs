import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { siteSettings, STYLES, SECTION_KEYS } from '../src/lib/settings.mjs';
import { buildSite, buildWithSettings, makePublicDir, allPages, readPage, normalizeBody, TINY_PDF } from './helpers.mjs';

const ALL_ON = { education: true, experience: true, skills: true, achievements: true, projects: true };

test('no settings block means today\'s behaviour', () => {
  assert.deepEqual(siteSettings({}), { resumeStyle: 'classic', contactForm: true, showPdfLink: true, sections: ALL_ON });
  assert.deepEqual(siteSettings(undefined), siteSettings({}));
});

test('each switch is read on its own; missing keys keep their default', () => {
  const s = siteSettings({ settings: { resume_style: 'board', contact_form: false, sections: { skills: false } } });
  assert.equal(s.resumeStyle, 'board');
  assert.equal(s.contactForm, false);
  assert.equal(s.showPdfLink, true);
  assert.deepEqual(s.sections, { ...ALL_ON, skills: false });
});

test('an unknown style falls back to classic (the schema refuses it before a build anyway)', () => {
  assert.equal(siteSettings({ settings: { resume_style: 'neon' } }).resumeStyle, 'classic');
});

test('the constants list the eight styles and five sections', () => {
  assert.deepEqual(STYLES, ['classic', 'board', 'workspace', 'profile', 'bento', 'bento-dark', 'print', 'redline']);
  assert.deepEqual(SECTION_KEYS, ['education', 'experience', 'skills', 'achievements', 'projects']);
});

test('absent settings and explicit defaults build exactly today\'s pages', () => {
  const golden = JSON.parse(readFileSync(new URL('./fixtures/golden-body.json', import.meta.url), 'utf8'));
  const pub = makePublicDir({ 'certifications/fixture-cert.pdf': TINY_PDF, 'images/BlackTurtleNeck.jpeg': TINY_PDF });
  const explicit = { resume_style: 'classic', contact_form: true, show_pdf_link: true, sections: ALL_ON };
  for (const out of [buildWithSettings('tests/fixtures/full.fixture.json', undefined, pub),
                     buildWithSettings('tests/fixtures/full.fixture.json', explicit, pub)]) {
    assert.deepEqual(allPages(out), Object.keys(golden).sort());
    for (const p of Object.keys(golden)) assert.equal(normalizeBody(readPage(out, p || '/')), golden[p], p);
  }
});
