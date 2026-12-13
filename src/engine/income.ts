import type { TransactionRecord } from '../domain/types';
import { addDays, addMonths, daysBetween, endOfMonth, median, monthKey, stdev } from './dates';

/**
 * On-device payday and buffer inference (no AI, no network).
 * Recurring income = income credits of similar size (±20%) arriving on a regular cadence.
 * The strongest recurring stream sets the next payday; the buffer grows with spending volatility.
 */
export type Cadence = 'weekly' | 'biweekly' | 'monthly';

export interface IncomeProfile {
  currency: string;
  cadence: Cadence | null;
  /** Next expected payday strictly after asOf. Falls back to month end when no pattern exists. */
  nextPayday: string;
  lastPayday: string | null;
  expectedAmountKobo: number;
  confidence: 'high' | 'medium' | 'none';
  /** True when the expected payment is more than 5 days late. */
  overdue: boolean;
  monthlyIncomeKobo: number;
  monthlyEssentialKobo: number;
  monthlyDiscretionaryKobo: number;
  typicalDailySpendKobo: number;
  bufferKobo: number;
  explanation: string;
  transactionIds: string[];
}

const LOOKBACK_DAYS = 180;
const ESSENTIAL = new Set(['Rent', 'Bills', 'Data & airtime', 'Fuel', 'Health', 'Education', 'Bank charges']);

function cadenceOf(gap: number): Cadence | null {
  if (gap >= 6 && gap <= 8) return 'weekly';
  if (gap >= 13 && gap <= 16) return 'biweekly';
  if (gap >= 26 && gap <= 35) return 'monthly';
  return null;
}

function mode(values: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0;
}

interface Stream { rows: TransactionRecord[]; cadence: Cadence; gap: number; gapSpread: number }

function recurringStreams(credits: TransactionRecord[]): Stream[] {
  const clusters: TransactionRecord[][] = [];
  for (const row of [...credits].sort((a, b) => b.amountKobo - a.amountKobo)) {
    const cluster = clusters.find(group => {
      const centre = median(group.map(item => item.amountKobo));
      return Math.abs(row.amountKobo - centre) <= centre * 0.2;
    });
    if (cluster) cluster.push(row); else clusters.push([row]);
  }
  const streams: Stream[] = [];
  for (const cluster of clusters) {
    // One payment per date; split payments on the same day are summed by the bank alert anyway.
    const sorted = [...cluster].sort((a, b) => a.date.localeCompare(b.date)).filter((row, index, all) => index === 0 || row.date !== all[index - 1]!.date);
    if (sorted.length < 2) continue;
    const gaps = sorted.slice(1).map((row, index) => daysBetween(sorted[index]!.date, row.date));
    const gap = median(gaps);
    const cadence = cadenceOf(gap);
    if (cadence) streams.push({ rows: sorted, cadence, gap, gapSpread: stdev(gaps) });
  }
  return streams;
}

function nextAfter(stream: Stream, asOf: string): { next: string; overdue: boolean } {
  const last = stream.rows[stream.rows.length - 1]!.date;
  if (stream.cadence !== 'monthly') {
    let next = addDays(last, Math.round(stream.gap));
    const overdue = daysBetween(next, asOf) > 5;
    while (next <= asOf) next = addDays(next, Math.round(stream.gap));
    return { next, overdue };
  }
  const day = mode(stream.rows.map(row => Number(row.date.slice(8, 10))));
  let next = addMonths(last, 1, day);
  const overdue = daysBetween(next, asOf) > 5;
  while (next <= asOf) next = addMonths(next, 1, day);
  return { next, overdue };
}

export function inferIncome(rows: readonly TransactionRecord[], currency: string, asOf: string): IncomeProfile {
  const since = addDays(asOf, -LOOKBACK_DAYS);
  const posted = rows.filter(row => row.currency === currency && row.status === 'posted' && row.date >= since && row.date <= asOf);
  const credits = posted.filter(row => row.direction === 'credit' && row.purpose === 'income');
  const streams = recurringStreams(credits);
  const value = (stream: Stream) => median(stream.rows.map(row => row.amountKobo)) * (stream.cadence === 'monthly' ? 1 : stream.cadence === 'biweekly' ? 2 : 4)
    * (stream.rows.some(row => row.category === 'Salary') ? 2 : 1);
  const best = streams.sort((a, b) => value(b) - value(a))[0];

  // Monthly averages over the observed window (at most 3 full months back).
  const first = posted.map(row => row.date).sort()[0] ?? asOf;
  const spanDays = Math.max(30, Math.min(90, daysBetween(first, asOf) + 1));
  const windowStart = addDays(asOf, -spanDays + 1);
  const recent = posted.filter(row => row.date >= windowStart);
  const perMonth = (kobo: number) => Math.round((kobo * 30) / spanDays);
  const income = recent.filter(row => row.direction === 'credit' && row.purpose === 'income').reduce((sum, row) => sum + row.amountKobo, 0);
  const spending = recent.filter(row => row.direction === 'debit' && (row.purpose === 'expense' || row.purpose === 'fee'));
  const essential = spending.filter(row => ESSENTIAL.has(row.category ?? (row.purpose === 'fee' ? 'Bank charges' : ''))).reduce((sum, row) => sum + row.amountKobo, 0);
  const total = spending.reduce((sum, row) => sum + row.amountKobo, 0);

  // Buffer: half the month-to-month swing in spending plus 5% of income, at least 3 typical days.
  const monthly = new Map<string, number>();
  for (const row of posted.filter(item => item.direction === 'debit' && (item.purpose === 'expense' || item.purpose === 'fee'))) {
    monthly.set(monthKey(row.date), (monthly.get(monthKey(row.date)) ?? 0) + row.amountKobo);
  }
  monthly.delete(monthKey(asOf)); // the running month is incomplete
  const typicalDaily = Math.round(total / spanDays);
  const buffer = Math.round(Math.max(0.5 * stdev([...monthly.values()]) + 0.05 * perMonth(income), 3 * typicalDaily));

  const base = {
    currency, monthlyIncomeKobo: perMonth(income), monthlyEssentialKobo: perMonth(essential),
    monthlyDiscretionaryKobo: perMonth(total - essential), typicalDailySpendKobo: typicalDaily, bufferKobo: buffer,
  };
  if (!best) {
    const monthEnd = endOfMonth(asOf);
    return {
      ...base, cadence: null, nextPayday: monthEnd > asOf ? monthEnd : endOfMonth(addDays(asOf, 1)), lastPayday: null,
      expectedAmountKobo: 0, confidence: 'none', overdue: false, transactionIds: [],
      explanation: 'No regular income found yet, so plans run to the end of the month.',
    };
  }
  const { next, overdue } = nextAfter(best, asOf);
  const confidence = best.rows.length >= 3 && best.gapSpread <= 3 ? 'high' : 'medium';
  const expected = Math.round(median(best.rows.map(row => row.amountKobo)));
  return {
    ...base, cadence: best.cadence, nextPayday: next, lastPayday: best.rows[best.rows.length - 1]!.date,
    expectedAmountKobo: expected, confidence, overdue, transactionIds: best.rows.map(row => row.id),
    explanation: `${best.rows.length} ${best.cadence} income payments of similar size found${overdue ? '; the latest one looks late' : ''}.`,
  };
}
