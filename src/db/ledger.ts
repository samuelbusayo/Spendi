import {AUTO_AFTER,THRESHOLD,rankRecipient,sortCategories} from '../engine/gmailRanking';
import type {AiRank,AiRanker} from '../insights/classifyClient';
import type { LedgerDatabase, SQLConnection } from './connection';
import type {
  AccountRecord, Direction, LedgerAPI, LinkSuggestion, Purpose, ReviewItem, ReviewReason, SaveBatchResult, SourceKind,
  TransactionCandidate, TransactionPatch, TransactionRecord, TransactionStatus,
} from '../domain/types';
import { normalizeDate, validateCandidate } from '../domain/validation';
import { classify, merchantKey, normalizeNarration, purposeFits, type CategoryRule } from '../engine/classify';
import { Preferences } from '../settings/preferences';
import { addDays } from '../engine/dates';

/** Gmail debits past the 72h window that nobody has sorted yet. Binds profile_id, cutoff. */
const OLDER_PENDING=`profile_id=? AND gmail_at IS NOT NULL AND gmail_at<? AND user_edited=0 AND status='posted'
  AND direction='debit' AND purpose IS NULL AND category IS NULL AND deferred_until IS NULL
  AND NOT EXISTS(SELECT 1 FROM reviews WHERE transaction_id=transactions.id AND reason='possible_own_transfer' AND resolved_at IS NULL)`;
const PURPOSES: readonly Purpose[] = ['income', 'expense', 'fee', 'own_transfer', 'loan', 'savings', 'refund', 'reversal'];
/** How far back a refund or reversal may point. */
const REFUND_WINDOW_DAYS = 30;

const SELECT_ROWS = `SELECT t.id, t.account_id AS accountId, a.name AS accountName,
  t.date,t.direction,t.amount_kobo AS amountKobo,t.currency,t.status,t.reference,t.narration,t.purpose,t.category,
  EXISTS(SELECT 1 FROM reviews r WHERE r.profile_id=t.profile_id AND r.transaction_id=t.id AND r.resolved_at IS NULL) AS needsReview,
  t.gmail_at AS gmailAt,t.counterparty,t.category_score AS categoryScore,t.updated_at AS editedAt,t.user_edited AS userEdited, t.deferred_until AS deferredUntil, t.classified_by AS classifiedBy
  FROM transactions t LEFT JOIN accounts a ON a.id=t.account_id AND a.profile_id=t.profile_id`;

