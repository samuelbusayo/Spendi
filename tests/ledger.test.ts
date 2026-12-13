import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Ledger } from '../src/db/ledger';
import { migrate, migrations } from '../src/db/migrations';
import type { TransactionCandidate } from '../src/domain/types';
import { activityByCurrency, money } from '../src/domain/display';
import { normalizeDate, parseNaira } from '../src/domain/validation';

import { fixture } from './ledgerFixture';

test('migrations are repeatable and create all required tables', async t => {
  const f = await fixture(t);
  await migrate(f.db);
  const tables = await f.db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'");
  for (const name of ['profiles', 'accounts', 'sources', 'transactions', 'reviews', 'bills', 'goals', 'contributions', 'preferences', 'transaction_sources', 'category_rules', 'transaction_links', 'notifications']) assert.ok(tables.some(row => row.name === name));
  assert.equal((await f.db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version, migrations.length);
});

test('offline manual save persists once after database close and reopen', async t => {
  const f = await fixture(t);
  const entry = f.candidate();
  const first = await f.ledger.saveBatch(f.profileId, [entry]);
  assert.equal(first.added, 1);
  const reopened = await f.reopen();
  assert.equal(await reopened.ensureGuest(), f.profileId);
  assert.equal(await reopened.ensureManualSource(f.profileId), f.sourceId);
  assert.equal((await reopened.saveBatch(f.profileId, [entry])).matched, 1);
  const rows = await reopened.listTransactions(f.profileId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.amountKobo, entry.amountKobo);
  assert.equal(rows[0]?.narration, entry.narration);
});

test('same source key is idempotent; identical purchases with distinct keys survive', async t => {
  const f = await fixture(t);
  const entry = f.candidate();
  const result = await f.ledger.saveBatch(f.profileId, [entry, entry, { ...entry, sourceKey: randomUUID() }]);
  assert.equal(result.added, 2); assert.equal(result.matched, 1);
  assert.equal((await f.ledger.listTransactions(f.profileId)).length, 2);
});

test('reimports preserve user corrections', async t => {
  const f = await fixture(t); const entry = f.candidate();
  const result = await f.ledger.saveBatch(f.profileId, [entry]);
  await f.db.runAsync('UPDATE transactions SET narration=? WHERE id=?', 'Corrected description', result.transactionIds[0]!);
  await f.ledger.saveBatch(f.profileId, [entry]);
  assert.equal((await f.ledger.listTransactions(f.profileId))[0]?.narration, 'Corrected description');
});

test('profile isolation rejects foreign sources and accounts and hides records', async t => {
  const f = await fixture(t); const other = randomUUID();
  await f.db.runAsync("INSERT INTO profiles VALUES (?,?,'email',?)", other, 'Other', new Date().toISOString());
  const otherSource = await f.ledger.ensureManualSource(other);
  const result = await f.ledger.saveBatch(other, [f.candidate(), f.candidate({ sourceId: otherSource })]);
  assert.equal(result.rejected, 2);
  await f.ledger.saveBatch(f.profileId, [f.candidate()]);
  assert.equal((await f.ledger.listTransactions(other)).length, 0);
  await assert.rejects(f.db.runAsync("INSERT INTO transactions(id,profile_id,account_id,date,amount_kobo,currency,created_at,updated_at) VALUES (?,?,?,'2026-11-01',1,'NGN','now','now')", randomUUID(), other, f.accountId));
});

test('invalid inputs are reported by index while valid rows commit', async t => {
  const f = await fixture(t);
  const result = await f.ledger.saveBatch(f.profileId, [f.candidate({ amountKobo: 1.5 }), f.candidate({ amountKobo: -1 }), f.candidate({ amountKobo: Number.MAX_SAFE_INTEGER + 1 }), f.candidate({ date: '2026-02-30' }), f.candidate({ currency: 'ngn' }), f.candidate()]);
  assert.equal(result.rejected, 5); assert.equal(result.added, 1);
  assert.deepEqual(result.rejections.map(row => row.index), [0, 1, 2, 3, 4]);
});

test('missing details stay in the ledger and create review records', async t => {
  const f = await fixture(t);
  const result = await f.ledger.saveBatch(f.profileId, [f.candidate({ narration: '  ', direction: null, status: null, purpose: null, accountId: null })]);
  assert.equal(result.added, 1); assert.equal(result.review, 1);
  assert.equal((await f.ledger.listTransactions(f.profileId))[0]?.needsReview, 1);
  assert.equal((await f.db.getAllAsync('SELECT * FROM reviews')).length, 5);
  assert.deepEqual(activityByCurrency(await f.ledger.listTransactions(f.profileId)), []);
});

test('SQL failure rolls the whole batch back, including evidence and reviews', async t => {
  const f = await fixture(t);
  await f.db.execAsync("CREATE TRIGGER reject_test BEFORE INSERT ON transactions WHEN NEW.narration='Force failure' BEGIN SELECT RAISE(ABORT,'forced'); END;");
  await assert.rejects(f.ledger.saveBatch(f.profileId, [f.candidate({ narration: null }), f.candidate({ narration: 'Force failure' })]));
  for (const table of ['transactions', 'transaction_sources', 'reviews']) assert.equal((await f.db.getAllAsync(`SELECT * FROM ${table}`)).length, 0);
  assert.equal((await f.ledger.saveBatch(f.profileId, [f.candidate()])).added, 1);
});

test('concurrent submissions are serialized and source-key uniqueness holds', async t => {
  const f = await fixture(t); const entry = f.candidate();
  const results = await Promise.all([f.ledger.saveBatch(f.profileId, [entry]), f.ledger.saveBatch(f.profileId, [entry])]);
  assert.equal(results.reduce((total, result) => total + result.added, 0), 1);
  assert.equal(results.reduce((total, result) => total + result.matched, 0), 1);
});

test('reads wait for an unfinished transaction instead of exposing its writes', async t => {
  const f = await fixture(t);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let began!: () => void;
  const started = new Promise<void>(resolve => { began = resolve; });
  const writing = f.db.transactionAsync(async tx => {
    await tx.runAsync("UPDATE profiles SET name='Updated' WHERE id=?", f.profileId);
    began(); await gate;
  });
  await started;
  let readFinished = false;
  const reading = f.db.getFirstAsync<{ name: string }>('SELECT name FROM profiles WHERE id=?', f.profileId).then(row => { readFinished = true; return row; });
  await Promise.resolve();
  assert.equal(readFinished, false);
  release(); await writing;
  assert.equal((await reading)?.name, 'Updated');
});

test('activity excludes failed, pending, reversed and unknown statuses; currencies remain separate', async t => {
  const f = await fixture(t);
  const usd = await f.ledger.createAccount(f.profileId, 'Foreign', 'USD');
  await f.ledger.saveBatch(f.profileId, [f.candidate(), f.candidate({ direction: 'credit', purpose: 'income' }), ...(['failed', 'pending', 'reversed', null] as const).map(status => f.candidate({ status })), f.candidate({ currency: 'USD', accountId: usd })]);
  const groups = activityByCurrency(await f.ledger.listTransactions(f.profileId));
  assert.deepEqual(groups.find(row => row.currency === 'NGN'), { currency: 'NGN', debit: 12575n, credit: 12575n });
  assert.equal(groups.find(row => row.currency === 'USD')?.debit, 12575n);
});

test('newer schema is rejected without reset', async t => {
  const f = await fixture(t); await f.db.execAsync('PRAGMA user_version = 999');
  await assert.rejects(migrate(f.db), /newer version/);
  assert.equal((await f.db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version, 999);
});

test('money and Lagos dates are exact at boundaries', () => {
  assert.equal(parseNaira('12.57'), 1257); assert.equal(parseNaira('0.01'), 1);
  for (const invalid of ['0', '-1', '1.234', '1e3', '', 'Infinity', '1,000']) assert.equal(parseNaira(invalid), null);
  assert.equal(normalizeDate('2026-11-01T23:30:00Z'), '2026-11-02');
  assert.equal(normalizeDate('2026-11-01T23:30:00'), null);
  assert.equal(normalizeDate('2026-02-30T10:00:00Z'), null);
  assert.equal(money(9007199254740991n + 9007199254740991n, 'NGN'), 'NGN 180,143,985,094,819.82');
});
