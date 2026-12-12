import type { LedgerDatabase, SQLConnection } from './connection';
import type { AccountRecord, LedgerAPI, SaveBatchResult, TransactionCandidate, TransactionRecord } from '../domain/types';
import { normalizeDate, validateCandidate } from '../domain/validation';

export class Ledger implements LedgerAPI {
  private pending: Promise<unknown> = Promise.resolve();
  constructor(private db: LedgerDatabase, private newId: () => string, private now = () => new Date().toISOString()) {}

  private write<T>(work: (tx: SQLConnection) => Promise<T>): Promise<T> {
    const next = this.pending.then(async () => {
      let result!: T;
      await this.db.transactionAsync(async tx => {
        result = await work(tx);
      });
      return result;
    });
    this.pending = next.catch(() => undefined);
    return next;
  }

  async ensureGuest(): Promise<string> {
    return this.write(async tx => {
      const existing = await tx.getFirstAsync<{ id: string }>("SELECT id FROM profiles WHERE kind = 'guest'");
      if (existing) return existing.id;
      const id = this.newId();
      await tx.runAsync("INSERT INTO profiles(id,name,kind,created_at) VALUES (?,?,'guest',?)", id, 'Guest', this.now());
      return id;
    });
  }

  async ensureManualSource(profileId: string): Promise<string> {
    return this.write(async tx => {
      const existing = await tx.getFirstAsync<{ id: string }>("SELECT id FROM sources WHERE profile_id = ? AND kind = 'manual'", profileId);
      if (existing) return existing.id;
      const id = this.newId();
      await tx.runAsync("INSERT INTO sources(id,profile_id,kind,name) VALUES (?,?,'manual',?)", id, profileId, 'Manual entries');
      return id;
    });
  }

  async createAccount(profileId: string, name: string, currency: string): Promise<string> {
    if (!name.trim() || name.trim().length > 100 || !/^[A-Z]{3}$/.test(currency)) throw new Error('Enter an account name and currency.');
    return this.write(async tx => {
      const existing = await tx.getFirstAsync<{ id: string }>('SELECT id FROM accounts WHERE profile_id = ? AND name = ? AND currency = ?', profileId, name.trim(), currency);
      if (existing) return existing.id;
      const id = this.newId();
      await tx.runAsync('INSERT INTO accounts(id,profile_id,name,currency) VALUES (?,?,?,?)', id, profileId, name.trim(), currency);
      return id;
    });
  }

  async listAccounts(profileId: string): Promise<AccountRecord[]> {
    return this.db.getAllAsync('SELECT id,name,currency FROM accounts WHERE profile_id = ? ORDER BY name', profileId);
  }

  async saveBatch(profileId: string, candidates: readonly TransactionCandidate[]): Promise<SaveBatchResult> {
    return this.write(async tx => {
      if (!await tx.getFirstAsync('SELECT id FROM profiles WHERE id = ?', profileId)) throw new Error('Profile not found.');
      const result: SaveBatchResult = { added: 0, matched: 0, review: 0, rejected: 0, transactionIds: [], rejections: [] };
      for (const [index, candidate] of candidates.entries()) {
        let reason = validateCandidate(candidate);
        if (!reason && !await tx.getFirstAsync('SELECT id FROM sources WHERE profile_id = ? AND id = ? AND enabled = 1', profileId, candidate.sourceId)) reason = 'Source is unavailable for this profile';
        if (!reason && candidate.accountId !== null && !await tx.getFirstAsync('SELECT id FROM accounts WHERE profile_id = ? AND id = ? AND currency = ?', profileId, candidate.accountId, candidate.currency)) reason = 'Account or currency does not belong to this profile';
        if (reason) {
          result.rejected++;
          result.rejections.push({ index, reason });
          continue;
        }
        const existing = await tx.getFirstAsync<{ transaction_id: string }>('SELECT transaction_id FROM transaction_sources WHERE profile_id = ? AND source_id = ? AND source_key = ?', profileId, candidate.sourceId, candidate.sourceKey);
        if (existing) {
          result.matched++;
          result.transactionIds.push(existing.transaction_id);
          continue;
        }
        const id = this.newId();
        const timestamp = this.now();
        const narration = candidate.narration?.trim() || null;
        await tx.runAsync(`INSERT INTO transactions(id,profile_id,account_id,date,direction,amount_kobo,currency,status,reference,narration,purpose,category,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, profileId, candidate.accountId, normalizeDate(candidate.date), candidate.direction, candidate.amountKobo, candidate.currency, candidate.status, candidate.reference?.trim() || null, narration, candidate.purpose, candidate.category?.trim() || null, timestamp, timestamp);
        await tx.runAsync('INSERT INTO transaction_sources(profile_id,source_id,source_key,transaction_id) VALUES (?,?,?,?)', profileId, candidate.sourceId, candidate.sourceKey, id);
        const reasons = [!narration && 'missing_narration', !candidate.direction && 'unknown_direction', !candidate.status && 'unknown_status', !candidate.purpose && 'unknown_purpose', !candidate.accountId && 'unknown_account'].filter((value): value is string => Boolean(value));
        for (const reviewReason of reasons) {
          await tx.runAsync('INSERT INTO reviews(id,profile_id,transaction_id,reason,created_at) VALUES (?,?,?,?,?)', this.newId(), profileId, id, reviewReason, timestamp);
        }
        result.added++;
        if (reasons.length) result.review++;
        result.transactionIds.push(id);
      }
      return result;
    });
  }

  async listTransactions(profileId: string): Promise<TransactionRecord[]> {
    return this.db.getAllAsync<TransactionRecord>(`SELECT t.id, t.account_id AS accountId, a.name AS accountName,
      t.date,t.direction,t.amount_kobo AS amountKobo,t.currency,t.status,t.reference,t.narration,t.purpose,t.category,
      EXISTS(SELECT 1 FROM reviews r WHERE r.profile_id=t.profile_id AND r.transaction_id=t.id AND r.resolved_at IS NULL) AS needsReview
      FROM transactions t LEFT JOIN accounts a ON a.id=t.account_id AND a.profile_id=t.profile_id
      WHERE t.profile_id = ? ORDER BY t.date DESC,t.created_at DESC,t.id DESC`, profileId);
  }
}
