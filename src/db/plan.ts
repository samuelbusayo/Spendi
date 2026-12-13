import type { LedgerDatabase, SQLConnection } from './connection';
import type { ContributionRow, GoalPlan } from '../engine/goals';
import { validateSchedule } from '../engine/goals';
import type { BillRow } from '../engine/safeToSpend';
import { addDays, addMonths } from '../engine/dates';
import { normalizeDate } from '../domain/validation';

/** A5 storage: goals, contributions and bills. Pure maths lives in src/engine. */
export interface GoalInput {
  name: string;
  targetKobo: number;
  currency: string;
  deadline: string;
  schedule: string[];
  kind?: GoalPlan['kind'];
  recurrence?: GoalPlan['recurrence'];
  /** Money already saved before the goal was created, recorded as an opening contribution. */
  alreadySavedKobo?: number;
  sourceTransactionId?: string | null;
}

interface GoalRow { id: string; name: string; kind: GoalPlan['kind']; target_kobo: number; currency: string; deadline: string; schedule_json: string; recurrence: GoalPlan['recurrence']; status: GoalPlan['status'] }

function isDay(value: string): boolean { return /^\d{4}-\d{2}-\d{2}$/.test(value) && normalizeDate(value) === value; }

function checkGoal(input: Partial<GoalInput>): void {
  if (input.name !== undefined && (!input.name.trim() || input.name.trim().length > 80)) throw new Error('Give the goal a name.');
  if (input.targetKobo !== undefined && (!Number.isSafeInteger(input.targetKobo) || input.targetKobo <= 0)) throw new Error('Enter a target above zero.');
  if (input.currency !== undefined && !/^[A-Z]{3}$/.test(input.currency)) throw new Error('Choose a currency.');
  if (input.deadline !== undefined && !isDay(input.deadline)) throw new Error('Choose a deadline.');
  if (input.schedule !== undefined && input.schedule.some(date => !isDay(date))) throw new Error('Schedule dates are invalid.');
  if (input.alreadySavedKobo !== undefined && (!Number.isSafeInteger(input.alreadySavedKobo) || input.alreadySavedKobo < 0)) throw new Error('Saved amount cannot be negative.');
}

export class PlanStore {
  private pending: Promise<unknown> = Promise.resolve();
  constructor(private db: LedgerDatabase, private newId: () => string, private now = () => new Date().toISOString()) {}

  private write<T>(work: (tx: SQLConnection) => Promise<T>): Promise<T> {
    const next = this.pending.then(async () => {
      let result!: T;
      await this.db.transactionAsync(async tx => { result = await work(tx); });
      return result;
    });
    this.pending = next.catch(() => undefined);
    return next;
  }

  async listGoals(profileId: string, includeArchived = false): Promise<GoalPlan[]> {
    const rows = await this.db.getAllAsync<GoalRow>(`SELECT id,name,kind,target_kobo,currency,deadline,schedule_json,recurrence,status FROM goals
      WHERE profile_id = ? ${includeArchived ? '' : "AND status != 'archived'"} ORDER BY deadline`, profileId);
    return rows.map(row => {
      let schedule: string[] = [];
      try { schedule = JSON.parse(row.schedule_json) as string[]; } catch { schedule = []; }
      return { id: row.id, name: row.name, kind: row.kind, targetKobo: row.target_kobo, currency: row.currency, deadline: row.deadline,
        schedule: validateSchedule(schedule, row.deadline), recurrence: row.recurrence, status: row.status };
    });
  }

  async createGoal(profileId: string, input: GoalInput, today: string): Promise<string> {
    checkGoal(input);
    if (input.deadline < today) throw new Error('The deadline has already passed.');
    return this.write(async tx => {
      if (input.sourceTransactionId && !await tx.getFirstAsync('SELECT id FROM transactions WHERE profile_id = ? AND id = ?', profileId, input.sourceTransactionId)) throw new Error('Transaction not found.');
      const id = this.newId();
      await tx.runAsync(`INSERT INTO goals(id,profile_id,name,target_kobo,currency,deadline,schedule_json,kind,recurrence,status,created_at,source_transaction_id)
        VALUES (?,?,?,?,?,?,?,?,?,'active',?,?)`, id, profileId, input.name.trim(), input.targetKobo, input.currency, input.deadline,
        JSON.stringify(validateSchedule(input.schedule, input.deadline)), input.kind ?? 'custom', input.recurrence ?? null, this.now(), input.sourceTransactionId ?? null);
      if (input.alreadySavedKobo) {
        await tx.runAsync('INSERT INTO contributions(id,profile_id,goal_id,amount_kobo,date,transaction_id) VALUES (?,?,?,?,?,NULL)', this.newId(), profileId, id, input.alreadySavedKobo, today);
      }
      return id;
    });
  }

