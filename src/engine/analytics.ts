import type { LinkSuggestion, TransactionRecord } from '../domain/types';
import { addDays, daysBetween, median } from './dates';

/**
 * A3 spending analytics. Pure functions over ledger rows:
 * - only posted rows count; pending, failed, reversed and unknown-status rows never do
 * - direction and purpose are separate: income = posted credit with purpose income,
 *   spending = posted debit with purpose expense or fee
 * - own transfers, savings and loan principal are reported apart, never as spending/income
 * - confirmed refund/reversal links reduce the original category once, capped at the original
 * - rows without narration or purpose stay visible as "unresolved", outside category totals
 */
export interface CategoryTotal { category: string; spentKobo: number; count: number; transactionIds: string[] }
export interface FlowTotal { inKobo: number; outKobo: number }

export interface PeriodSummary {
  currency: string;
  from: string;
  to: string;
  earnedKobo: number;
  spentKobo: number;
  feesKobo: number;
  refundsAppliedKobo: number;
  unlinkedRefundsKobo: number;
  ownTransfers: FlowTotal;
  savings: FlowTotal;
  loans: FlowTotal;
  unresolved: { count: number; creditKobo: number; debitKobo: number; transactionIds: string[] };
  excluded: { pending: number; failed: number; reversed: number; unknownStatus: number };
  categories: CategoryTotal[];
  transactionIds: string[];
}

export interface Habit {
  kind: 'rising_category' | 'new_category' | 'frequent_small' | 'payday_splurge' | 'betting';
  category: string | null;
  currentKobo: number;
  previousKobo: number;
  detail: string;
  transactionIds: string[];
}

export interface Coverage { complete: boolean; firstRecorded: string | null; lastRecorded: string | null; reasons: string[] }

/** Confirmed refund/reversal credits mapped to the amount each may still apply against its original. */
function refundAllocations(rows: readonly TransactionRecord[], links: readonly LinkSuggestion[]) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const usedOnTarget = new Map<string, number>();
  const result = new Map<string, { targetId: string; kobo: number; category: string }>();
  const confirmed = links.filter(link => link.status === 'confirmed' && (link.kind === 'refund' || link.kind === 'reversal'))
    .map(link => ({ link, credit: byId.get(link.transactionId), target: byId.get(link.targetId) }))
    .filter(entry => entry.credit && entry.target && entry.credit.status === 'posted' && entry.target.status === 'posted')
    .sort((a, b) => a.credit!.date.localeCompare(b.credit!.date));
  for (const { credit, target } of confirmed) {
    if (result.has(credit!.id)) continue; // one original per refund
    const used = usedOnTarget.get(target!.id) ?? 0;
    const kobo = Math.max(0, Math.min(credit!.amountKobo, target!.amountKobo - used));
    usedOnTarget.set(target!.id, used + kobo);
    result.set(credit!.id, { targetId: target!.id, kobo, category: target!.category ?? (target!.purpose === 'fee' ? 'Bank charges' : 'Other') });
  }
  return result;
}

export function isUnresolved(row: TransactionRecord): boolean {
  return row.status === 'posted' && (!row.direction || !row.narration || !row.purpose);
}

export function summarizePeriod(rows: readonly TransactionRecord[], links: readonly LinkSuggestion[], currency: string, from: string, to: string): PeriodSummary {
  const summary: PeriodSummary = {
    currency, from, to, earnedKobo: 0, spentKobo: 0, feesKobo: 0, refundsAppliedKobo: 0, unlinkedRefundsKobo: 0,
    ownTransfers: { inKobo: 0, outKobo: 0 }, savings: { inKobo: 0, outKobo: 0 }, loans: { inKobo: 0, outKobo: 0 },
    unresolved: { count: 0, creditKobo: 0, debitKobo: 0, transactionIds: [] },
    excluded: { pending: 0, failed: 0, reversed: 0, unknownStatus: 0 }, categories: [], transactionIds: [],
  };
  const refunds = refundAllocations(rows, links);
  const categories = new Map<string, CategoryTotal>();
  const bucket = (name: string) => {
    let entry = categories.get(name);
    if (!entry) { entry = { category: name, spentKobo: 0, count: 0, transactionIds: [] }; categories.set(name, entry); }
    return entry;
  };
  for (const row of rows) {
    if (row.currency !== currency || row.date < from || row.date > to) continue;
    if (row.status !== 'posted') {
      if (row.status === 'pending') summary.excluded.pending++;
      else if (row.status === 'failed') summary.excluded.failed++;
      else if (row.status === 'reversed') summary.excluded.reversed++;
      else summary.excluded.unknownStatus++;
      continue;
    }
    summary.transactionIds.push(row.id);
    if (isUnresolved(row) && row.purpose !== 'fee' && row.purpose !== 'refund' && row.purpose !== 'reversal') {
      summary.unresolved.count++;
      summary.unresolved.transactionIds.push(row.id);
      if (row.direction === 'credit') summary.unresolved.creditKobo += row.amountKobo;
      else if (row.direction === 'debit') summary.unresolved.debitKobo += row.amountKobo;
      continue;
    }
    const flow = (total: FlowTotal) => { if (row.direction === 'credit') total.inKobo += row.amountKobo; else total.outKobo += row.amountKobo; };
    switch (row.purpose) {
      case 'income': if (row.direction === 'credit') summary.earnedKobo += row.amountKobo; break;
      case 'expense':
      case 'fee': {
        if (row.direction !== 'debit') break;
        summary.spentKobo += row.amountKobo;
        if (row.purpose === 'fee') summary.feesKobo += row.amountKobo;
        const entry = bucket(row.category ?? (row.purpose === 'fee' ? 'Bank charges' : 'Other'));
        entry.spentKobo += row.amountKobo; entry.count++; entry.transactionIds.push(row.id);
        break;
      }
      case 'refund':
      case 'reversal': {
        const allocation = refunds.get(row.id);
        if (!allocation) { summary.unlinkedRefundsKobo += row.amountKobo; break; }
        summary.refundsAppliedKobo += allocation.kobo;
        summary.spentKobo -= allocation.kobo;
        const entry = bucket(allocation.category);
        entry.spentKobo -= allocation.kobo; entry.transactionIds.push(row.id);
        break;
      }
      case 'own_transfer': flow(summary.ownTransfers); break;
      case 'savings': flow(summary.savings); break;
      case 'loan': flow(summary.loans); break;
    }
  }
  summary.spentKobo = Math.max(0, summary.spentKobo);
  summary.categories = [...categories.values()].map(entry => ({ ...entry, spentKobo: Math.max(0, entry.spentKobo) }))
    .filter(entry => entry.spentKobo > 0 || entry.count > 0)
    .sort((a, b) => b.spentKobo - a.spentKobo || a.category.localeCompare(b.category));
  return summary;
}

