import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Ledger } from '../src/db/ledger';
import { migrate } from '../src/db/migrations';
import { SerializedDatabase, type NativeConnection, type SQLValue } from '../src/db/connection';
import type { TransactionCandidate } from '../src/domain/types';

// Actual SQLite files, using the same schema and repository as native Expo.
// This adapter does not simulate the Expo bridge or Android lifecycle.
class TestConnection implements NativeConnection {
  native: DatabaseSync;
  constructor(path: string) { this.native = new DatabaseSync(path); }
  async execAsync(sql: string) { this.native.exec(sql); }
  async runAsync(sql: string, ...params: SQLValue[]) {
    const result = this.native.prepare(sql).run(...params);
    return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
  }
  async getFirstAsync<T>(sql: string, ...params: SQLValue[]): Promise<T | null> { return (this.native.prepare(sql).get(...params) as T | undefined) ?? null; }
  async getAllAsync<T>(sql: string, ...params: SQLValue[]): Promise<T[]> { return this.native.prepare(sql).all(...params) as T[]; }
  async withTransactionAsync(work: () => Promise<void>) {
    this.native.exec('BEGIN EXCLUSIVE');
    try { await work(); this.native.exec('COMMIT'); }
    catch (error) { this.native.exec('ROLLBACK'); throw error; }
  }
}

class TestDatabase extends SerializedDatabase {
  readonly native: DatabaseSync;
  constructor(path: string) {
    const connection = new TestConnection(path);
    super(connection);
    this.native = connection.native;
  }
}

export async function fixture(t: test.TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'spendi-test-'));
  const path = join(directory, 'ledger.db');
  let db = new TestDatabase(path);
  t.after(() => { db.native.close(); rmSync(directory, { recursive: true, force: true }); });
  await migrate(db);
  let ledger = new Ledger(db, randomUUID);
  const profileId = await ledger.ensureGuest();
  const sourceId = await ledger.ensureManualSource(profileId);
  const accountId = await ledger.createAccount(profileId, 'Test account', 'NGN');
  const candidate = (overrides: Partial<TransactionCandidate> = {}): TransactionCandidate => ({
    sourceId, sourceKey: randomUUID(), accountId, date: '2026-11-01', direction: 'debit',
    amountKobo: 12575, currency: 'NGN', status: 'posted', reference: null,
    narration: 'Lunch', purpose: 'expense', category: 'Food', ...overrides,
  });
  return { get db() { return db; }, get ledger() { return ledger; }, profileId, sourceId, accountId, candidate, async reopen() {
    db.native.close(); db = new TestDatabase(path); await migrate(db);
    ledger = new Ledger(db, randomUUID); return ledger;
  } };
}