  /** Edit target, deadline, schedule or name. Changing the saved amount is done with an adjustment contribution. */
  async updateGoal(profileId: string, goalId: string, patch: Partial<Pick<GoalInput, 'name' | 'targetKobo' | 'deadline' | 'schedule'>>): Promise<void> {
    checkGoal(patch);
    await this.write(async tx => {
      const row = await tx.getFirstAsync<GoalRow>('SELECT id,name,kind,target_kobo,currency,deadline,schedule_json,recurrence,status FROM goals WHERE profile_id = ? AND id = ?', profileId, goalId);
      if (!row) throw new Error('Goal not found.');
      const deadline = patch.deadline ?? row.deadline;
      const schedule = patch.schedule ?? (JSON.parse(row.schedule_json) as string[]);
      await tx.runAsync('UPDATE goals SET name=?,target_kobo=?,deadline=?,schedule_json=? WHERE profile_id=? AND id=?',
        patch.name?.trim() ?? row.name, patch.targetKobo ?? row.target_kobo, deadline, JSON.stringify(validateSchedule(schedule, deadline)), profileId, goalId);
    });
  }

  /** Set the saved total directly by recording the difference as an adjustment. */
  async setSaved(profileId: string, goalId: string, savedKobo: number, date: string): Promise<void> {
    if (!Number.isSafeInteger(savedKobo) || savedKobo < 0) throw new Error('Saved amount cannot be negative.');
    await this.write(async tx => {
      if (!await tx.getFirstAsync('SELECT id FROM goals WHERE profile_id = ? AND id = ?', profileId, goalId)) throw new Error('Goal not found.');
      const current = (await tx.getFirstAsync<{ total: number | null }>('SELECT SUM(amount_kobo) AS total FROM contributions WHERE profile_id = ? AND goal_id = ?', profileId, goalId))?.total ?? 0;
      const delta = savedKobo - current;
      if (delta) await tx.runAsync('INSERT INTO contributions(id,profile_id,goal_id,amount_kobo,date,transaction_id) VALUES (?,?,?,?,?,NULL)', this.newId(), profileId, goalId, delta, date);
    });
  }

  async archiveGoal(profileId: string, goalId: string): Promise<void> {
    await this.db.runAsync("UPDATE goals SET status='archived' WHERE profile_id = ? AND id = ?", profileId, goalId);
  }

  /** Close a finished yearly goal and open the next cycle with the same target and a fresh schedule. */
  async renewGoal(profileId: string, goalId: string, today: string): Promise<string | null> {
    const goal = (await this.listGoals(profileId)).find(item => item.id === goalId);
    if (!goal || goal.recurrence !== 'yearly') return null;
    const deadline = addMonths(goal.deadline, 12);
    const shift = goal.schedule.map(date => addMonths(date, 12, Number(date.slice(8, 10))));
    await this.db.runAsync("UPDATE goals SET status='completed' WHERE profile_id = ? AND id = ?", profileId, goalId);
    return this.createGoal(profileId, { name: goal.name, targetKobo: goal.targetKobo, currency: goal.currency, deadline, schedule: shift.filter(date => date > today), kind: goal.kind, recurrence: 'yearly' }, today);
  }

  async listContributions(profileId: string): Promise<ContributionRow[]> {
    return this.db.getAllAsync<ContributionRow>('SELECT id,goal_id AS goalId,amount_kobo AS amountKobo,date,transaction_id AS transactionId FROM contributions WHERE profile_id = ? ORDER BY date', profileId);
  }

  /** Manual "I saved ₦X" (positive) or "I withdrew ₦X" (negative). */
  async addContribution(profileId: string, goalId: string, amountKobo: number, date: string): Promise<string> {
    if (!Number.isSafeInteger(amountKobo) || amountKobo === 0) throw new Error('Enter an amount.');
    if (!isDay(date)) throw new Error('Choose a date.');
    return this.write(async tx => {
      if (!await tx.getFirstAsync('SELECT id FROM goals WHERE profile_id = ? AND id = ?', profileId, goalId)) throw new Error('Goal not found.');
      const id = this.newId();
      await tx.runAsync('INSERT INTO contributions(id,profile_id,goal_id,amount_kobo,date,transaction_id) VALUES (?,?,?,?,?,NULL)', id, profileId, goalId, amountKobo, date);
      return id;
    });
  }

