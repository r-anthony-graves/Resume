import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildSite, readPage } from './helpers.mjs';

let out, emptyOut, projects, showcase, detail, code;
before(() => {
  out = buildSite('tests/fixtures/showcase.fixture.json');
  projects = readPage(out, 'resume/projects/');
  showcase = readPage(out, 'resume/showcase/');
  detail = readPage(out, 'resume/showcase/p1/');
  code = readPage(out, 'resume/showcase/p1/code/');
  emptyOut = buildSite('tests/fixtures/empty.fixture.json');
});

const titles = (html) => [...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1]);
const current = (html) =>
  [...html.matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g)].map((m) => m[1]);

test('projects page: header, one card per project, newest start date first', () => {
  assert.match(projects, /<title>Projects — Test Person<\/title>/);
  assert.match(projects, /<span class="eyebrow">Projects<\/span>/);
  assert.match(projects, /<h1>Projects<\/h1>/);
  assert.match(projects, /Public repositories and work samples\. Source code is available on GitHub\./);
  assert.deepEqual(titles(projects), ['Newest Project', 'Fixture Project', 'Older Project']);
  assert.equal((projects.match(/class="card card-link journey-card"/g) || []).length, 3);
  assert.deepEqual(current(projects), ['/resume/projects/']);
});

test('projects page: description is escaped, empty description gets the placeholder', () => {
  assert.match(projects, /A &lt;b&gt;made-up&lt;\/b&gt; project &amp; more\./);
  assert.doesNotMatch(projects, /<b>made-up<\/b>/);
  assert.match(projects, /Description coming soon — see the repository for details\./);
});

test('projects page: dates and technology chips come from the data', () => {
  assert.match(projects, /Mar 2021 – Present/);
  assert.match(projects, /Jan 2019 – Jun 2019/);
  assert.match(projects, /<ul class="chips"[^>]*>\s*<li class="chip">JS<\/li>\s*<li class="chip">Rust<\/li>\s*<\/ul>/);
  // the project with no technologies has no chip list: 2 of the 3 cards have one
  assert.equal((projects.match(/<ul class="chips"/g) || []).length, 2);
});

test('projects page: GitHub and live demo buttons only when the link exists', () => {
  assert.match(projects, /<a class="btn btn-small" href="https:\/\/github\.com\/example\/p1" target="_blank" rel="noopener">View on GitHub<\/a>/);
  assert.match(projects, /<a class="btn btn-outline btn-small" href="https:\/\/demo\.example\.com\/p1" target="_blank" rel="noopener">Live demo<\/a>/);
  assert.equal((projects.match(/View on GitHub/g) || []).length, 2);
  assert.equal((projects.match(/Live demo</g) || []).length, 1);
  // p3 has neither link: its card has no button row
  const p3 = projects.match(/<article[^>]*>(?:(?!<\/article>)[\s\S])*Newest Project[\s\S]*?<\/article>/)[0];
  assert.doesNotMatch(p3, /btn-row/);
});

test('projects page does not link to the showcase sub-pages; showcase index does, only where rows exist', () => {
  assert.doesNotMatch(projects, /\/resume\/showcase\/p1\//);
  assert.match(showcase, /<a class="btn btn-outline btn-small" href="\/resume\/showcase\/p1\/">View demos<\/a>/);
  assert.match(showcase, /<a class="btn btn-outline btn-small" href="\/resume\/showcase\/p1\/code\/">Code samples<\/a>/);
  assert.equal((showcase.match(/View demos/g) || []).length, 1);
  assert.equal((showcase.match(/Code samples</g) || []).length, 1);
});

test('showcase index: its own heading, the same cards, Projects stays highlighted, export order', () => {
  assert.match(showcase, /<h1>Project Framework Showcase<\/h1>/);
  assert.deepEqual(titles(showcase), ['Fixture Project', 'Older Project', 'Newest Project']);
  assert.deepEqual(current(showcase), ['/resume/projects/']);
});

test('empty data: both list pages say there are no projects', () => {
  for (const p of ['resume/projects/', 'resume/showcase/']) {
    const html = readPage(emptyOut, p);
    assert.match(html, /<p class="card empty">No projects yet\. Check back soon for updates\.<\/p>/);
    assert.doesNotMatch(html, /class="card card-link/);
  }
});

test('demo page: one section per demo with framework name, escaped source, configuration and demo link', () => {
  assert.match(detail, /<h1>Fixture Project<\/h1>/);
  assert.match(detail, /<h2>Node Implementation<\/h2>/);
  assert.match(detail, /<h2>Deno Implementation<\/h2>/);
  assert.match(detail, /<code>console\.log\((?:&#39;|&#x27;)demo(?:&#39;|&#x27;)\)<\/code>/);
  assert.match(detail, /Deno\.serve\(\(\) =&gt; new Response\((?:&#39;|&#x27;)&lt;hi&gt;(?:&#39;|&#x27;)\)\)/);
  assert.doesNotMatch(detail, /<hi>/);
  assert.match(detail, /&quot;port&quot;: 3000|"port": 3000/);
  assert.match(detail, /&lt;cfg&gt;/);
  assert.match(detail, /<a class="btn btn-outline btn-small" href="https:\/\/demo\.example\.com\/node" target="_blank" rel="noopener">Open demo<\/a>/);
  assert.equal((detail.match(/Open demo/g) || []).length, 1);
  assert.match(detail, /<a href="\/resume\/showcase\/">All projects<\/a>/);
});

test('code page: one block per code sample with file name, escaped code and description', () => {
  assert.match(code, /<h1>Fixture Project<\/h1>/);
  assert.match(code, /<h2>app\.js<\/h2>/);
  assert.match(code, /<h2>util\.js<\/h2>/);
  assert.match(code, /<code>let x = 1 &lt; 2;<\/code>/);
  assert.match(code, /Entry &lt;point&gt;/);
  assert.doesNotMatch(code, /<point>/);
});

test('sub-pages exist only for projects that have rows', () => {
  assert.ok(existsSync(join(out, 'resume/showcase/p1/index.html')));
  assert.ok(existsSync(join(out, 'resume/showcase/p1/code/index.html')));
  for (const id of ['p2', 'p3']) {
    assert.ok(!existsSync(join(out, `resume/showcase/${id}/index.html`)), `${id} demo page`);
    assert.ok(!existsSync(join(out, `resume/showcase/${id}/code/index.html`)), `${id} code page`);
  }
});

test('the project pages work without JavaScript: no script tags', () => {
  for (const html of [projects, showcase, detail, code]) assert.doesNotMatch(html, /<script/);
});
