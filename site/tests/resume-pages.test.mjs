import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildSite, readPage, makePublicDir, TINY_PDF } from './helpers.mjs';

let home, resume, education, experience, skills, empty = {};
before(() => {
  const pub = makePublicDir({ 'certifications/fixture-cert.pdf': TINY_PDF });
  const out = buildSite('tests/fixtures/pages.fixture.json', pub);
  home = readPage(out, '/');
  resume = readPage(out, 'resume/');
  education = readPage(out, 'resume/education/');
  experience = readPage(out, 'resume/experience/');
  skills = readPage(out, 'resume/skills/');
  const emptyOut = buildSite('tests/fixtures/empty.fixture.json');
  for (const p of ['resume/', 'resume/education/', 'resume/experience/', 'resume/skills/']) {
    empty[p] = readPage(emptyOut, p);
  }
});

const idx = (html, s) => html.indexOf(s);
const current = (html) =>
  [...html.matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g)].map((m) => m[1]);
const subnav = (html) => html.match(/<nav class="subnav no-print" aria-label="Résumé sections">[\s\S]*?<\/nav>/)?.[0];

test('landing page: hero uses the name, headline, email, phone and place from resume.json', () => {
  assert.match(home, /<h1>Test Person<\/h1>/);
  assert.match(home, /<p class="hero-role">Tester<\/p>/);
  assert.match(home, /<a href="mailto:test@example\.com">test@example\.com<\/a>/);
  assert.match(home, /<a href="tel:\+15550100000">\(555\) 010-0000<\/a>/);
  assert.match(home, /<span>Testville, CA<\/span>/);
  assert.match(home, /<img class="hero-photo" src="\/images\/BlackTurtleNeck\.jpeg" alt="Portrait of Test Person"/);
});

test('landing page: buttons go to the real resume and contact URLs; the journey cards are kept', () => {
  assert.match(home, /<a class="btn" href="\/resume\/">View résumé<\/a>/);
  assert.match(home, /<a class="btn btn-outline" href="\/resume\/contact\/">Get in touch<\/a>/);
  assert.equal((home.match(/class="card journey-card"/g) || []).length, 4);
  assert.match(home, /<ul class="highlights">/);
  assert.equal((home.match(/<li><strong>Highlight /g) || []).length, 3);
  assert.match(home, /<p class="hero-lede">Fixture lede for the landing page\.<\/p>/);
  assert.match(home, /Architecture &amp; Design/);
  assert.deepEqual(current(home), ['/']);
});

test('landing page title is the default "name — headline"', () => {
  assert.match(home, /<title>Test Person — Tester<\/title>/);
});

test('resume page: summary becomes paragraphs, with a line break and no raw html', () => {
  assert.match(resume, /<div class="summary"><p>Fixture summary line\.<\/p>\s*<p>Second paragraph<br\s*\/?>with a break &lt;b&gt;raw&lt;\/b&gt;<\/p>\s*<\/div>/);
  assert.deepEqual(current(resume).filter((h) => h === '/resume/'), ['/resume/', '/resume/']); // nav + sub-nav
});

test('resume page: head, print button and contact link', () => {
  assert.match(resume, /<h1>Test Person<\/h1>/);
  assert.match(resume, /<button type="button" class="btn btn-small" onclick="window\.print\(\)">Print \/ save as PDF<\/button>/);
  assert.match(resume, /<a class="btn btn-outline btn-small" href="\/resume\/contact\/">Contact me<\/a>/);
});

