import type { LinkSuggestion, TransactionRecord } from '../domain/types';
import { parseNaira } from '../domain/validation';
import { summarizePeriod } from '../engine/analytics';
import { period, type Budget } from '../engine/budget';
import { addDays, daysBetween } from '../engine/dates';
import { formatDate, formatMoney } from '../engine/format';
import type { Notice } from './planner';

/**
 * On-screen nudges (pure, rule based, no network or model).
 *
 * Rules, highest priority first:
 * - budget_over: a category in the active plan has passed its limit.
 * - budget_near: 80% or more of a category limit is used.
 * - budget_pace: still under 80%, but the daily pace projects at least 10% over the limit.
 * - review: posted transactions that still need a description, purpose or category.
 *
 * Each nudge carries a stable key. Budget keys include the plan period and threshold, so a
 * dismissed warning stays quiet for that period but a worse threshold shows again. Review keys
 * include the day and a backlog size band, so a growing backlog asks again the same day.
 */
export type NudgeKind = 'budget_over' | 'budget_near' | 'budget_pace' | 'review';
export type NudgeTone = 'alert' | 'warning' | 'info';
export interface Nudge {
  key: string;
  kind: NudgeKind;
  tone: NudgeTone;
  priority: number;
  title: string;
  body: string;
  /** Lock-screen text that never carries amounts. */
  publicBody: string;
  budget?: { name: string; spent: number; limit: number; ids: string[] };
  action: { label: string; target: 'review' | 'plan'; transactionId?: string };
  /** Last day (YYYY-MM-DD, Lagos) this nudge is relevant. Dismissals expire after it. */
  until: string;
}

/** Matches the review card: posted, direction known, and missing a description, purpose or expense category. */
export const needsLabel = (row: TransactionRecord) =>
  row.status === 'posted' && !!row.direction && (!row.narration || !row.purpose || (row.purpose === 'expense' && !row.category));

export const NEAR_RATIO = 0.8;
export const PACE_RATIO = 1.1;
/** Pace projections need at least this share of the period to have passed. */
export const PACE_MIN_ELAPSED = 0.25;
const REVIEW_BANDS = [1, 3, 5, 10, 20, 50];

/** The plan in effect today, as the Plan screen shows it. */
export function activePlan(plans: readonly Budget[], today: string) {
  for (const plan of plans) {
    const dates = period(plan, today);
    if (dates && dates.from <= today && dates.to >= today) return { plan, ...dates };
  }
  return null;
}

