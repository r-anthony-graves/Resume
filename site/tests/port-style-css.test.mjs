import { test } from 'node:test';
import assert from 'node:assert/strict';
import { port } from '../tools/port-style-css.mjs';

test('the root, colliding inner classes and the main selector are renamed; nothing else is', () => {
  const css = [
    '.board { --x: 1; }', '.board .card { a: b; }', '.board .card-x { c: d; }', '.board main { p: 1; }',
    '.board .chips li, .board .btn, .board .hero h1 { e: f; }', '.boardx { g: h; }',
    '@media (max-width: 760px) { .board main { p: 2; } }',
  ].join('\n');
  assert.equal(port(css, 'board'), [
    '.rs-board { --x: 1; }', '.rs-board .rs-card { a: b; }', '.rs-board .card-x { c: d; }', '.rs-board .rs-main { p: 1; }',
    '.rs-board .rs-chips li, .rs-board .rs-btn, .rs-board .rs-hero h1 { e: f; }', '.boardx { g: h; }',
    '@media (max-width: 760px) { .rs-board .rs-main { p: 2; } }',
  ].join('\n'));
});
