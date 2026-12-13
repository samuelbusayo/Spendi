import type { TransactionRecord } from '../domain/types';
import { addDays, addMonths, daysBetween } from './dates';
import { lagosDate } from '../domain/validation';

/**
 * A6 daily safe-to-spend. Projects confirmed liquid funds until the next payday,
 * protects bills, goal instalments and the buffer exactly once, and divides the rest
 * by the days left. Without a fresh balance it asks for one instead of guessing.
 */
export interface AccountBalance { id: string; name: string; currency: string; balanceKobo: number | null; balanceAsOf: string | null }
export interface BillRow { id: string; name: string; amountKobo: number; currency: string; dueDate: string; recurrence: 'weekly' | 'monthly' | 'yearly' | null; paidTransactionId: string | null }
export interface Instalment { goalId: string; name: string; amountKobo: number; date: string }

export interface Obligation { kind: 'bill' | 'goal'; id: string; name: string; amountKobo: number; date: string }

export interface SafeToSpend {
  currency: string;
  asOf: string;
  nextPayday: string;
  daysLeft: number;
  liquidKobo: number | null;
  obligationsKobo: number;
  bufferKobo: number;
  availableKobo: number;
  dailyKobo: number;
  spentTodayKobo: number;
  remainingTodayKobo: number;
  shortfallKobo: number;
  status: 'ok' | 'tight' | 'overcommitted' | 'needs_balance';
  obligations: Obligation[];
  staleAccounts: string[];
  missingAccounts: string[];
  explanation: string;
}

const STALE_DAYS = 2;

function step(date: string, recurrence: BillRow['recurrence']): string | null {
  if (recurrence === 'weekly') return addDays(date, 7);
  if (recurrence === 'monthly') return addMonths(date, 1);
  if (recurrence === 'yearly') return addMonths(date, 12);
  return null;
}

/** Every unpaid bill occurrence from today until (not including) payday. Overdue unpaid bills count today. */
export function billsBefore(bills: readonly BillRow[], currency: string, asOf: string, until: string): Obligation[] {
  const out: Obligation[] = [];
  for (const bill of bills) {
    if (bill.currency !== currency) continue;
    let due: string | null = bill.dueDate;
    let first = true;
    for (let guard = 0; due && due < until && guard < 400; guard++) {
      const paid = first && bill.paidTransactionId !== null;
      if (!paid) out.push({ kind: 'bill', id: bill.id, name: bill.name, amountKobo: bill.amountKobo, date: due < asOf ? asOf : due });
      first = false;
      due = step(due, bill.recurrence);
    }
  }
  return out;
}

/** Liquid funds per account: last stated balance plus posted movements dated after it. */
export function liquidFunds(accounts: readonly AccountBalance[], rows: readonly TransactionRecord[], currency: string, asOf: string) {
  let total = 0;
  let known = 0;
  const stale: string[] = [];
  const missing: string[] = [];
  for (const account of accounts.filter(item => item.currency === currency)) {
    if (account.balanceKobo === null || !account.balanceAsOf) { missing.push(account.name); continue; }
    const snapshotDay = lagosDate(new Date(account.balanceAsOf));
    // Same-day rows are assumed included in the stated balance.
    const after = rows.filter(row => row.accountId === account.id && row.status === 'posted' && row.direction && row.date > snapshotDay && row.date <= asOf);
    const movement = after.reduce((sum, row) => sum + (row.direction === 'credit' ? row.amountKobo : -row.amountKobo), 0);
    total += account.balanceKobo + movement;
    known++;
    const unknownDirection = rows.some(row => row.accountId === account.id && row.status === 'posted' && !row.direction && row.date > snapshotDay);
    if (daysBetween(snapshotDay, asOf) > STALE_DAYS || unknownDirection) stale.push(account.name);
  }
  return { liquid: known ? total : null, stale, missing };
}

export function safeToSpend(input: {
  asOf: string;
  currency: string;
  accounts: readonly AccountBalance[];
  rows: readonly TransactionRecord[];
  bills: readonly BillRow[];
  instalments: readonly Instalment[];
  nextPayday: string;
  bufferKobo: number;
  typicalDailySpendKobo: number;
}): SafeToSpend {
  const { asOf, currency, nextPayday } = input;
  const daysLeft = Math.max(1, daysBetween(asOf, nextPayday));
  const { liquid, stale, missing } = liquidFunds(input.accounts, input.rows, input.currency, asOf);
  const goalItems: Obligation[] = input.instalments
    .filter(item => item.date >= asOf && item.date < nextPayday)
    .map(item => ({ kind: 'goal', id: item.goalId, name: item.name, amountKobo: item.amountKobo, date: item.date }));
  // A bill the goal is saving for (same amount on the goal deadline) is protected once, by the goal.
  const bills = billsBefore(input.bills, currency, asOf, nextPayday)
    .filter(bill => !goalItems.some(goal => goal.date === bill.date && goal.name === bill.name));
  const obligations = [...bills, ...goalItems].sort((a, b) => a.date.localeCompare(b.date));
  const obligationsKobo = obligations.reduce((sum, item) => sum + item.amountKobo, 0);
  const spentToday = input.rows.filter(row => row.currency === currency && row.date === asOf && row.status === 'posted' && row.direction === 'debit'
    && (row.purpose === 'expense' || row.purpose === 'fee')).reduce((sum, row) => sum + row.amountKobo, 0);

  const base = {
    currency, asOf, nextPayday, daysLeft, liquidKobo: liquid, obligationsKobo, bufferKobo: input.bufferKobo,
    spentTodayKobo: spentToday, obligations, staleAccounts: stale, missingAccounts: missing,
  };
  if (liquid === null) {
    return { ...base, availableKobo: 0, dailyKobo: 0, remainingTodayKobo: 0, shortfallKobo: 0, status: 'needs_balance',
      explanation: 'Add a current balance to see what is safe to spend.' };
  }
  // Today's spending is already out of the balance; add it back so the daily figure covers today too.
  const available = liquid + spentToday - obligationsKobo - input.bufferKobo;
  const daily = available > 0 ? Math.floor(available / daysLeft) : 0;
  const status: SafeToSpend['status'] = available < 0 ? 'overcommitted'
    : stale.length ? 'needs_balance'
      : input.typicalDailySpendKobo > 0 && daily < input.typicalDailySpendKobo * 0.5 ? 'tight' : 'ok';
  return {
    ...base, availableKobo: available, dailyKobo: daily, remainingTodayKobo: Math.max(0, daily - spentToday),
    shortfallKobo: available < 0 ? -available : 0, status,
    explanation: available < 0
      ? 'Upcoming bills, savings and your buffer exceed your balance before payday.'
      : `Balance after protecting ${obligations.length} upcoming payment${obligations.length === 1 ? '' : 's'} and a buffer, spread over ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`,
  };
}