test('resume page: sub-nav lists the four resume pages and marks the current one', () => {
  const nav = subnav(resume);
  assert.ok(nav, 'sub-nav present');
  const links = [...nav.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(links, [
    ['/resume/', 'Full résumé'], ['/resume/experience/', 'Experience'],
    ['/resume/education/', 'Education'], ['/resume/skills/', 'Skills'],
  ]);
  assert.deepEqual(current(nav), ['/resume/']);
  assert.deepEqual(current(subnav(education)), ['/resume/education/']);
  assert.deepEqual(current(subnav(experience)), ['/resume/experience/']);
  assert.deepEqual(current(subnav(skills)), ['/resume/skills/']);
});

test('every resume page marks Résumé as the current main-nav link', () => {
  for (const html of [resume, education, experience, skills]) {
    const mainNav = html.match(/<nav class="site-nav"[\s\S]*?<\/nav>/)[0];
    assert.deepEqual(current(mainNav), ['/resume/']);
  }
});

test('resume page: work timeline, skill chips, education and certifications sit in the sidebar', () => {
  assert.match(resume, /<li class="timeline-item">/);
  assert.ok(idx(resume, 'Current Co') < idx(resume, 'Past Co'));
  const side = resume.slice(idx(resume, '<aside class="resume-side">'));
  assert.match(side, /<li class="chip">Python<\/li>/);
  assert.match(side, /<li class="chip">Go<\/li>/);
  assert.ok(idx(side, 'Newer University') < idx(side, 'Older College'));
  assert.match(side, /<strong>MS<\/strong>/);
  assert.match(side, /<div class="meta">Data<\/div>/);
  assert.match(side, /<div class="meta">GPA: 3\.50<\/div>/);
  assert.match(side, /<div class="meta">GPA: 4\.00<\/div>/);
  // exactly the two rows with a non-zero GPA show one: none for a missing or 0.00 GPA
  assert.equal((side.match(/GPA:/g) || []).length, 2);
  // a 0.00 GPA prints nothing, not a stray "0" after the field line
  assert.match(side, /Zero Institute · Sep 2014 – May 2015<\/span>\s*<div class="meta">Misc<\/div>\s*<\/li>/);
});

test('resume page: education falls back to the field when there is no degree', () => {
  assert.match(resume, /<strong>Welding<\/strong>/);
  // the field is not repeated as a second line when it already is the heading
  assert.doesNotMatch(resume, /<div class="meta">Welding<\/div>/);
});

test('date ranges: start and end, open end, and no start', () => {
  assert.match(resume, /Newer University · Sep 2020 – May 2022/);
  assert.match(resume, /Older College · May 2020</);        // no start date: just the end
  assert.match(resume, /Field Only School · Jan 2019 – Present</);
  assert.match(experience, /<div class="timeline-date">Jun 2022 – Present<\/div>/);
  assert.match(experience, /<div class="timeline-date">Jan 2021 – Aug 2021<\/div>/);
});

test('resume page: certifications show org, date, verify link and PDF link', () => {
  const side = resume.slice(idx(resume, '<aside class="resume-side">'));
  assert.match(side, /<strong>Fixture Cert One<\/strong>/);
  assert.match(side, /Example Org · Mar 2022/);
  assert.match(side, /<a href="https:\/\/example\.com\/verify\/1" target="_blank" rel="noopener">Verify credential<\/a>/);
  assert.match(side, /<a href="\/certifications\/fixture-cert\.pdf" target="_blank" rel="noopener">View PDF<\/a>/);
});

test('resume page: an undated certification says In progress and shows no links when it has none', () => {
  const side = resume.slice(idx(resume, '<aside class="resume-side">'));
  const two = side.slice(idx(side, 'Fixture Cert Two'));
  assert.match(two, /Another Org · <span class="status">In progress<\/span>/);
  assert.doesNotMatch(two, /Verify credential|View PDF|link-row/);
});

test('education page: order, GPA, field and plain-text description', () => {
  assert.ok(idx(education, 'Newer University') < idx(education, 'Older College'));
  assert.match(education, /<h3>MS<\/h3>/);
  assert.match(education, /Sep 2020 – May 2022 · Data · GPA 3\.50/);
  assert.match(education, /Sep 2015 – May 2016 · Art · GPA 4\.00/);
  assert.equal((education.match(/GPA /g) || []).length, 2);    // not for no GPA, not for 0
  const noGpa = (name) => { const a = education.slice(education.indexOf(name)); return a.slice(0, a.indexOf('</article>')); };
  assert.match(education, /<p class="meta">Sep 2014 – May 2015 · Misc<\/p>/);
  for (const n of ['Older College', 'Field Only School', 'Zero Institute']) assert.doesNotMatch(noGpa(n), /GPA|>0</, n);
  assert.match(education, /<p style="margin-top:\.75rem">Thesis work<\/p>/);
  assert.match(education, /<h3>Welding<\/h3>/);
});

test('education page: certifications with description, links and In progress', () => {
  assert.match(education, /<h2 class="section-title">Certifications<\/h2>/);
  assert.match(education, /<h3>Fixture Cert One<\/h3>/);
  assert.match(education, /Example Org · March 2022/);
  assert.match(education, /<p style="margin-top:\.75rem">cert description<\/p>/);
  assert.match(education, /<a href="\/certifications\/fixture-cert\.pdf" target="_blank" rel="noopener">View PDF<\/a>/);
  assert.match(education, /<span class="status">In progress<\/span>/);
  const two = education.slice(idx(education, 'Fixture Cert Two'));
  assert.doesNotMatch(two, /link-row/);
});

test('experience page: newest first, open job says Present, bullets are trimmed lines', () => {
  assert.ok(idx(experience, 'Current Co') < idx(experience, 'Past Co'));
  assert.match(experience, /<ul>\s*<li>Did things<\/li>\s*<li>and more<\/li>\s*<\/ul>/);
  assert.match(experience, /<p class="meta">Testville, CA<\/p>/);
  assert.match(experience, /<p class="meta">NV<\/p>/);            // state only: no stray comma
  const quiet = experience.slice(idx(experience, 'Quiet Co'));
  assert.doesNotMatch(quiet, /<p class="meta">/);                 // no place: no line
  assert.doesNotMatch(quiet, /<ul>/);                             // no description: no list
});

test('skills page: grouped by level in a fixed order, empty levels left out, counts pluralised', () => {
  assert.ok(idx(skills, 'Expert') < idx(skills, 'Intermediate') && idx(skills, 'Intermediate') < idx(skills, 'Beginner'));
  assert.doesNotMatch(skills, /Advanced/);
  assert.match(skills, /Expert <span class="meta"[^>]*>· 2 skills<\/span>/);
  assert.match(skills, /Beginner <span class="meta"[^>]*>· 1 skill<\/span>/);
  assert.ok(idx(skills, 'Python') < idx(skills, 'SQL') && idx(skills, 'SQL') < idx(skills, 'Rust'));
});

test('empty content: friendly empty messages and no empty sections', () => {
  assert.match(empty['resume/education/'], /<p class="card empty">No education entries yet\.<\/p>/);
  assert.doesNotMatch(empty['resume/education/'], /Certifications/);
  assert.match(empty['resume/experience/'], /<p class="card empty">No work experience entries yet\.<\/p>/);
  assert.doesNotMatch(empty['resume/'], /Work experience|<h2>Skills<\/h2>|<h2>Education<\/h2>|<h2>Certifications<\/h2>/);
  assert.doesNotMatch(empty['resume/skills/'], /class="chips"/);
});

test('page titles carry the name from resume.json', () => {
  assert.match(resume, /<title>Résumé — Test Person<\/title>/);
  assert.match(education, /<title>Education — Test Person<\/title>/);
  assert.match(experience, /<title>Experience — Test Person<\/title>/);
  assert.match(skills, /<title>Skills — Test Person<\/title>/);
});
