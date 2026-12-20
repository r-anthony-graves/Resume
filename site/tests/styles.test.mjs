import { test, before } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildSite, writeFixture, buildWithSettings, makePublicDir, allPages, readPage, pageCss, TINY_PDF } from './helpers.mjs';

const count = (html, re) => (html.match(re) || []).length;
const pub = () => makePublicDir({ 'certifications/fixture-cert.pdf': TINY_PDF });
const build = (fixture, settings) => buildWithSettings(`tests/fixtures/${fixture}.fixture.json`, settings, pub());

// ---- Board ----
let board, boardOut, boardHidden, boardEmpty;
before(() => {
  boardOut = build('full', { resume_style: 'board' });
  board = readPage(boardOut, 'resume/');
  boardHidden = readPage(build('full', { resume_style: 'board', sections: { achievements: false, projects: false } }), 'resume/');
  boardEmpty = readPage(build('empty', { resume_style: 'board' }), 'resume/');
});

test('board: signature markup and the three columns with the old counts', () => {
  assert.match(board, /<div class="resume-style rs-board">/);
  assert.doesNotMatch(board, /rs-workspace|rs-profile|class="page-head"/);
  assert.match(board, /<p class="crumb">Profile \/ Career board<\/p>/);
  assert.match(board, /<h2>In progress <span>4<\/span><\/h2>/);
  assert.match(board, /<h2>Done <span>6<\/span><\/h2>/);
  assert.match(board, /<h2>Shipped · career <span>3<\/span><\/h2>/);
  assert.match(board, /<a class="on" href="#board">Career board <span>13<\/span><\/a>/);
});

test('board: one card and one detail per item, linked by id', () => {
  for (const id of ['job-1', 'job-2', 'job-3', 'cert-1', 'cert-open-1', 'edu-1', 'edu-5', 'prj-1', 'prj-3']) {
    assert.equal(count(board, new RegExp(`href="#${id}"`, 'g')), 1, id);
    assert.equal(count(board, new RegExp(`<article class="detail" id="${id}">`, 'g')), 1, id);
  }
  assert.equal(count(board, /class="rs-card"/g), 13);   // 3 projects + 1 open cert + 1 done cert + 5 education + 3 jobs
  assert.match(board, /<li>Did things<\/li><li>and more<\/li>/);
  assert.match(board, /<a href="https:\/\/example\.com\/verify\/1" target="_blank" rel="noopener">Verify credential<\/a>/);
  assert.match(board, /<dd>Mar 10, 2022<\/dd>/);
  assert.match(board, /<dt>Tech<\/dt><dd>Python, Go<\/dd>/);
});

