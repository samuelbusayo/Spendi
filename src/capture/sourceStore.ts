import type { LedgerDatabase } from '../db/connection';
import type { CaptureChannel } from './types';

export type CaptureState = 'idle' | 'syncing' | 'ok' | 'permission_denied' | 'needs_reconnect' | 'disabled' | 'unavailable' | 'error';

export interface CaptureStatus {
  state: CaptureState;
  at: string;
  /** User-facing explanation. Never contains message content or tokens. */
  detail: string | null;
}

export interface SourceSnapshot {
  id: string;
  kind: CaptureChannel;
  enabled: boolean;
  cursor: string | null;
  lastSyncAt: string | null;
  status: CaptureStatus | null;
}

const statusKey = (sourceId: string) => `capture.status.${sourceId}`;

/**
 * SMS/Gmail rows in the shared `sources` table plus their sync cursor and
 * status. Uses only the A2 schema; no migration is required.
 */
export class CaptureSourceStore {
  constructor(private db: LedgerDatabase, private newId: () => string, private now = () => new Date().toISOString()) {}

  /** Find or create the profile's single source for a channel. New sources start disabled. */
  async ensure(profileId: string, kind: CaptureChannel, name: string): Promise<string> {
    let id = '';
    await this.db.transactionAsync(async tx => {
      const existing = await tx.getFirstAsync<{ id: string }>('SELECT id FROM sources WHERE profile_id = ? AND kind = ? ORDER BY rowid LIMIT 1', profileId, kind);
      if (existing) { id = existing.id; return; }
      id = this.newId();
      await tx.runAsync('INSERT INTO sources(id,profile_id,kind,name,enabled) VALUES (?,?,?,?,0)', id, profileId, kind, name);
    });
    return id;
  }

  async get(profileId: string, sourceId: string): Promise<SourceSnapshot | null> {
    const row = await this.db.getFirstAsync<{ id: string; kind: CaptureChannel; enabled: number; sync_cursor: string | null; last_sync_at: string | null }>(
      "SELECT id,kind,enabled,sync_cursor,last_sync_at FROM sources WHERE profile_id = ? AND id = ? AND kind IN ('sms','gmail')", profileId, sourceId);
    if (!row) return null;
    const pref = await this.db.getFirstAsync<{ value_json: string }>('SELECT value_json FROM preferences WHERE profile_id = ? AND key = ?', profileId, statusKey(sourceId));
    let status: CaptureStatus | null = null;
    try { status = pref ? JSON.parse(pref.value_json) as CaptureStatus : null; } catch { status = null; }
    return { id: row.id, kind: row.kind, enabled: row.enabled === 1, cursor: row.sync_cursor, lastSyncAt: row.last_sync_at, status };
  }

  async setEnabled(profileId: string, sourceId: string, enabled: boolean): Promise<void> {
    await this.db.runAsync('UPDATE sources SET enabled = ? WHERE profile_id = ? AND id = ?', enabled ? 1 : 0, profileId, sourceId);
  }

  /** Call only after `saveBatch` has committed the page this cursor covers. */
  async advance(profileId: string, sourceId: string, cursor: string): Promise<void> {
    const result = await this.db.runAsync('UPDATE sources SET sync_cursor = ?, last_sync_at = ? WHERE profile_id = ? AND id = ? AND enabled = 1', cursor, this.now(), profileId, sourceId);
    if (!result.changes) throw new Error('Source disabled');
  }

  /** Forget the cursor so the next sync rescans the recent window (source keys keep it idempotent). */
  async resetCursor(profileId: string, sourceId: string): Promise<void> {
    await this.db.runAsync('UPDATE sources SET sync_cursor = NULL WHERE profile_id = ? AND id = ?', profileId, sourceId);
  }

  async setStatus(profileId: string, sourceId: string, state: CaptureState, detail: string | null = null): Promise<void> {
    const value: CaptureStatus = { state, at: this.now(), detail };
    await this.db.runAsync('INSERT INTO preferences(profile_id,key,value_json) VALUES (?,?,?) ON CONFLICT(profile_id,key) DO UPDATE SET value_json = excluded.value_json',
      profileId, statusKey(sourceId), JSON.stringify(value));
  }

  /** Source keys from `keys` already linked to a transaction for this source. */
  async knownKeys(profileId: string, sourceId: string, keys: readonly string[]): Promise<Set<string>> {
    const known = new Set<string>();
    for (let start = 0; start < keys.length; start += 400) {
      const chunk = keys.slice(start, start + 400);
      if (!chunk.length) continue;
      const rows = await this.db.getAllAsync<{ source_key: string }>(
        `SELECT source_key FROM transaction_sources WHERE profile_id = ? AND source_id = ? AND source_key IN (${chunk.map(() => '?').join(',')})`,
        profileId, sourceId, ...chunk);
      for (const row of rows) known.add(row.source_key);
    }
    return known;
  }

  async getPreference<T>(profileId: string, key: string): Promise<T | null> {
    const row = await this.db.getFirstAsync<{ value_json: string }>('SELECT value_json FROM preferences WHERE profile_id = ? AND key = ?', profileId, key);
    if (!row) return null;
    try { return JSON.parse(row.value_json) as T; } catch { return null; }
  }
}
