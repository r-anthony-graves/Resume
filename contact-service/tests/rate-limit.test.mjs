import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter } from '../rate-limit.mjs';

test('allows max per window per key, then blocks, then recovers', () => {
  let t = 0;
  const l = createLimiter({ max: 2, windowMs: 1000, now: () => t });
  assert.equal(l.allow('a'), true);
  assert.equal(l.allow('a'), true);
  assert.equal(l.allow('a'), false);
  assert.equal(l.allow('b'), true);   // another visitor is not affected
  t = 1001;
  assert.equal(l.allow('a'), true);
});

test('blocked attempts do not extend the block', () => {
  let t = 0;
  const l = createLimiter({ max: 1, windowMs: 1000, now: () => t });
  assert.equal(l.allow('a'), true);
  t = 900; assert.equal(l.allow('a'), false);
  t = 1001; assert.equal(l.allow('a'), true);
});

test('expired keys are forgotten so memory does not grow without bound', () => {
  let t = 0;
  const l = createLimiter({ max: 1, windowMs: 1000, now: () => t, maxKeys: 10 });
  for (let i = 0; i < 10; i++) l.allow(`k${i}`);
  assert.equal(l.size(), 10);
  t = 5000;
  l.allow('fresh');
  assert.equal(l.size(), 1);
});