export function planNudges(input: {
  rows: readonly TransactionRecord[];
  links?: readonly LinkSuggestion[];
  plans: readonly Budget[];
  today: string;
}): Nudge[] {
  const { rows, today } = input;
  const nudges: Nudge[] = [];
  const money = (kobo: number) => formatMoney(kobo, 'NGN');
  // Estimates read better in whole naira.
  const naira = (kobo: number, round: (x: number) => number = Math.floor) => round(kobo / 100) * 100;

  // Same queue the review card opens; the spending figure is naira only (currencies stay separate).
  const pending = rows.filter(row => needsLabel(row) && (!row.deferredUntil || row.deferredUntil <= today));
  const unlabelledSpend = pending.filter(row => row.currency === 'NGN' && row.direction === 'debit').reduce((sum, row) => sum + row.amountKobo, 0);

  const current = activePlan(input.plans, today);
  if (current) {
    const { plan, from, to } = current;
    const summary = summarizePeriod(rows, input.links ?? [], 'NGN', from, to < today ? to : today);
    const totalDays = daysBetween(from, to) + 1;
    const elapsedDays = daysBetween(from, today) + 1;
    const daysLeft = Math.max(0, daysBetween(today, to));
    const elapsed = Math.min(1, elapsedDays / totalDays);
    const until = to;
    const left = daysLeft === 0 ? 'today is the last day of this plan' : daysLeft === 1 ? '1 day left in this plan' : `${daysLeft} days left in this plan`;
    // Unlabelled spending may belong to this category; say so rather than guess.
    const caveat = unlabelledSpend > 0 ? ` ${money(unlabelledSpend)} of spending is still unlabelled.` : '';
    for (const line of plan.lines) {
      if (line.target) continue;
      const name = line.name.trim();
      const limit = parseNaira(line.value);
      if (!name || !limit) continue;
      // Labels typed by hand can differ in case or spacing; count them together.
      const matching = summary.categories.filter(item => item.category.trim().toLowerCase() === name.toLowerCase());
      const spent = matching.reduce((sum, item) => sum + item.spentKobo, 0);
      const ratio = spent / limit;
      const budget = { name, spent, limit, ids: matching.flatMap(item => item.transactionIds) };
      const id = `${plan.start}:${from}:${name.toLowerCase()}`;
      if (ratio >= 1) {
        nudges.push({ budget, key: `budget-over:${id}`, kind: 'budget_over', tone: 'alert', priority: 90 + Math.min(9, Math.floor((ratio - 1) * 10)),
          title: spent === limit ? `${name} limit reached` : `${name} budget exceeded`,
          body: spent === limit ? `You've used all ${money(limit)} of your budget. Your plan ends ${formatDate(to)}.` : `You've spent ${money(spent)} of your ${money(limit)} limit, ${money(spent - limit)} over${daysLeft ? ' with ' + left : ' on the last day of this plan'}.`,
          publicBody: spent === limit ? `Your ${name} budget has reached its limit.` : `Your ${name} budget is over its limit.`,
          action: { label: 'View plan', target: 'plan' }, until });
      } else if (ratio >= NEAR_RATIO) {
        const remaining = limit - spent;
        const perDay = daysLeft > 0 ? ` About ${money(naira(remaining / (daysLeft + 1)))} a day keeps you on track.` : '';
        nudges.push({ budget, key: `budget-near:${id}`, kind: 'budget_near', tone: 'warning', priority: 70 + Math.round(ratio * 10),
          title: `${Math.floor(ratio * 100)}% of ${name} used`,
          body: `${money(remaining)} left of ${money(limit)}, ${left}.${perDay}${caveat}`,
          publicBody: `Your ${name} budget is nearly used.`,
          action: { label: 'View plan', target: 'plan' }, until });
      } else if (elapsed >= PACE_MIN_ELAPSED && elapsed < 1 && spent > 0) {
        const projected = naira(spent / elapsed, Math.round);
        if (projected >= limit * PACE_RATIO) {
          const perDay = naira((limit - spent) / (daysLeft + 1));
          nudges.push({ budget, key: `budget-pace:${id}`, kind: 'budget_pace', tone: 'info', priority: 55,
            title: `${name} is running ahead of plan`,
            body: `At this pace you'll spend about ${money(projected)} by ${formatDate(to)}, ${money(projected - limit)} over your ${money(limit)} limit. Try to keep to ${money(perDay)} a day.`,
            publicBody: `Your ${name} spending is ahead of plan.`,
            action: { label: 'View plan', target: 'plan' }, until });
        }
      }
    }
  }

  if (pending.length) {
    const band = [...REVIEW_BANDS].reverse().find(size => pending.length >= size) ?? 1;
    const oldest = pending.reduce((min, row) => row.date < min ? row.date : min, today);
    const stale = daysBetween(oldest, today) >= 7;
    const allNaira = pending.every(row => row.currency === 'NGN');
    const outgoingOnly = allNaira && pending.every(row => row.direction === 'debit');
    const incoming = pending.reduce((sum,row)=>sum+(row.direction==='credit' && row.currency==='NGN'?row.amountKobo:0),0);
    const detail = outgoingOnly ? `${pending.length} payments still need labels.`
      : allNaira && incoming && unlabelledSpend ? `${money(unlabelledSpend)} out and ${money(incoming)} in. Add a label to each.`
      : 'Start with one and pick the label that fits.';
    const single = pending.length === 1 ? pending[0]! : null;
    nudges.push({
      key: `review:${today}:${band}`, kind: 'review', tone: stale || pending.length >= 10 ? 'warning' : 'info',
      priority: 40 + Math.min(20, pending.length) + (stale ? 15 : 0),
      title: single
        ? single.direction === 'debit' ? 'What was this payment for?' : 'What was this money for?'
        : outgoingOnly ? `Where did ${money(unlabelledSpend)} go?` : `Recognise these ${pending.length} transactions?`,
      body: single
        ? `${formatMoney(single.amountKobo, single.currency)} ${single.direction === 'debit' ? 'out' : 'in'} on ${formatDate(single.date)}. Add a label to see where it fits.`
        : `${detail}${stale ? ` The oldest is from ${formatDate(oldest)}.` : ''}`,
      publicBody: single ? 'A transaction needs a label in Spendi.' : 'Some transactions need labels in Spendi.',
      action: { label: single ? 'Add a label' : 'Show me the first', target: 'review', ...(single ? { transactionId: single.id } : {}) },
      until: today,
    });
  }

  return nudges.sort((a, b) => b.priority - a.priority || a.key.localeCompare(b.key));
}

/** Dismissed and snoozed nudges: key → hidden until this epoch-ms. */
export type NudgeMemory = Record<string, number>;
export const NUDGE_MEMORY_KEY = 'nudges.hidden';
export const SNOOZE_MS = 3 * 60 * 60 * 1000;

/** End of the Lagos day `date` (UTC+1, no daylight saving). */
export function endOfLagosDay(date: string): number {
  return Date.parse(`${addDays(date, 1)}T00:00:00+01:00`);
}

export function visibleNudges(nudges: readonly Nudge[], memory: NudgeMemory, now = Date.now()): Nudge[] {
  return nudges.filter(nudge => !(memory[nudge.key]! > now));
}

/** Dismiss hides a nudge for as long as it is relevant; snooze hides it for a few hours. */
export function hideNudge(memory: NudgeMemory, nudge: Pick<Nudge, 'key' | 'until'>, how: 'dismiss' | 'snooze', now = Date.now()): NudgeMemory {
  const end = endOfLagosDay(nudge.until);
  const next: NudgeMemory = {};
  for (const [key, until] of Object.entries(memory)) if (until > now) next[key] = until;
  next[nudge.key] = how === 'dismiss' ? end : Math.min(end, now + SNOOZE_MS);
  return next;
}

/** Budget nudges as inbox notices, so they reach the Notifications list and Android alerts. */
export function budgetNotices(nudges: readonly Nudge[]): Notice[] {
  return nudges.filter(nudge => nudge.kind !== 'review' && nudge.kind !== 'budget_pace').map(nudge => ({
    kind: 'budget_alert', dedupeKey: nudge.key, title: nudge.title, body: nudge.body, publicBody: nudge.publicBody,
  }));
}

/** Lagos quiet hours (21:00–07:00): background budget alerts wait until morning. */
export function quietHours(now = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', hourCycle: 'h23' }).format(now));
  return hour >= 21 || hour < 7;
}