interface StoredRow {
  id: string; account_id: string | null; date: string; direction: Direction | null; amount_kobo: number; currency: string;
  status: TransactionStatus | null; reference: string | null; narration: string | null; purpose: Purpose | null;
  category: string | null; user_edited: number; classified_by: string | null;
}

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
    return this.ensureSource(profileId, 'manual', 'Manual entries');
  }

  /** One enabled source per import kind (manual, csv, pdf). File imports hash rows, so one source suffices. */
  async ensureSource(profileId: string, kind: Extract<SourceKind, 'manual' | 'csv' | 'pdf'>, name: string): Promise<string> {
    return this.write(async tx => {
      const existing = await tx.getFirstAsync<{ id: string }>(
        "SELECT id FROM sources WHERE profile_id = ? AND kind = ? AND id NOT GLOB 'sample-*' ORDER BY rowid LIMIT 1", profileId, kind);
      if (existing) return existing.id;
      const id = this.newId();
      await tx.runAsync('INSERT INTO sources(id,profile_id,kind,name) VALUES (?,?,?,?)', id, profileId, kind, name);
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

  /** Store a stated balance. Older readings never overwrite newer ones. `asOf` is an ISO instant. */
  async recordBalance(profileId: string, accountId: string, balanceKobo: number, asOf: string): Promise<boolean> {
    const instant = new Date(asOf);
    if (!Number.isSafeInteger(balanceKobo) || !Number.isFinite(instant.getTime())) throw new Error('Invalid balance.');
    const iso = instant.toISOString();
    return this.write(async tx => (await tx.runAsync(
      'UPDATE accounts SET balance_kobo = ?, balance_as_of = ? WHERE profile_id = ? AND id = ? AND (balance_as_of IS NULL OR balance_as_of <= ?)',
      balanceKobo, iso, profileId, accountId, iso)).changes > 0);
  }

  async saveBatch(profileId: string, candidates: readonly TransactionCandidate[]): Promise<SaveBatchResult> {
    return this.write(async tx => {
      if (!await tx.getFirstAsync('SELECT id FROM profiles WHERE id = ?', profileId)) throw new Error('Profile not found.');
      const result: SaveBatchResult = { added: 0, matched: 0, review: 0, rejected: 0, transactionIds: [], rejections: [] };
      const rules = await this.rules(tx, profileId);
      const prefs = await new Preferences(tx).get<{customOnly?:boolean;categories?:string[]}>(profileId,'journey',{});
      const addedGmail=new Set<string>();
      for (const [index, candidate] of candidates.entries()) {
        let reason = validateCandidate(candidate);
        const source = !reason && await tx.getFirstAsync<{kind:string}>('SELECT kind FROM sources WHERE profile_id = ? AND id = ? AND enabled = 1', profileId, candidate.sourceId);
        if (!reason && !source) reason = 'Source is unavailable for this profile';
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
        const date = normalizeDate(candidate.date)!;
        const reference = candidate.reference?.trim() || null;
        const narration = candidate.narration?.trim() || null;

        const id = this.newId();
        const timestamp = this.now();
        const gmailAt=source && source.kind==='gmail' ? new Date(candidate.gmailAt??date+'T23:59:59.999+01:00').toISOString() : null;
        if(gmailAt)addedGmail.add(id);
        const classified = classify({ narration, direction: candidate.direction, purpose: candidate.purpose, category: candidate.category?.trim() || null }, rules);
        if(gmailAt && candidate.direction==='debit' && classified.by==='default'){
          classified.category=null;classified.purpose=null;
        }
        if (prefs.customOnly && classified.purpose === 'expense' && !candidate.category &&
            !prefs.categories?.includes(classified.category ?? '')) classified.category = null;
        await tx.runAsync(`INSERT INTO transactions(id,profile_id,account_id,date,direction,amount_kobo,currency,status,reference,narration,purpose,category,created_at,updated_at,classified_by,gmail_at,counterparty)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, profileId, candidate.accountId, date, candidate.direction, candidate.amountKobo, candidate.currency, candidate.status, reference, narration, classified.purpose, classified.category, timestamp, timestamp, classified.by,gmailAt,gmailAt?candidate.counterparty??null:null);
        await tx.runAsync('INSERT INTO transaction_sources(profile_id,source_id,source_key,transaction_id) VALUES (?,?,?,?)', profileId, candidate.sourceId, candidate.sourceKey, id);
        const reasons: ReviewReason[] = [];
        if (!narration) reasons.push('missing_narration');
        if (!candidate.direction) reasons.push('unknown_direction');
        if (!candidate.status) reasons.push('unknown_status');
        if (!classified.purpose) reasons.push('unknown_purpose');
        if (!candidate.accountId) reasons.push('unknown_account');
        const row: StoredRow = {
          id, account_id: candidate.accountId, date, direction: candidate.direction, amount_kobo: candidate.amountKobo, currency: candidate.currency,
          status: candidate.status, reference, narration, purpose: classified.purpose, category: classified.category, user_edited: 0, classified_by: classified.by,
        };
        reasons.push(...await this.suggestLinks(tx, profileId, row));
        for (const reviewReason of reasons) await this.openReview(tx, profileId, id, reviewReason);
        result.added++;
        if (reasons.length) result.review++;
        result.transactionIds.push(id);
      }
      if(addedGmail.size){
        const resolved=await this.rankOlder(tx,profileId);
        result.review-=[...addedGmail].filter(id=>resolved.has(id)).length;
        result.review=Math.max(0,result.review);
      }
      return result;
    });
  }

  /**
   * Sorts Gmail debits older than 72 hours that still have no category.
   * With `ai`, up to 40 rows not yet sent are scored by the AI service first;
   * the on-device model (user labels and known merchants) still runs for every row.
   * The higher score wins, and anything under 60% stays unclassified.
   */
  async classifyOlderGmail(profileId:string,ai?:AiRanker|null){
    let scores:Map<string,AiRank>|null=null;
    if(ai){
      const cutoff=new Date(Date.parse(this.now())-AUTO_AFTER).toISOString();
      const rows=await this.db.getAllAsync<{id:string;recipient:string|null}>(`SELECT id,COALESCE(counterparty,narration) AS recipient FROM transactions
        WHERE ${OLDER_PENDING} AND ai_checked_at IS NULL ORDER BY gmail_at DESC LIMIT 40`,profileId,cutoff);
      if(rows.length){
        const prefs=await new Preferences(this.db).get<{customOnly?:boolean;categories?:string[]}>(profileId,'journey',{});
        scores=await ai(rows,sortCategories(prefs)).catch(()=>null);
      }
    }
    return this.write(tx=>this.rankOlder(tx,profileId,scores));
  }

  private async rankOlder(tx:SQLConnection,profileId:string,aiScores:Map<string,AiRank>|null=null){
    const cutoff=new Date(Date.parse(this.now())-AUTO_AFTER).toISOString();
    const pending=await tx.getAllAsync<{id:string;counterparty:string|null;narration:string|null}>(`SELECT id,counterparty,narration FROM transactions
      WHERE ${OLDER_PENDING}`,profileId,cutoff);
    const resolved=new Set<string>();
    if(!pending.length)return resolved;
    const history=await tx.getAllAsync<{counterparty:string;category:string}>(`SELECT counterparty,category FROM transactions
      WHERE profile_id=? AND user_edited=1 AND purpose='expense' AND status='posted' AND category IS NOT NULL
      AND counterparty IS NOT NULL ORDER BY updated_at DESC LIMIT 500`,profileId);
    const prefs=await new Preferences(tx).get<{customOnly?:boolean;categories?:string[]}>(profileId,'journey',{});
    const allowed=(category:string|null)=>!!category&&(!prefs.customOnly||!!prefs.categories?.includes(category));
    for(const row of pending){
      const local={...rankRecipient(row.counterparty??row.narration,history),by:'recipient_model'};
      const remote=aiScores?.get(row.id);
      if(remote)await tx.runAsync('UPDATE transactions SET ai_checked_at=? WHERE profile_id=? AND id=?',this.now(),profileId,row.id);
      const options=[local,...(remote?[{...remote,by:'ai_model'}]:[])].filter(option=>allowed(option.category));
      const best=options.sort((a,b)=>b.score-a.score)[0];
      const score=Math.max(local.score,remote?.category?remote.score:0);
      if(!best||best.score<THRESHOLD){
        await tx.runAsync('UPDATE transactions SET category_score=? WHERE id=? AND category_score IS NOT ?',score,row.id,score);
        continue;
      }
      await tx.runAsync(`UPDATE transactions SET category_score=?,category=?,purpose='expense',classified_by=?,
        narration=COALESCE(narration,counterparty),updated_at=? WHERE profile_id=? AND id=? AND user_edited=0`,best.score,best.category,best.by,this.now(),profileId,row.id);
      await this.resolveReview(tx,profileId,row.id,['missing_narration','unknown_purpose']);
      resolved.add(row.id);
    }
    return resolved;
  }

  private async rules(tx: SQLConnection, profileId: string): Promise<CategoryRule[]> {
    return tx.getAllAsync<CategoryRule>('SELECT pattern,direction,purpose,category FROM category_rules WHERE profile_id = ?', profileId);
  }

  private async openReview(tx: SQLConnection, profileId: string, transactionId: string, reason: ReviewReason): Promise<void> {
    await tx.runAsync(`INSERT INTO reviews(id,profile_id,transaction_id,reason,created_at) VALUES (?,?,?,?,?)
      ON CONFLICT(transaction_id,reason) DO UPDATE SET resolved_at = NULL`, this.newId(), profileId, transactionId, reason, this.now());
  }

  private async resolveReview(tx: SQLConnection, profileId: string, transactionId: string, reasons: readonly ReviewReason[]): Promise<void> {
    for (const reason of reasons) {
      await tx.runAsync('UPDATE reviews SET resolved_at = ? WHERE profile_id = ? AND transaction_id = ? AND reason = ? AND resolved_at IS NULL', this.now(), profileId, transactionId, reason);
    }
  }

  /** Suggest refund/reversal originals and own-account transfer pairs. Returns review reasons to open. */
  private async suggestLinks(tx: SQLConnection, profileId: string, row: StoredRow): Promise<ReviewReason[]> {
    if (row.status !== 'posted' || !row.direction) return [];
    const reasons: ReviewReason[] = [];
    if (row.direction === 'credit' && (row.purpose === 'refund' || row.purpose === 'reversal')) {
      const kind = row.purpose;
      const originals = await tx.getAllAsync<{ id: string; reference: string | null; amount_kobo: number; date: string }>(`SELECT id,reference,amount_kobo,date FROM transactions
        WHERE profile_id = ? AND direction = 'debit' AND status = 'posted' AND currency = ? AND amount_kobo >= ? AND date BETWEEN ? AND ?
          AND (? IS NULL OR account_id IS NULL OR account_id = ?) AND id != ?
          AND NOT EXISTS (SELECT 1 FROM transaction_links l WHERE l.profile_id = transactions.profile_id AND l.target_id = transactions.id AND l.status = 'confirmed' AND l.kind = 'reversal')
        ORDER BY (amount_kobo = ?) DESC, date DESC LIMIT 5`,
        profileId, row.currency, row.amount_kobo, addDays(row.date, -REFUND_WINDOW_DAYS), row.date, row.account_id, row.account_id, row.id, row.amount_kobo);
      const byReference = row.reference ? originals.find(original => original.reference === row.reference) : undefined;
      const best = byReference ?? originals[0];
      if (best) {
        const status = byReference ? 'confirmed' : 'suggested';
        await tx.runAsync('INSERT OR IGNORE INTO transaction_links(id,profile_id,transaction_id,target_id,kind,status,created_at) VALUES (?,?,?,?,?,?,?)',
          this.newId(), profileId, row.id, best.id, kind, status, this.now());
        if (status === 'suggested') reasons.push('link_refund');
      }
    }
    if (row.account_id && row.purpose !== 'refund' && row.purpose !== 'reversal') {
      const opposite = row.direction === 'debit' ? 'credit' : 'debit';
      const pair = await tx.getFirstAsync<{ id: string }>(`SELECT id FROM transactions WHERE profile_id = ? AND direction = ? AND status = 'posted'
          AND amount_kobo = ? AND currency = ? AND account_id IS NOT NULL AND account_id != ? AND date BETWEEN ? AND ?
          AND NOT EXISTS (SELECT 1 FROM transaction_links l WHERE l.profile_id = transactions.profile_id AND l.kind = 'own_transfer' AND l.status != 'rejected' AND (l.transaction_id = transactions.id OR l.target_id = transactions.id))
        ORDER BY abs(julianday(date) - julianday(?)) LIMIT 1`,
        profileId, opposite, row.amount_kobo, row.currency, row.account_id, addDays(row.date, -1), addDays(row.date, 1), row.date);
      if (pair) {
        await tx.runAsync('INSERT OR IGNORE INTO transaction_links(id,profile_id,transaction_id,target_id,kind,status,created_at) VALUES (?,?,?,?,?,?,?)',
          this.newId(), profileId, row.id, pair.id, 'own_transfer', 'suggested', this.now());
        reasons.push('possible_own_transfer');
        await this.openReview(tx, profileId, pair.id, 'possible_own_transfer');
      }
    }
    return reasons;
  }

  async listTransactions(profileId: string): Promise<TransactionRecord[]> {
    return this.db.getAllAsync<TransactionRecord>(`${SELECT_ROWS} WHERE t.profile_id = ? ORDER BY t.date DESC,t.created_at DESC,t.id DESC`, profileId);
  }

  async getTransaction(profileId: string, id: string): Promise<TransactionRecord | null> {
    return this.db.getFirstAsync<TransactionRecord>(`${SELECT_ROWS} WHERE t.profile_id = ? AND t.id = ?`, profileId, id);
  }

  async listLinks(profileId: string): Promise<LinkSuggestion[]> {
    return this.db.getAllAsync<LinkSuggestion>('SELECT id,kind,transaction_id AS transactionId,target_id AS targetId,status FROM transaction_links WHERE profile_id = ?', profileId);
  }

  /**
   * A4 saved correction. Marks the row user-edited so imports and rules never overwrite it,
   * closes the review reasons it answers and, with `remember`, learns a merchant rule and
   * re-applies it to similar rows the user has not edited.
   */
  async updateTransaction(profileId: string, id: string, patch: TransactionPatch, options: { remember?: boolean } = {}): Promise<{ relabelled: number }> {
    if (patch.purpose !== undefined && !PURPOSES.includes(patch.purpose)) throw new Error('Choose a valid purpose.');
    if (patch.narration !== undefined && patch.narration !== null && (typeof patch.narration !== 'string' || patch.narration.length > 2000)) throw new Error('Description is too long.');
    if (patch.category !== undefined && patch.category !== null && patch.category.length > 100) throw new Error('Category is too long.');
    return this.write(async tx => {
      const row = await tx.getFirstAsync<StoredRow>('SELECT id,account_id,date,direction,amount_kobo,currency,status,reference,narration,purpose,category,user_edited,classified_by FROM transactions WHERE profile_id = ? AND id = ?', profileId, id);
      if (!row) throw new Error('Transaction not found.');
      const next = { ...row };
      if (patch.narration !== undefined) next.narration = patch.narration?.trim() || null;
      if (patch.direction !== undefined) next.direction = patch.direction;
      if (patch.status !== undefined) next.status = patch.status;
      if (patch.purpose !== undefined) next.purpose = patch.purpose;
      if (patch.category !== undefined) next.category = patch.category?.trim() || null;
      if (patch.accountId !== undefined) {
        if (patch.accountId && !await tx.getFirstAsync('SELECT id FROM accounts WHERE profile_id = ? AND id = ? AND currency = ?', profileId, patch.accountId, row.currency)) throw new Error('Choose an account in the same currency.');
        next.account_id = patch.accountId;
      }
      if (next.purpose && !purposeFits(next.purpose, next.direction)) throw new Error('That purpose does not match the money direction.');
      if (next.purpose === 'expense' && !next.category) throw new Error('Choose a spending category.');
      await tx.runAsync(`UPDATE transactions SET account_id=?,direction=?,status=?,narration=?,purpose=?,category=?,user_edited=1,classified_by='user',category_score=NULL,deferred_until=NULL,updated_at=? WHERE profile_id=? AND id=?`,
        next.account_id, next.direction, next.status, next.narration, next.purpose, next.category, this.now(), profileId, id);
      const solved: ReviewReason[] = [];
      if (next.narration) solved.push('missing_narration');
      if (next.direction) solved.push('unknown_direction');
      if (next.status) solved.push('unknown_status');
      if (next.purpose) solved.push('unknown_purpose');
      if (next.account_id) solved.push('unknown_account');
      await this.resolveReview(tx, profileId, id, solved);

      let relabelled = 0;
      const key = options.remember && next.narration && next.purpose ? merchantKey(next.narration) : null;
      if (key && next.purpose) {
        const direction = next.direction ?? 'any';
        await tx.runAsync(`INSERT INTO category_rules(id,profile_id,pattern,direction,purpose,category,created_at) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT(profile_id,pattern,direction) DO UPDATE SET purpose = excluded.purpose, category = excluded.category`,
          this.newId(), profileId, key, direction, next.purpose, next.category, this.now());
        const similar = await tx.getAllAsync<{ id: string; narration: string }>(`SELECT id,narration FROM transactions WHERE profile_id = ? AND id != ? AND user_edited = 0
          AND narration IS NOT NULL AND (? = 'any' OR direction = ?) AND (classified_by IS NULL OR classified_by IN ('default','system_rule','user_rule'))`,
          profileId, id, direction, direction);
        for (const other of similar) {
          if (!` ${normalizeNarration(other.narration)} `.includes(` ${key} `)) continue;
          await tx.runAsync("UPDATE transactions SET purpose=?,category=?,classified_by='user_rule',updated_at=? WHERE profile_id=? AND id=?", next.purpose, next.category, this.now(), profileId, other.id);
          await this.resolveReview(tx, profileId, other.id, ['unknown_purpose']);
          relabelled++;
        }
      }
      return { relabelled };
    });
  }

  /** "Later": hide the row from the review queue until `until` (YYYY-MM-DD). It stays outside category totals. */
  async deferReview(profileId: string, id: string, until: string): Promise<void> {
    if (!normalizeDate(until) || until.length !== 10) throw new Error('Choose a date.');
    await this.write(async tx => {
      const changed = await tx.runAsync('UPDATE transactions SET deferred_until = ? WHERE profile_id = ? AND id = ?', until, profileId, id);
      if (!changed.changes) throw new Error('Transaction not found.');
    });
  }

  /** Open reviews, oldest first, excluding rows deferred past `asOf`. */
  async listReviews(profileId: string, asOf: string): Promise<ReviewItem[]> {
    const rows = await this.db.getAllAsync<TransactionRecord>(`${SELECT_ROWS}
      WHERE t.profile_id = ? AND (t.deferred_until IS NULL OR t.deferred_until <= ?)
        AND EXISTS(SELECT 1 FROM reviews r WHERE r.profile_id=t.profile_id AND r.transaction_id=t.id AND r.resolved_at IS NULL)
      ORDER BY t.date, t.created_at`, profileId, asOf);
    const reviews = await this.db.getAllAsync<{ transaction_id: string; reason: ReviewReason }>('SELECT transaction_id,reason FROM reviews WHERE profile_id = ? AND resolved_at IS NULL', profileId);
    const links = (await this.listLinks(profileId)).filter(link => link.status === 'suggested');
    return rows.map(transaction => ({
      transaction,
      reasons: reviews.filter(review => review.transaction_id === transaction.id).map(review => review.reason),
      links: links.filter(link => link.transactionId === transaction.id || link.targetId === transaction.id),
    }));
  }

  /** Confirm or reject a suggested refund/reversal/own-transfer link. */
  async resolveLink(profileId: string, linkId: string, accept: boolean): Promise<void> {
    await this.write(async tx => {
      const link = await tx.getFirstAsync<{ transaction_id: string; target_id: string; kind: LinkSuggestion['kind'] }>(
        'SELECT transaction_id,target_id,kind FROM transaction_links WHERE profile_id = ? AND id = ?', profileId, linkId);
      if (!link) throw new Error('Suggestion not found.');
      await tx.runAsync('UPDATE transaction_links SET status = ? WHERE profile_id = ? AND id = ?', accept ? 'confirmed' : 'rejected', profileId, linkId);
      if (link.kind === 'own_transfer') {
        if (accept) {
          for (const id of [link.transaction_id, link.target_id]) {
            await tx.runAsync("UPDATE transactions SET purpose='own_transfer',category='Own transfer',classified_by='user',user_edited=1,updated_at=? WHERE profile_id=? AND id=?", this.now(), profileId, id);
            await this.resolveReview(tx, profileId, id, ['unknown_purpose']);
          }
        }
        await this.resolveReview(tx, profileId, link.transaction_id, ['possible_own_transfer']);
        await this.resolveReview(tx, profileId, link.target_id, ['possible_own_transfer']);
      } else {
        if (accept) {
          // One original per refund: drop competing suggestions.
          await tx.runAsync("UPDATE transaction_links SET status='rejected' WHERE profile_id = ? AND transaction_id = ? AND id != ? AND status = 'suggested'", profileId, link.transaction_id, linkId);
        }
        await this.resolveReview(tx, profileId, link.transaction_id, ['link_refund']);
      }
    });
  }

  /** Manually link a refund/reversal credit to the debit it repays. */
  async linkRefund(profileId: string, creditId: string, debitId: string): Promise<void> {
    await this.write(async tx => {
      const credit = await tx.getFirstAsync<{ direction: string; purpose: string | null; currency: string }>('SELECT direction,purpose,currency FROM transactions WHERE profile_id = ? AND id = ?', profileId, creditId);
      const debit = await tx.getFirstAsync<{ direction: string; currency: string }>('SELECT direction,currency FROM transactions WHERE profile_id = ? AND id = ?', profileId, debitId);
      if (!credit || !debit || credit.direction !== 'credit' || debit.direction !== 'debit' || credit.currency !== debit.currency) throw new Error('Link a credit to a debit in the same currency.');
      const kind = credit.purpose === 'reversal' ? 'reversal' : 'refund';
      if (credit.purpose !== 'refund' && credit.purpose !== 'reversal') {
        await tx.runAsync("UPDATE transactions SET purpose='refund',category='Refunds',classified_by='user',user_edited=1,updated_at=? WHERE profile_id=? AND id=?", this.now(), profileId, creditId);
      }
      await tx.runAsync("UPDATE transaction_links SET status='rejected' WHERE profile_id = ? AND transaction_id = ? AND kind IN ('refund','reversal')", profileId, creditId);
      await tx.runAsync(`INSERT INTO transaction_links(id,profile_id,transaction_id,target_id,kind,status,created_at) VALUES (?,?,?,?,?,'confirmed',?)
        ON CONFLICT(profile_id,transaction_id,target_id) DO UPDATE SET status='confirmed', kind=excluded.kind`, this.newId(), profileId, creditId, debitId, kind, this.now());
      await this.resolveReview(tx, profileId, creditId, ['link_refund', 'unknown_purpose']);
    });
  }
}
