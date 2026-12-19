import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildWithSettings, makePublicDir, allPages, readPage, pageCss, TINY_PDF } from './helpers.mjs';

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
