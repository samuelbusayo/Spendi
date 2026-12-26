import type { SQLConnection } from '../db/connection';
import type { Notice } from './planner';

/**
 * In-app notification inbox. Every notice lands here first; OS delivery is optional,
 * so nothing is lost when notification permission is denied.
 */
export interface InboxItem extends Notice { id: string; createdAt: string; deliveredAt: string | null; readAt: string | null }

interface Row { id: string; kind: Notice['kind']; dedupe_key: string; title: string; body: string; public_body: string; transaction_id: string | null; goal_id: string | null; created_at: string; delivered_at: string | null; read_at: string | null }

export class NotificationInbox {
  constructor(private db: SQLConnection, private newId: () => string, private now = () => new Date().toISOString()) {}

  /** Insert notices not seen before. Returns only the newly stored ones. */
  async add(profileId: string, notices: readonly Notice[]): Promise<InboxItem[]> {
    const added: InboxItem[] = [];
    for (const notice of notices) {
      const id = this.newId();
      const createdAt = this.now();
      const result = await this.db.runAsync(`INSERT OR IGNORE INTO notifications(id,profile_id,kind,dedupe_key,title,body,public_body,transaction_id,goal_id,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`, id, profileId, notice.kind, notice.dedupeKey, notice.title, notice.body, notice.publicBody,
        notice.transactionId ?? null, notice.goalId ?? null, createdAt);
      if (result.changes) added.push({ ...notice, id, createdAt, deliveredAt: null, readAt: null });
    }
    return added;
  }

  async list(profileId: string, limit = 100): Promise<InboxItem[]> {
    const rows = await this.db.getAllAsync<Row>('SELECT * FROM notifications WHERE profile_id = ? ORDER BY created_at DESC LIMIT ?', profileId, limit);
    return rows.map(row => ({
      id: row.id, kind: row.kind, dedupeKey: row.dedupe_key, title: row.title, body: row.body, publicBody: row.public_body,
      transactionId: row.transaction_id ?? undefined, goalId: row.goal_id ?? undefined, createdAt: row.created_at, deliveredAt: row.delivered_at, readAt: row.read_at,
    }));
  }

  async reviewTarget(profileId:string,id:string){
    return this.db.getFirstAsync<{transactionId:string|null}>(
      "SELECT transaction_id AS transactionId FROM notifications WHERE profile_id=? AND id=? AND kind IN ('missing_narration','missing_narration_batch')",profileId,id);
  }

  async unreadCount(profileId: string): Promise<number> {
    return (await this.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM notifications WHERE profile_id = ? AND read_at IS NULL', profileId))?.n ?? 0;
  }

  async markDelivered(profileId: string, ids: readonly string[]): Promise<void> {
    for (const id of ids) await this.db.runAsync('UPDATE notifications SET delivered_at = ? WHERE profile_id = ? AND id = ?', this.now(), profileId, id);
  }

  async markRead(profileId: string, id: string): Promise<void> {
    await this.db.runAsync('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE profile_id = ? AND id = ?', this.now(), profileId, id);
  }

  /** The on-screen banner was handled, so its inbox copy is read too. */
  async markReadByKey(profileId: string, dedupeKey: string): Promise<void> {
    await this.db.runAsync('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE profile_id = ? AND dedupe_key = ?', this.now(), profileId, dedupeKey);
  }

  /** A narration prompt is answered once the user describes the transaction. */
  async resolveTransaction(profileId: string, transactionId: string): Promise<void> {
    await this.db.runAsync("UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE profile_id = ? AND transaction_id = ? AND kind = 'missing_narration'", this.now(), profileId, transactionId);
  }
}