/** The equally long period immediately before [from, to]. */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const length = daysBetween(from, to) + 1;
  return { from: addDays(from, -length), to: addDays(from, -1) };
}

export function coverage(rows: readonly TransactionRecord[], currency: string, from: string, to: string, staleSources: readonly string[] = []): Coverage {
  const dates = rows.filter(row => row.currency === currency).map(row => row.date).sort();
  const firstRecorded = dates[0] ?? null;
  const lastRecorded = dates[dates.length - 1] ?? null;
  const reasons: string[] = [];
  if (!firstRecorded) reasons.push('no_records');
  else if (firstRecorded > from) reasons.push('records_start_after_period_start');
  for (const source of staleSources) reasons.push(`stale_source:${source}`);
  if (rows.some(row => row.currency === currency && row.date >= from && row.date <= to && isUnresolved(row))) reasons.push('unresolved_activity');
  return { complete: reasons.length === 0, firstRecorded, lastRecorded, reasons };
}

const DISCRETIONARY = new Set(['Food', 'Shopping', 'Betting', 'Other', 'Transport']);
export function isDiscretionary(category: string): boolean { return DISCRETIONARY.has(category); }

export function detectHabits(rows: readonly TransactionRecord[], current: PeriodSummary, previous: PeriodSummary): Habit[] {
  const habits: Habit[] = [];
  const days = daysBetween(current.from, current.to) + 1;
  const before = new Map(previous.categories.map(entry => [entry.category, entry]));
  for (const entry of current.categories) {
    const prior = before.get(entry.category);
    const material = current.spentKobo > 0 && entry.spentKobo >= current.spentKobo * 0.05;
    if (prior && prior.spentKobo > 0 && entry.spentKobo > prior.spentKobo * 1.25 && material) {
      habits.push({ kind: 'rising_category', category: entry.category, currentKobo: entry.spentKobo, previousKobo: prior.spentKobo,
        detail: `${Math.round((entry.spentKobo / prior.spentKobo - 1) * 100)}% more than the previous period`, transactionIds: entry.transactionIds });
    } else if (!prior && previous.spentKobo > 0 && entry.spentKobo >= current.spentKobo * 0.15) {
      habits.push({ kind: 'new_category', category: entry.category, currentKobo: entry.spentKobo, previousKobo: 0,
        detail: 'new this period', transactionIds: entry.transactionIds });
    }
    if (entry.count >= Math.max(8, Math.ceil(days / 3))) {
      const amounts = rows.filter(row => entry.transactionIds.includes(row.id) && row.direction === 'debit').map(row => row.amountKobo);
      const typical = median(amounts);
      const allTypical = median(rows.filter(row => current.transactionIds.includes(row.id) && row.direction === 'debit').map(row => row.amountKobo));
      if (typical <= allTypical) {
        habits.push({ kind: 'frequent_small', category: entry.category, currentKobo: entry.spentKobo, previousKobo: before.get(entry.category)?.spentKobo ?? 0,
          detail: `${entry.count} purchases in ${days} days`, transactionIds: entry.transactionIds });
      }
    }
    if (entry.category === 'Betting') {
      habits.push({ kind: 'betting', category: 'Betting', currentKobo: entry.spentKobo, previousKobo: before.get('Betting')?.spentKobo ?? 0,
        detail: `${entry.count} betting payments`, transactionIds: entry.transactionIds });
    }
  }
  // Payday splurge: a large share of spending in the 3 days after the biggest income credit.
  const inPeriod = rows.filter(row => current.transactionIds.includes(row.id));
  const payday = inPeriod.filter(row => row.purpose === 'income' && row.direction === 'credit').sort((a, b) => b.amountKobo - a.amountKobo)[0];
  if (payday && current.spentKobo > 0) {
    const window = inPeriod.filter(row => row.direction === 'debit' && (row.purpose === 'expense' || row.purpose === 'fee') && row.date >= payday.date && row.date <= addDays(payday.date, 3));
    const total = window.reduce((sum, row) => sum + row.amountKobo, 0);
    if (days >= 14 && total >= current.spentKobo * 0.35) {
      habits.push({ kind: 'payday_splurge', category: null, currentKobo: total, previousKobo: 0,
        detail: `${Math.round((total / current.spentKobo) * 100)}% of spending within 3 days of income`, transactionIds: window.map(row => row.id) });
    }
  }
  return habits;
}
