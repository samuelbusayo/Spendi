import * as SQLite from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { Ledger } from './ledger';
import { migrate } from './migrations';
import { SerializedDatabase, type LedgerDatabase } from './connection';

export interface LocalSession { db: LedgerDatabase; ledger: Ledger; profileId: string; manualSourceId: string }
let opening: Promise<LocalSession> | null = null;

export function openLocalSession(): Promise<LocalSession> {
  if (!opening) {
    opening = (async () => {
      const db = await SQLite.openDatabaseAsync('spendi.db');
      try {
        const connection = new SerializedDatabase(db);
        await migrate(connection);
        const ledger = new Ledger(connection, randomUUID);
        const profileId = await ledger.ensureGuest();
        const manualSourceId = await ledger.ensureManualSource(profileId);
        return { db: connection, ledger, profileId, manualSourceId };
      } catch (error) {
        await db.closeAsync();
        throw error;
      }
    })().catch(error => { opening = null; throw error; });
  }
  return opening;
}
