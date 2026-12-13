import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './ledgerFixture';
import { resetDemoSamples, seedDemoProfile } from '../src/demo/seedDemo';
import { demoRows } from '../src/demo/sampleData';
import { APP_VARIANT } from '../src/variant';

test('committed variant is live; demo seed is opt-in', () => {
  assert.equal(APP_VARIANT, 'live');
});

test('demo seed fills the onboarded profile once across its banks and resets only samples', async t => {
  const f = await fixture(t);
  const expected = demoRows().length;
  const second = await f.ledger.createAccount(f.profileId, 'Second bank', 'NGN');
  await f.ledger.saveBatch(f.profileId, [f.candidate({ narration: 'Real entry' })]);

  await seedDemoProfile(f, f.profileId, randomUUID);
  await seedDemoProfile(f, f.profileId, randomUUID);
  const rows = await f.ledger.listTransactions(f.profileId);
  assert.equal(rows.length, expected + 1);
  assert.ok(rows.some(r => r.accountId === f.accountId) && rows.some(r => r.accountId === second), 'spread across the user\'s banks');
  assert.ok(rows.some(r => r.narration === null && r.needsReview), 'sample includes rows to review');

  await resetDemoSamples(f, f.profileId, randomUUID);
  const after = await f.ledger.listTransactions(f.profileId);
  assert.equal(after.length, expected + 1);
  assert.ok(after.some(r => r.narration === 'Real entry'), 'non-sample records survive reset');
});
