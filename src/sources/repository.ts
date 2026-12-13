import type { LedgerDatabase, SQLConnection } from '../db/connection';
import { Preferences } from '../settings/preferences';
import { emptySummary, type ConnectableSourceKind, type StoredSourceState } from './types';

export interface SourceRow {
  id: string;
  kind: ConnectableSourceKind;
  enabled: boolean;
  lastSyncAt: string | null;
  cursor: string | null;
}

const NAMES: Record<ConnectableSourceKind, string> = { sms: 'SMS alerts', gmail: 'Gmail alerts' };
const stateKey = (sourceId: string) => `source_state:${sourceId}`;

export function defaultSourceState(): StoredSourceState {
  return { status: 'not_connected', lastAttemptAt: null, lastError: null, lastResult: null };
}

/** Sync bookkeeping for SMS/Gmail sources. Contains no message content. */
export class SourceRepository {
  private prefs: Preferences;
  constructor(private db: LedgerDatabase, private newId: () => string) {
    this.prefs = new Preferences(db);
  }

  async find(profileId: string, kind: ConnectableSourceKind): Promise<SourceRow | null> {
    const row = await this.db.getFirstAsync<{ id: string; enabled: number; last_sync_at: string | null; sync_cursor: string | null }>(
      'SELECT id, enabled, last_sync_at, sync_cursor FROM sources WHERE profile_id = ? AND kind = ? ORDER BY rowid LIMIT 1',
      profileId, kind);
    return row ? { id: row.id, kind, enabled: row.enabled === 1, lastSyncAt: row.last_sync_at, cursor: row.sync_cursor } : null;
  }

  /** Creates the source row once per profile and kind. New rows start disabled until access is granted. */
  async ensure(profileId: string, kind: ConnectableSourceKind): Promise<SourceRow> {
    let created: SourceRow | null = null;
    await this.db.transactionAsync(async tx => {
      const existing = await tx.getFirstAsync<{ id: string }>('SELECT id FROM sources WHERE profile_id = ? AND kind = ? LIMIT 1', profileId, kind);
      if (existing) return;
      const id = this.newId();
      await tx.runAsync('INSERT INTO sources(id, profile_id, kind, name, enabled) VALUES (?,?,?,?,0)', id, profileId, kind, NAMES[kind]);
      created = { id, kind, enabled: false, lastSyncAt: null, cursor: null };
    });
    return created ?? (await this.find(profileId, kind))!;
  }

  async setEnabled(profileId: string, sourceId: string, enabled: boolean): Promise<void> {
    await this.db.runAsync('UPDATE sources SET enabled = ? WHERE profile_id = ? AND id = ?', enabled ? 1 : 0, profileId, sourceId);
  }

  /** Call only after the page's saveBatch has committed. */
  async commitCursor(profileId: string, sourceId: string, cursor: string | null, syncedAt: string): Promise<void> {
    await this.db.runAsync('UPDATE sources SET sync_cursor = ?, last_sync_at = ? WHERE profile_id = ? AND id = ? AND enabled = 1',
      cursor, syncedAt, profileId, sourceId);
  }

  async clearCursor(profileId: string, sourceId: string): Promise<void> {
    await this.db.runAsync('UPDATE sources SET sync_cursor = NULL, last_sync_at = NULL WHERE profile_id = ? AND id = ?', profileId, sourceId);
  }

  async getState(profileId: string, sourceId: string): Promise<StoredSourceState> {
    const stored = await this.prefs.get<Partial<StoredSourceState>>(profileId, stateKey(sourceId), {});
    return { ...defaultSourceState(), ...stored, lastResult: stored.lastResult ? { ...emptySummary(), ...stored.lastResult } : null };
  }

  async setState(profileId: string, sourceId: string, patch: Partial<StoredSourceState>): Promise<StoredSourceState> {
    const next = { ...(await this.getState(profileId, sourceId)), ...patch };
    await this.prefs.set(profileId, stateKey(sourceId), next);
    return next;
  }

  /**
   * Removes evidence from this source. Transactions supported only by this source
   * are deleted (with their reviews); transactions also confirmed by another
   * source stay. Returns the number of transactions removed.
   */
  async removeRecords(profileId: string, sourceId: string): Promise<number> {
    let removed = 0;
    await this.db.transactionAsync(async tx => { removed = await this.removeEvidence(tx, profileId, sourceId); });
    return removed;
  }

  /** Sample importers create a dedicated source. Never infer sample data from dates, names or amounts. */
  async createSampleSource(profileId: string): Promise<string> {
    const id = 'sample-' + this.newId();
    await this.db.runAsync("INSERT INTO sources(id,profile_id,kind,name,enabled) VALUES (?,?,'csv','Sample import',1)", id, profileId);
    return id;
  }

  async resetSamples(profileId: string): Promise<number> {
    let removed = 0;
    await this.db.transactionAsync(async tx => {
      const samples = await tx.getAllAsync<{ id: string }>(
        "SELECT id FROM sources WHERE profile_id = ? AND kind = 'csv' AND id GLOB 'sample-*'", profileId);
      for (const { id } of samples) {
        removed += await this.removeEvidence(tx, profileId, id);
        await tx.runAsync('DELETE FROM sources WHERE profile_id = ? AND id = ?', profileId, id);
      }
    });
    return removed;
  }

  private async removeEvidence(tx: SQLConnection, profileId: string, sourceId: string): Promise<number> {
    const only = await tx.getAllAsync<{ transaction_id: string }>(
      `SELECT DISTINCT ts.transaction_id FROM transaction_sources ts
       WHERE ts.profile_id = ? AND ts.source_id = ?
         AND NOT EXISTS (SELECT 1 FROM transaction_sources o
           WHERE o.profile_id = ts.profile_id AND o.transaction_id = ts.transaction_id AND o.source_id != ts.source_id)`,
      profileId, sourceId);
    await tx.runAsync('DELETE FROM transaction_sources WHERE profile_id = ? AND source_id = ?', profileId, sourceId);
    for (const { transaction_id: id } of only) {
      await tx.runAsync('UPDATE bills SET paid_transaction_id = NULL WHERE profile_id = ? AND paid_transaction_id = ?', profileId, id);
      await tx.runAsync('UPDATE contributions SET transaction_id = NULL WHERE profile_id = ? AND transaction_id = ?', profileId, id);
      await tx.runAsync('DELETE FROM reviews WHERE profile_id = ? AND transaction_id = ?', profileId, id);
      await tx.runAsync('DELETE FROM transaction_links WHERE profile_id = ? AND (transaction_id = ? OR target_id = ?)', profileId, id, id);
      await tx.runAsync('DELETE FROM notifications WHERE profile_id = ? AND transaction_id = ?', profileId, id);
      await tx.runAsync('UPDATE goals SET source_transaction_id = NULL WHERE profile_id = ? AND source_transaction_id = ?', profileId, id);
      await tx.runAsync('DELETE FROM transactions WHERE profile_id = ? AND id = ?', profileId, id);
    }
    return only.length;
  }

  async countRecords(profileId: string, sourceId: string): Promise<number> {
    const row = await this.db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM transaction_sources WHERE profile_id = ? AND source_id = ?', profileId, sourceId);
    return row?.n ?? 0;
  }
}
