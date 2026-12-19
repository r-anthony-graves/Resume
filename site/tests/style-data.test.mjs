import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { years, phoneDisplay, initials, slugify, truncateWords, monYear, fullDate, highlightJson, styleData }
  from '../src/lib/style-data.mjs';

const full = JSON.parse(readFileSync(new URL('./fixtures/full.fixture.json', import.meta.url), 'utf8'));

test('years follows the old filter', () => {
  assert.equal(years({ start_date: '1999-01-01', end_date: '2003-05-01' }), '1999–2003');
  assert.equal(years({ start_date: '2020-01-01', end_date: '2020-12-01' }), '2020');
  assert.equal(years({ start_date: '2022-06-01', end_date: null }), '2022–now');
  assert.equal(years({ start_date: null, end_date: '2020-05-01' }), '2020');
  assert.equal(years({ start_date: null, end_date: null }), '');
});

test('text helpers', () => {
  assert.equal(phoneDisplay('555.010.0000'), '(555) 010-0000');
  assert.equal(phoneDisplay('+44 20 0000'), '+44 20 0000');
  assert.equal(initials({ first_name: 'test', last_name: 'person' }), 'TP');
  assert.equal(slugify('Test Person & Co'), 'test-person-co');
  assert.equal(truncateWords('one two three', 2), 'one two …');
  assert.equal(truncateWords('one two three.', 3), 'one two three.');
  assert.equal(truncateWords('one two three, four', 3), 'one two three, …');
  assert.equal(truncateWords('  one\n\ttwo   three \n four ', 3), 'one two three …');
  assert.equal(truncateWords('  one\n two ', 2), 'one two');
  assert.equal(truncateWords('one two', 2), 'one two');
  assert.equal(monYear('2022-03-10'), 'Mar 2022');
  assert.equal(fullDate('2022-03-10'), 'Mar 10, 2022');
  assert.equal(monYear(null), '');
});

test('highlightJson escapes first, then colours keys, strings and literals', () => {
  const html = highlightJson(JSON.stringify({ name: '<b>x</b> & y', n: 2, ok: true }, null, 2));
  assert.ok(!html.includes('<b>'));
  assert.match(html, /<span class="k">&quot;name&quot;<\/span>:/);
  assert.match(html, /<span class="s">&quot;&lt;b&gt;x&lt;\/b&gt; &amp; y&quot;<\/span>/);
  assert.match(html, /<span class="n">2<\/span>/);
  assert.match(html, /<span class="n">true<\/span>/);
});

test('styleData derives the old _styled_context values from resume.json', () => {
  const d = styleData(full);
  assert.equal(d.name, 'Test Person');
  assert.equal(d.headline, 'Tester');
  assert.equal(d.initials, 'TP');
  assert.equal(d.place, 'Testville, CA');
  assert.equal(d.slug, 'test-person');
  assert.deepEqual(d.certsDone.map((c) => c.id), ['c1']);
  assert.deepEqual(d.certsOpen.map((c) => c.id), ['c2']);
  assert.deepEqual(d.counts, { open: 4, done: 6, board: 13 });
  assert.equal(d.skillName('s3'), 'SQL');
  assert.deepEqual(d.links, { achievements: true, projects: true });
  assert.deepEqual(d.activity.map((a) => a.title), [
    'Analyst · Current Co', 'Completed MS', 'Earned Fixture Cert One', 'Intern · Past Co',
    'Completed BS', 'Helper · Quiet Co', 'Completed AA', 'Completed Cert']);
  assert.equal(d.activity[0].meta, '2022–now');
  assert.equal(d.activity[1].meta, 'Newer University · May 2022');
  assert.equal(d.activity[2].meta, 'Example Org · Mar 2022');
  const pj = JSON.parse(d.profileJson);
  assert.deepEqual(Object.keys(pj), ['name', 'role', 'location', 'skills', 'education', 'roles', 'projects', 'contact']);
  assert.equal(pj.role, 'Tester');
  assert.deepEqual(pj.education[0], { degree: 'MS', school: 'Newer University', year: 2022 });
  assert.deepEqual(pj.education[2], { degree: 'Welding', school: 'Field Only School', year: null });
  assert.deepEqual(pj.roles, ['Analyst, Current Co', 'Intern, Past Co', 'Helper, Quiet Co']);
});

test('styleData copes with empty lists, an empty headline and hidden sections', () => {
  const empty = JSON.parse(readFileSync(new URL('./fixtures/empty.fixture.json', import.meta.url), 'utf8'));
  const d = styleData({ ...empty, personal_info: { ...empty.personal_info, headline: '' },
    settings: { sections: { achievements: false, projects: false } } });
  assert.equal(d.headline, '');
  assert.deepEqual(d.activity, []);
  assert.deepEqual(d.counts, { open: 0, done: 0, board: 0 });
  assert.deepEqual(d.links, { achievements: false, projects: false });
});
