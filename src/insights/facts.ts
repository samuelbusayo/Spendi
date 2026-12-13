import type { LinkSuggestion, TransactionRecord } from '../domain/types';
import { detectHabits, previousPeriod, summarizePeriod, type PeriodSummary } from '../engine/analytics';
import { period as planPeriod, totals as planTotals, type Budget } from '../engine/budget';
import { normalizeNarration, SYSTEM_RULES } from '../engine/classify';
import { addDays, addMonths, daysBetween, startOfMonth, startOfWeek } from '../engine/dates';
import { formatDate, formatMoney } from '../engine/format';
import type { BeatId, CategoryFact, InsightScope, LifestyleFacts, Money, MonthPoint } from './types';

/**
 * Builds the deterministic fact sheet a gist narrates. Pure: reads ledger rows
 * on the device and never includes narrations, references, account names or
 * transaction IDs. Merchant names come only from Spendi's fixed keyword list.
 */
export const money = (kobo: number): Money => ({ kobo, text: formatMoney(kobo, 'NGN') });
const pct = (part: number, total: number) => (total > 0 ? Math.round((100 * part) / total) : 0);
const change = (now: number, before: number) => (before > 0 ? Math.round((100 * (now - before)) / before) : null);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SAFE_LABEL = /^[\p{L}\p{N} '&-]{1,40}$/u;

export const SCOPES: { id: InsightScope; label: string }[] = [
  { id: 'week', label: 'This week' }, { id: 'month', label: 'This month' }, { id: 'quarter', label: '3 months' }, { id: 'year', label: 'This year' },
];

/** Current window and its comparison window for a scope. */
export function scopeRange(scope: InsightScope, asOf: string) {
  if (scope === 'week') {
    const from = startOfWeek(asOf);
    return { from, to: asOf, prevFrom: addDays(from, -7), prevTo: addDays(asOf, -7), label: 'this week', prevLabel: 'the same days last week' };
  }
  if (scope === 'month') {
    const from = startOfMonth(asOf);
    return { from, to: asOf, prevFrom: addMonths(from, -1), prevTo: addMonths(asOf, -1), label: 'this month', prevLabel: 'the same days last month' };
  }
  if (scope === 'quarter') {
    const from = startOfMonth(addMonths(asOf, -2));
    const prev = previousPeriod(from, asOf);
    return { from, to: asOf, prevFrom: prev.from, prevTo: prev.to, label: 'the last 3 months', prevLabel: 'the 3 months before' };
  }
  const from = `${asOf.slice(0, 4)}-01-01`;
  return { from, to: asOf, prevFrom: addMonths(from, -12), prevTo: addMonths(asOf, -12), label: `${asOf.slice(0, 4)} so far`, prevLabel: 'the same days last year' };
}

function spendingRows(rows: readonly TransactionRecord[], summary: PeriodSummary) {
  const ids = new Set(summary.categories.flatMap(entry => entry.transactionIds));
  return rows.filter(row => ids.has(row.id) && row.direction === 'debit' && (row.purpose === 'expense' || row.purpose === 'fee'));
}

function title(words: string) { return words.replace(/\b\p{L}/gu, letter => letter.toUpperCase()); }

const MERCHANT_RULES = [...SYSTEM_RULES].filter(rule => rule.purpose === 'expense' && rule.category)
  .sort((a, b) => b.pattern.length - a.pattern.length);

/** A brand or keyword from the fixed list, never free text from the narration. */
export function knownMerchant(narration: string | null): { name: string; category: string } | null {
  if (!narration) return null;
  const normalized = ` ${normalizeNarration(narration)} `;
  const rule = MERCHANT_RULES.find(item => normalized.includes(` ${item.pattern} `));
  return rule ? { name: title(rule.pattern), category: rule.category! } : null;
}

export function safeCategory(name: string, index: number): string {
  return SAFE_LABEL.test(name) ? name : `Custom category ${index + 1}`;
}

export interface FactsInput {
  rows: readonly TransactionRecord[];
  links?: readonly LinkSuggestion[];
  scope: InsightScope;
  asOf: string;
  plans?: readonly Budget[];
}

export function buildFacts({ rows, links = [], scope, asOf, plans = [] }: FactsInput): LifestyleFacts {
  const naira = rows.filter(row => row.currency === 'NGN');
  const range = scopeRange(scope, asOf);
  const current = summarizePeriod(naira, links, 'NGN', range.from, range.to);
  const previous = summarizePeriod(naira, links, 'NGN', range.prevFrom, range.prevTo);
  const days = daysBetween(range.from, range.to) + 1;
  const spending = spendingRows(naira, current);

  const before = new Map(previous.categories.map(entry => [entry.category, entry.spentKobo]));
  const categories: CategoryFact[] = current.categories.filter(entry => entry.spentKobo > 0).slice(0, 8).map((entry, index) => {
    const prior = before.get(entry.category) ?? 0;
    return { name: safeCategory(entry.category, index), spent: money(entry.spentKobo), share: pct(entry.spentKobo, current.spentKobo),
      count: entry.count, previous: money(prior), difference: money(Math.abs(entry.spentKobo - prior)), change: change(entry.spentKobo, prior) };
  });

  // Monthly series: up to 12 calendar months, starting no earlier than the first record.
  const first = naira.filter(row => row.status === 'posted' && row.date <= asOf).map(row => row.date).sort()[0] ?? null;
  const months: MonthPoint[] = [];
  for (let offset = 11; offset >= 0; offset--) {
    const start = startOfMonth(addMonths(startOfMonth(asOf), -offset));
    if (!first || start < startOfMonth(first)) continue;
    const end = offset === 0 ? asOf : addDays(addMonths(start, 1), -1);
    const month = summarizePeriod(naira, links, 'NGN', start, end);
    months.push({ month: start.slice(0, 7), label: `${MONTHS[Number(start.slice(5, 7)) - 1]}${offset === 0 ? ' (so far)' : ''}`,
      earned: money(month.earnedKobo), spent: money(month.spentKobo), saved: money(month.savings.outKobo) });
  }

  const byDay = WEEKDAYS.map(day => ({ day, kobo: 0, count: 0 }));
  for (const row of spending) {
    const index = (new Date(`${row.date}T00:00:00Z`).getUTCDay() + 6) % 7;
    byDay[index]!.kobo += row.amountKobo; byDay[index]!.count++;
  }
  const weekdays = byDay.map(entry => ({ day: entry.day, spent: money(entry.kobo), count: entry.count }));
  const busiest = [...byDay].sort((a, b) => b.kobo - a.kobo)[0]!;
  const spentOnDays = byDay.reduce((sum, entry) => sum + entry.kobo, 0);

  const merchantMap = new Map<string, { name: string; category: string; kobo: number; count: number }>();
  for (const row of spending) {
    const merchant = knownMerchant(row.narration);
    if (!merchant) continue;
    const entry = merchantMap.get(merchant.name) ?? { ...merchant, kobo: 0, count: 0 };
    entry.kobo += row.amountKobo; entry.count++;
    merchantMap.set(merchant.name, entry);
  }
  const merchants = [...merchantMap.values()].sort((a, b) => b.kobo - a.kobo || b.count - a.count).slice(0, 5)
    .map(entry => ({ name: entry.name, category: entry.category, spent: money(entry.kobo), count: entry.count }));

  const habits = detectHabits(naira, current, previous).map(habit => ({ kind: habit.kind, category: habit.category, detail: habit.detail }));

  let plan: LifestyleFacts['plan'] = null;
  for (const budget of plans) {
    const dates = planPeriod(budget, asOf);
    if (!dates || dates.from > asOf || dates.to < asOf) continue;
    const limit = planTotals(budget).budget;
    if (limit <= 0) continue;
    const used = summarizePeriod(naira, links, 'NGN', dates.from, asOf).spentKobo;
    const daysLeft = daysBetween(asOf, dates.to) + 1;
    plan = { budget: money(limit), used: money(used), usedShare: pct(used, limit), daysLeft, dailyLeft: money(Math.max(0, Math.floor((limit - used) / daysLeft))) };
    break;
  }

  const saved = current.savings.outKobo;
  const savingsRate = current.earnedKobo > 0 ? pct(saved, current.earnedKobo) : null;
  const biggest = spending.reduce((max, row) => Math.max(max, row.amountKobo), 0);
  const weekendShare = spentOnDays > 0 ? pct(byDay[5]!.kobo + byDay[6]!.kobo, spentOnDays) : null;
  const facts: LifestyleFacts = {
    version: 1, scope, asOf, currency: 'NGN',
    period: { from: range.from, to: range.to, days, label: range.label },
    previousPeriod: { from: range.prevFrom, to: range.prevTo, label: range.prevLabel },
    totals: {
      earned: money(current.earnedKobo), spent: money(current.spentKobo), net: money(current.earnedKobo - current.spentKobo),
      saved: money(saved), fees: money(current.feesKobo),
      previousEarned: money(previous.earnedKobo), previousSpent: money(previous.spentKobo),
      spentDifference: money(Math.abs(current.spentKobo - previous.spentKobo)), earnedDifference: money(Math.abs(current.earnedKobo - previous.earnedKobo)),
      spentChange: change(current.spentKobo, previous.spentKobo), earnedChange: change(current.earnedKobo, previous.earnedKobo),
      savingsRate, dailyAverage: money(Math.round(current.spentKobo / days)), biggestPayment: biggest ? money(biggest) : null,
      transactions: current.transactionIds.length,
    },
    categories, months, weekdays,
    busiestDay: spentOnDays > 0 ? busiest.day : null, weekendShare,
    merchants, habits, plan, personas: [],
    coverage: { historyDays: first ? daysBetween(first, asOf) + 1 : 0, unresolvedCount: current.unresolved.count,
      unresolved: money(current.unresolved.debitKobo), firstRecorded: first },
    beats: [],
  };
  facts.personas = personas(facts);
  facts.beats = beats(facts);
  return facts;
}

const share = (facts: LifestyleFacts, ...names: string[]) => facts.categories.filter(entry => names.includes(entry.name)).reduce((sum, entry) => sum + entry.share, 0);

/** Light-hearted lifestyle labels. Each detail quotes only numbers already in the facts. */
export function personas(facts: LifestyleFacts): LifestyleFacts['personas'] {
  const out: LifestyleFacts['personas'] = [];
  const food = share(facts, 'Food');
  const moving = share(facts, 'Transport', 'Fuel');
  const data = share(facts, 'Data & airtime', 'Data');
  const shopping = share(facts, 'Shopping');
  if (food >= 30) out.push({ id: 'foodie', title: 'Chief Chop-Chop', detail: `Food takes ${food}% of your spending` });
  if (moving >= 20) out.push({ id: 'commuter', title: 'Lagos Road Warrior', detail: `Getting around takes ${moving}% of your spending` });
  if (data >= 10) out.push({ id: 'data', title: 'Data Don', detail: `Data and airtime take ${data}% of your spending` });
  if (shopping >= 25) out.push({ id: 'shopper', title: 'Cart Commander', detail: `Shopping takes ${shopping}% of your spending` });
  if (facts.totals.savingsRate !== null && facts.totals.savingsRate >= 20) out.push({ id: 'saver', title: 'Ajo Champion', detail: `You set aside ${facts.totals.savingsRate}% of what came in` });
  if (facts.weekendShare !== null && facts.weekendShare >= 45 && facts.totals.transactions >= 5) out.push({ id: 'weekend', title: 'Weekend Baller', detail: `${facts.weekendShare}% of spending lands on Saturday and Sunday` });
  if (facts.habits.some(habit => habit.kind === 'payday_splurge')) out.push({ id: 'payday', title: 'Payday Celebrant', detail: 'Much of your spending follows payday' });
  if (facts.categories.some(entry => entry.name === 'Betting')) out.push({ id: 'betting', title: 'Odds Watcher', detail: 'Betting shows up in your spending' });
  if (facts.totals.spentChange !== null && facts.totals.spentChange <= -10) out.push({ id: 'tightener', title: 'Belt Tightener', detail: `Spending is down ${-facts.totals.spentChange}% on ${facts.previousPeriod.label}` });
  if (!out.length && facts.totals.spent.kobo > 0) out.push({ id: 'steady', title: 'Steady Hand', detail: 'No single habit is running away with your money' });
  return out.slice(0, 4);
}

function beats(facts: LifestyleFacts): BeatId[] {
  const out: BeatId[] = [];
  if (facts.totals.earned.kobo > 0 || facts.totals.spent.kobo > 0) out.push('cashflow');
  if (facts.categories.length) out.push('categories');
  if (facts.months.filter(point => point.spent.kobo > 0 || point.earned.kobo > 0).length >= 2) out.push('trend');
  if (facts.weekdays.reduce((sum, entry) => sum + entry.count, 0) >= 5) out.push('rhythm');
  if (facts.merchants.length) out.push('merchants');
  if (facts.plan) out.push('goals');
  return out;
}

export function periodLabel(facts: LifestyleFacts): string {
  return `${formatDate(facts.period.from)} – ${formatDate(facts.period.to)}`;
}