  /**
   * Count a savings-tagged transaction toward a goal (user confirmed). A debit into savings adds;
   * a credit out of savings is a withdrawal. A transaction counts toward one goal only.
   */
  async linkTransaction(profileId: string, goalId: string, transactionId: string): Promise<string> {
    return this.write(async tx => {
      const goal = await tx.getFirstAsync<{ currency: string }>('SELECT currency FROM goals WHERE profile_id = ? AND id = ?', profileId, goalId);
      const row = await tx.getFirstAsync<{ direction: string | null; amount_kobo: number; currency: string; date: string; status: string | null }>(
        'SELECT direction,amount_kobo,currency,date,status FROM transactions WHERE profile_id = ? AND id = ?', profileId, transactionId);
      if (!goal || !row) throw new Error('Goal or transaction not found.');
      if (row.currency !== goal.currency) throw new Error('Currencies differ; keep them in separate goals.');
      if (row.status !== 'posted' || !row.direction) throw new Error('Only completed transactions can count toward a goal.');
      if (await tx.getFirstAsync('SELECT id FROM contributions WHERE profile_id = ? AND transaction_id = ?', profileId, transactionId)) throw new Error('This transaction already counts toward a goal.');
      const id = this.newId();
      await tx.runAsync('INSERT INTO contributions(id,profile_id,goal_id,amount_kobo,date,transaction_id) VALUES (?,?,?,?,?,?)', id, profileId, goalId,
        row.direction === 'debit' ? row.amount_kobo : -row.amount_kobo, row.date, transactionId);
      return id;
    });
  }

  async removeContribution(profileId: string, contributionId: string): Promise<void> {
    await this.db.runAsync('DELETE FROM contributions WHERE profile_id = ? AND id = ?', profileId, contributionId);
  }

  /** Posted savings-purpose transactions not yet counted toward any goal. */
  async savingsSuggestions(profileId: string): Promise<{ id: string; date: string; amountKobo: number; currency: string; direction: string; narration: string | null }[]> {
    return this.db.getAllAsync(`SELECT t.id,t.date,t.amount_kobo AS amountKobo,t.currency,t.direction,t.narration FROM transactions t
      WHERE t.profile_id = ? AND t.purpose = 'savings' AND t.status = 'posted' AND t.direction IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM contributions c WHERE c.profile_id = t.profile_id AND c.transaction_id = t.id)
      ORDER BY t.date DESC`, profileId);
  }

  async listBills(profileId: string): Promise<BillRow[]> {
    return this.db.getAllAsync<BillRow>(`SELECT id,name,amount_kobo AS amountKobo,currency,due_date AS dueDate,recurrence,paid_transaction_id AS paidTransactionId
      FROM bills WHERE profile_id = ? ORDER BY due_date`, profileId);
  }

  async addBill(profileId: string, bill: { name: string; amountKobo: number; currency: string; dueDate: string; recurrence: BillRow['recurrence'] }): Promise<string> {
    if (!bill.name.trim() || !Number.isSafeInteger(bill.amountKobo) || bill.amountKobo <= 0 || !/^[A-Z]{3}$/.test(bill.currency) || !isDay(bill.dueDate)) throw new Error('Enter the bill name, amount and due date.');
    if (bill.recurrence !== null && !['weekly', 'monthly', 'yearly'].includes(bill.recurrence)) throw new Error('Choose how often the bill repeats.');
    const id = this.newId();
    await this.db.runAsync('INSERT INTO bills(id,profile_id,name,amount_kobo,currency,due_date,recurrence) VALUES (?,?,?,?,?,?,?)', id, profileId, bill.name.trim(), bill.amountKobo, bill.currency, bill.dueDate, bill.recurrence);
    return id;
  }

  async removeBill(profileId: string, billId: string): Promise<void> {
    await this.db.runAsync('DELETE FROM bills WHERE profile_id = ? AND id = ?', profileId, billId);
  }

  /** Mark this occurrence paid. Recurring bills roll to the next due date; one-off bills keep the payment link. */
  async markBillPaid(profileId: string, billId: string, transactionId: string | null): Promise<void> {
    await this.write(async tx => {
      const bill = await tx.getFirstAsync<{ due_date: string; recurrence: BillRow['recurrence'] }>('SELECT due_date,recurrence FROM bills WHERE profile_id = ? AND id = ?', profileId, billId);
      if (!bill) throw new Error('Bill not found.');
      if (transactionId && !await tx.getFirstAsync('SELECT id FROM transactions WHERE profile_id = ? AND id = ?', profileId, transactionId)) throw new Error('Transaction not found.');
      if (!bill.recurrence) {
        // One-off bill: keep it linked to its payment, or remove it when paid outside the ledger.
        if (transactionId) await tx.runAsync('UPDATE bills SET paid_transaction_id = ? WHERE profile_id = ? AND id = ?', transactionId, profileId, billId);
        else await tx.runAsync('DELETE FROM bills WHERE profile_id = ? AND id = ?', profileId, billId);
        return;
      }
      const next = bill.recurrence === 'weekly' ? addDays(bill.due_date, 7)
        : addMonths(bill.due_date, bill.recurrence === 'monthly' ? 1 : 12);
      await tx.runAsync('UPDATE bills SET due_date = ?, paid_transaction_id = NULL WHERE profile_id = ? AND id = ?', next, profileId, billId);
    });
  }
}
