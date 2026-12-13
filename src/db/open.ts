import * as SQLite from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { Ledger } from './ledger';
import { migrate } from './migrations';
import { SerializedDatabase, type LedgerDatabase } from './connection';
import { PlanStore } from './plan';
import { SummaryService } from '../engine/summary';
import { StatementImporter } from '../import/importer';
import { NotificationService } from '../notify/service';
import { deliverLocal } from '../notify/deliver';
import { SqlBriefStore, type BriefStore } from '../insights/store';

export interface LocalSession {
  db: LedgerDatabase; ledger: Ledger; profileId: string; manualSourceId: string;
  plan: PlanStore; summaries: SummaryService; importer: StatementImporter; notifications: NotificationService; briefs: BriefStore;
}
let opening: Promise<LocalSession> | null = null;

export function openLocalSession(): Promise<LocalSession> {
  if (!opening) {
    opening = (async () => {
      const db = await SQLite.openDatabaseAsync('spendi.db');
      try {
        const connection = new SerializedDatabase(db);
        await migrate(connection);
        await connection.runAsync("UPDATE sources SET enabled=0 WHERE kind='sms' AND enabled=1");
        const ledger = new Ledger(connection, randomUUID);
        const profileId = await ledger.ensureGuest();
        const manualSourceId = await ledger.ensureManualSource(profileId);
        const plan = new PlanStore(connection, randomUUID);
        const summaries = new SummaryService(connection, ledger, plan);
        return {
          db: connection, ledger, profileId, manualSourceId, plan, summaries,
          importer: new StatementImporter(ledger), briefs: new SqlBriefStore(connection),
          notifications: new NotificationService(connection, ledger, summaries, randomUUID, deliverLocal),
        };
      } catch (error) {
        await db.closeAsync();
        throw error;
      }
    })().catch(error => { opening = null; throw error; });
  }
  return opening;
}
