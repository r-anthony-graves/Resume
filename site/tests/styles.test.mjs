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

test('board: its CSS loads on /resume/ only', () => {
  assert.match(pageCss(boardOut, board), /\.rs-board/);
  for (const p of allPages(boardOut)) {
    if (p === 'resume/') continue;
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

test('workspace: its CSS loads on /resume/ only', () => {
  assert.match(pageCss(wsOut, ws), /\.rs-workspace/);
  for (const p of allPages(wsOut)) {
    if (p !== 'resume/') assert.doesNotMatch(pageCss(wsOut, readPage(wsOut, p || '/')), /\.rs-workspace|\.resume-style/, p);
  }
});
