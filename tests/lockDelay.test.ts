import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockDelay, lockDelayLabel, shouldLock } from '../src/ui/lockDelay';

test('missing or unknown delay means immediately', () => {
  assert.equal(lockDelay(undefined), 0);
  assert.equal(lockDelay(45), 0);
  assert.equal(lockDelay('60'), 0);
  assert.equal(lockDelay(120), 120);
  assert.equal(lockDelayLabel(undefined), 'Immediately');
  assert.equal(lockDelayLabel(300), '5 minutes');
});

test('locks only once the grace period has passed', () => {
  assert.equal(shouldLock(1_000, 1_000, 0), true);
  assert.equal(shouldLock(0, 29_999, 30), false);
  assert.equal(shouldLock(0, 30_000, 30), true);
  assert.equal(shouldLock(0, 119_000, 120), false);
  assert.equal(shouldLock(0, 301_000, 300), true);
});

test('a clock moved backwards locks', () => {
  assert.equal(shouldLock(10_000, 5_000, 300), true);
});