test('board: links to the achievements and projects pages follow the section switches', () => {
  assert.match(board, /<a href="\/resume\/achievements\/">Certifications <span>2<\/span><\/a>/);
  assert.match(board, /<a href="\/resume\/projects\/">Projects <span>3<\/span><\/a>/);
  assert.doesNotMatch(boardHidden, /href="\/resume\/(achievements|projects|showcase)\//);
});

test('board: empty data hides its blocks', () => {
  assert.match(boardEmpty, /<div class="resume-style rs-board">/);
  assert.doesNotMatch(boardEmpty, /class="cols"|class="details"|<h2>Skills<\/h2>|class="rs-card"/);
});

test('board: its CSS loads on /resume/ and the style pages only', () => {
  assert.match(pageCss(boardOut, board), /\.rs-board/);
  for (const p of allPages(boardOut)) {
    if (p === 'resume/' || p.startsWith('resume/styles/')) continue;
    assert.doesNotMatch(pageCss(boardOut, readPage(boardOut, p || '/')), /\.rs-board|\.resume-style/, p);
  }
});

// ---- Workspace ----
let ws, wsOut, wsHidden, wsEmpty, wsHostile;
before(() => {
  wsOut = build('full', { resume_style: 'workspace' });
  ws = readPage(wsOut, 'resume/');
  wsHidden = readPage(build('full', { resume_style: 'workspace', sections: { projects: false } }), 'resume/');
  wsEmpty = readPage(build('empty', { resume_style: 'workspace' }), 'resume/');
  const hostile = JSON.parse(readFileSync('tests/fixtures/full.fixture.json', 'utf8'));
  hostile.settings = { resume_style: 'workspace' };
  hostile.personal_info.headline = 'Tester <script>alert("x")</script> & "co"';
  hostile.work_experience[0].description = '<img src=x onerror=alert(1)>\nplain';
  wsHostile = readPage(buildSite(writeFixture(hostile), pub()), 'resume/');
});

test('workspace: signature markup, the profile as a highlighted JSON response', () => {
  assert.match(ws, /<div class="resume-style rs-workspace">/);
  assert.doesNotMatch(ws, /rs-board|rs-profile|class="page-head"/);
  assert.match(ws, /<p class="folder">▾ test-person<\/p>/);
  assert.match(ws, /<div class="url"><b>GET<\/b><span>\/api\/profile<\/span><\/div>/);
  assert.match(ws, /<pre class="json">\{\s*<span class="k">&quot;name&quot;<\/span>: <span class="s">&quot;Test Person&quot;<\/span>/);
  assert.match(ws, /<span class="k">&quot;role&quot;<\/span>: <span class="s">&quot;Tester&quot;<\/span>/);
  assert.match(ws, /<h1>Tester<\/h1><p>Testville, CA<\/p>/);
});

test('workspace: certifications as tests, experience as records', () => {
  assert.match(ws, /<span class="ok">1 passed<\/span> · 1 in progress/);
  assert.equal(count(ws, /<span class="p">PASS<\/span>/g), 1);
  assert.equal(count(ws, /<span class="p w">RUNNING<\/span>/g), 1);
  assert.match(ws, /Example Org · Mar 2022 · <a href="https:\/\/example\.com\/verify\/1" target="_blank" rel="noopener">verify<\/a>/);
  assert.match(ws, /<span class="ok">200 OK<\/span> · 3 records/);
  assert.equal(count(ws, /<details class="row"/g), 3);
  assert.equal(count(ws, /<details class="row" open>/g), 1);
  assert.match(ws, /<summary><span class="yr">2022–now<\/span><b>Analyst<\/b><span class="org">Current Co<\/span><\/summary>/);
});

test('workspace: the projects link follows its switch; empty data hides the panes', () => {
  assert.match(ws, /<a href="\/resume\/projects\/"><span class="m get">GET<\/span>\/projects<\/a>/);
  assert.doesNotMatch(wsHidden, /href="\/resume\/(projects|showcase)\//);
  assert.match(wsEmpty, /<div class="resume-style rs-workspace">/);
  assert.doesNotMatch(wsEmpty, /id="tests"|id="experience"|PASS|RUNNING/);
});

test('workspace: résumé text is escaped everywhere, including the highlighted JSON panel', () => {
  const body = wsHostile.slice(wsHostile.indexOf('class="resume-style'));
  assert.doesNotMatch(body, /<script>|<img src=x/);
  assert.match(body, /<h1>Tester &lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; &quot;co&quot;<\/h1>/);
  const pre = body.slice(body.indexOf('<pre class="json">'), body.indexOf('</pre>'));
  assert.match(pre, /<span class="k">&quot;role&quot;<\/span>: <span class="s">&quot;Tester &lt;script&gt;alert\(/);
  assert.doesNotMatch(pre, /<script|<img/);
  assert.match(wsHostile, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('workspace: its CSS loads on /resume/ and the style pages only', () => {
  assert.match(pageCss(wsOut, ws), /\.rs-workspace/);
  for (const p of allPages(wsOut)) {
    if (p !== 'resume/' && !p.startsWith('resume/styles/')) assert.doesNotMatch(pageCss(wsOut, readPage(wsOut, p || '/')), /\.rs-workspace|\.resume-style/, p);
  }
});

// ---- Profile ----
let pr, prOut, prHidden, prEmpty;
before(() => {
  prOut = build('full', { resume_style: 'profile' });
  pr = readPage(prOut, 'resume/');
  prHidden = readPage(build('full', { resume_style: 'profile', sections: { projects: false } }), 'resume/');
  prEmpty = readPage(build('empty', { resume_style: 'profile' }), 'resume/');
});

test('profile: signature markup, sidebar facts and README', () => {
  assert.match(pr, /<div class="resume-style rs-profile">/);
  assert.doesNotMatch(pr, /rs-board|rs-workspace|class="page-head"/);
  assert.match(pr, /<h1>Test Person<\/h1><p class="h">Tester<\/p>/);
  assert.match(pr, /<li>Testville, CA<\/li>/);
  assert.match(pr, /<li><a href="tel:\+15550100000">\(555\) 010-0000<\/a><\/li>/);
  assert.match(pr, /<li>MS, 2022<\/li>/);
  assert.match(pr, /<li>Welding<\/li>/);
  assert.match(pr, /<p class="fn">README\.md<\/p>/);
  assert.match(pr, /<p>Fixture summary line\.<\/p>/);
  assert.match(pr, /with a break &lt;b&gt;raw&lt;\/b&gt;/);
  assert.match(pr, /<ul class="ach"><li><i class="dot ok"><\/i>Fixture Cert One<\/li><\/ul>/);
});

test('profile: pinned projects and credentials, and the activity feed', () => {
  assert.equal(count(pr, /<article class="pin">/g), 4);   // 3 projects + 1 finished certification
  assert.match(pr, /<a href="https:\/\/github\.com\/example\/p1" target="_blank" rel="noopener">Fixture Project<\/a>/);
  assert.match(pr, /<b>Newest Project<\/b>/);             // no GitHub link: plain text, never href="#"
  assert.doesNotMatch(pr, /href="#"/);
  assert.match(pr, /<i class="dot"><\/i>Python <i class="dot"><\/i>Go/);
  assert.equal(count(pr, /<li><b>[^<]*<\/b><small>/g), 8);
  assert.match(pr, /<ol class="tl"><li><b>Analyst · Current Co<\/b><small>2022–now<\/small><\/li>/);
});

test('profile: "All projects" follows its switch; empty data hides pins, activity and achievements', () => {
  assert.match(pr, /<a href="\/resume\/projects\/">All projects<\/a>/);
  assert.doesNotMatch(prHidden, /href="\/resume\/(projects|showcase)\//);
  assert.match(prEmpty, /<div class="resume-style rs-profile">/);
  assert.doesNotMatch(prEmpty, /class="pins"|class="tl"|class="ach"|<h2>Pinned<\/h2>|rs-chips/);
});

test('profile: its CSS loads on /resume/ and the style pages only', () => {
  assert.match(pageCss(prOut, pr), /\.rs-profile/);
  for (const p of allPages(prOut)) {
    if (p !== 'resume/' && !p.startsWith('resume/styles/')) assert.doesNotMatch(pageCss(prOut, readPage(prOut, p || '/')), /\.rs-profile|\.resume-style/, p);
  }
});

// ---- every style from one fixture ----
const STYLE_NAMES = ['classic', 'board', 'workspace', 'profile', 'bento', 'bento-dark', 'print', 'redline'];
const SIGNATURE = { classic: /<div class="resume-layout">/, board: /class="resume-style rs-board"/,
  workspace: /class="resume-style rs-workspace"/, profile: /class="resume-style rs-profile"/,
  bento: /class="resume-style rs-bento"/, 'bento-dark': /class="resume-style rs-bento-dark"/,
  print: /class="resume-style rs-print"/, redline: /class="resume-style rs-redline"/ };

test('each style renders only its own markup, and every other page is the same in all of them', async () => {
  const { STYLES } = await import('../src/lib/settings.mjs');
  const { normalizeBody } = await import('./helpers.mjs');
  assert.deepEqual([...STYLES].sort(), [...STYLE_NAMES].sort());
  const bodies = {};
  for (const style of STYLES) {
    const out = build('full', { resume_style: style });
    const html = readPage(out, 'resume/');
    for (const [other, re] of Object.entries(SIGNATURE)) assert.equal(re.test(html), other === style, `${style} vs ${other}`);
    // /resume/settings/ marks the site style, so it is the one other page that changes with it.
    for (const p of allPages(out)) if (p !== 'resume/' && p !== 'resume/settings/') (bodies[p] ??= new Set()).add(normalizeBody(readPage(out, p || '/')));
    assert.match(readPage(out, 'resume/settings/'), new RegExp(`data-style="${style}"[^>]*>(?:(?!</li>)[\\s\\S])*Site style`), style);
  }
  for (const [p, set] of Object.entries(bodies)) assert.equal(set.size, 1, `${p} differs between styles`);
});

test('with every section hidden, no style links to a hidden section page', () => {
  const off = { education: false, experience: false, skills: false, achievements: false, projects: false };
  for (const style of STYLE_NAMES) {
    const out = build('full', { resume_style: style, sections: off });
    for (const p of allPages(out)) {
      const html = readPage(out, p || '/');
      assert.doesNotMatch(html, /href="\/resume\/(education|experience|skills|achievements|projects|showcase)\//, `${style}: ${p || '/'}`);
    }
    assert.match(readPage(out, 'resume/'), SIGNATURE[style], style);
  }
});

// Hostile tags that sit in the markup as real elements. The same text inside a quoted attribute value
// (a <meta> description, an alt text) is harmless, so a hit inside another tag's attribute does not count.
const TAG = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*\s*\/?>/g;
function rawPayloadTags(html) {
  const starts = new Set([...html.matchAll(TAG)].map((m) => m.index));
  return [...html.matchAll(/<script>alert\(\d+\)|<img src=x/g)].filter((m) => starts.has(m.index)).map((m) => m[0]);
}

test('hostile text in every field is escaped in every style', () => {
  const payload = /&lt;script&gt;alert\((\d+)\)&lt;\/script&gt;&lt;img src=x onerror=alert\(\1\)&gt;/g;
  for (const style of STYLE_NAMES) {
    const out = buildWithSettings('tests/fixtures/styles-escape.fixture.json', { resume_style: style }, pub());
    for (const p of allPages(out)) {
      const html = readPage(out, p || '/');
      assert.deepEqual(rawPayloadTags(html), [], `${style}: ${p || '/'}`);
    }
    const html = readPage(out, 'resume/');
    const shown = new Set([...html.matchAll(payload)].map((m) => Number(m[1])));
    // Fields that every style shows on /resume/: headline (1), summary (2, 3), last name (5),
    // the two jobs' positions and companies, the first project's title, the first skill.
    for (const n of [1, 2, 3, 5]) assert.ok(shown.has(n), `${style}: field ${n} shown escaped`);
    assert.ok(shown.size >= 12, `${style}: ${shown.size} hostile fields rendered escaped`);
  }
});
