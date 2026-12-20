import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SECTION_PAGES } from '../src/lib/settings.mjs';
import { buildWithSettings, makePublicDir, allPages, readPage, normalizeBody, TINY_PDF } from './helpers.mjs';

const golden = JSON.parse(readFileSync(new URL('./fixtures/golden-body.json', import.meta.url), 'utf8'));
const ON = { education: true, experience: true, skills: true, achievements: true, projects: true };
const builds = {};
before(() => {
  const pub = makePublicDir({ 'certifications/fixture-cert.pdf': TINY_PDF });
  for (const key of Object.keys(ON)) {
    builds[key] = buildWithSettings('tests/fixtures/full.fixture.json', { sections: { ...ON, [key]: false } }, pub);
  }
});

// Removes the links the switch is allowed to remove, so the rest of the page can be compared.
const NAV = {
  education: /<a href="\/resume\/education\/"[^>]*>Education<\/a>/g,
  experience: /<a href="\/resume\/experience\/"[^>]*>Experience<\/a>/g,
  skills: /<a href="\/resume\/skills\/"[^>]*>Skills<\/a>/g,
  achievements: /<a href="\/resume\/achievements\/"[^>]*>Achievements<\/a>/g,
  projects: /<a href="\/resume\/projects\/"[^>]*>Projects<\/a>/g,
};

test('the map lists each section\'s pages', () => {
  assert.deepEqual(SECTION_PAGES, {
    education: ['resume/education/'], experience: ['resume/experience/'], skills: ['resume/skills/'],
    achievements: ['resume/achievements/'],
    projects: ['resume/projects/', 'resume/showcase/'],   // plus every resume/showcase/<id>/... page
  });
});

for (const key of Object.keys(ON)) {
  test(`sections.${key} = false: its pages are not built`, () => {
    const pages = allPages(builds[key]);
    const gone = Object.keys(golden).filter((p) => !pages.includes(p));
    const expected = key === 'projects'
      ? Object.keys(golden).filter((p) => p === 'resume/projects/' || p.startsWith('resume/showcase/'))
      : SECTION_PAGES[key];
    assert.deepEqual(gone.sort(), [...expected].sort());
    assert.ok(pages.every((p) => p in golden), 'no new page appears');
  });

  test(`sections.${key} = false: no built page links to its pages`, () => {
    const prefixes = key === 'projects' ? ['/resume/projects/', '/resume/showcase/'] : [`/${SECTION_PAGES[key][0]}`];
    for (const p of allPages(builds[key])) {
      const html = readPage(builds[key], p || '/');
      for (const pre of prefixes) assert.ok(!html.includes(`href="${pre}`), `${p} links to ${pre}`);
    }
  });

  test(`sections.${key} = false: nothing else on the remaining pages changes`, () => {
    const strip = (s) => s.replace(NAV[key], '');
    for (const p of allPages(builds[key])) {
      // The per-style pages render a whole style, whose own section links follow the switch
      // (checked by the test above and in styles.test.mjs).
      if (p.startsWith('resume/styles/')) continue;
      assert.equal(strip(normalizeBody(readPage(builds[key], p || '/'))), strip(golden[p]), p);
    }
  });
}
