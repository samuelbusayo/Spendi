/**
 * Investor-demo sample data. Shared by the web design preview (App.web.tsx) and
 * the "demo" Android build, which seeds it once as an existing user's history.
 * Every value here is a labelled simulation; the live build never imports it.
 */
import { lagosDate } from '../domain/validation';
import { addMonths, startOfMonth } from '../engine/dates';
import type { Direction, Purpose } from '../domain/types';

export const DEMO_ACCOUNT_NAME = 'Everyday account';

export interface DemoRow {
  /** Stable key: re-seeding never duplicates a row. */
  key: string;
  date: string;
  direction: Direction;
  purpose: Purpose | null;
  amountKobo: number;
  narration: string | null;
  category: string | null;
}

function daysAgo(n: number, today: string) {
  const d = new Date(today + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - n);
  const iso = d.toISOString().slice(0, 10);
  // Keep the sample inside the current month so month and week views both have data.
  return iso.slice(0, 7) === today.slice(0, 7) ? iso : today;
}

type Seed = [string | null, Direction, Purpose | null, number, string | null, number];

/** Current month (two rows without narration, to show the review flow) plus five earlier months. */
export function demoRows(today = lagosDate()): DemoRow[] {
  const seeds: Seed[] = [
    ['Salary', 'credit', 'income', 45000000, null, 0],
    ['Chicken Republic', 'debit', 'expense', 650000, 'Food', 0],
    ['Bolt ride to work', 'debit', 'expense', 480000, 'Transport', 1],
    [null, 'debit', null, 1250000, null, 0],
    ['MTN monthly data', 'debit', 'expense', 1000000, 'Data', 2],
    ['Shoprite groceries', 'debit', 'expense', 2340000, 'Food', 3],
    ['Freelance project', 'credit', 'income', 8500000, null, 4],
    ['IKEDC electricity', 'debit', 'expense', 1500000, 'Bills', 5],
    ['Jumia order', 'debit', 'expense', 1890000, 'Shopping', 6],
    [null, 'credit', null, 500000, null, 6],
    ['Transfer fee', 'debit', 'fee', 5375, null, 7],
  ];
  const current = seeds.map(([narration, direction, purpose, amountKobo, category, ago], i): DemoRow => ({
    key: 'demo-' + i, date: daysAgo(ago, today), direction, purpose, amountKobo, narration, category,
  }));
  return [...current, ...pastMonths(today)];
}

// Five earlier months so Insights can show trends and comparisons.
function pastMonths(today: string): DemoRow[] {
  const out: DemoRow[] = [];
  const first = startOfMonth(today);
  for (let back = 1; back <= 5; back++) {
    const month = addMonths(first, -back);
    const lift = 1 - back * 0.07; // spending has crept up month by month
    const items: Seed[] = [
      ['Salary', 'credit', 'income', 45000000, null, 25],
      ['Chowdeck order', 'debit', 'expense', Math.round(780000 * lift), 'Food', 3],
      ['Chicken Republic', 'debit', 'expense', Math.round(520000 * lift), 'Food', 9],
      ['Shoprite groceries', 'debit', 'expense', Math.round(2100000 * lift), 'Food', 14],
      ['Suya spot', 'debit', 'expense', Math.round(300000 * lift), 'Food', 20],
      ['Bolt ride', 'debit', 'expense', Math.round(560000 * lift), 'Transport', 6],
      ['Uber trip', 'debit', 'expense', Math.round(740000 * lift), 'Transport', 17],
      ['MTN monthly data', 'debit', 'expense', 1000000, 'Data & airtime', 2],
      ['DSTV subscription', 'debit', 'expense', 1520000, 'Bills', 4],
      ['IKEDC electricity', 'debit', 'expense', 1500000, 'Bills', 11],
      ['Jumia order', 'debit', 'expense', Math.round((back % 2 ? 1250000 : 2600000) * lift), 'Shopping', 22],
      ['PiggyVest savings', 'debit', 'savings', back <= 2 ? 3000000 : 5000000, 'Savings', 26],
      ['Transfer fee', 'debit', 'fee', 5375, 'Bank charges', 12],
    ];
    items.forEach(([narration, direction, purpose, amountKobo, category, dayOfMonth], i) => out.push({
      key: `past-${back}-${i}`, date: `${month.slice(0, 8)}${String(dayOfMonth).padStart(2, '0')}`,
      direction, purpose, amountKobo, narration: narration!, category,
    }));
  }
  return out;
}
