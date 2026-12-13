import type { TransactionRecord } from '../domain/types';
import { addDays, addMonths, daysBetween } from './dates';

/**
 * A5 goal forecasting. Progress counts recorded contributions only: money merely
 * reserved by safe-to-spend never counts as a deposit.
 */
export interface GoalPlan {
  id: string;
  name: string;
  kind: 'custom' | 'rent';
  targetKobo: number;
  currency: string;
  deadline: string;
  /** Contribution dates (YYYY-MM-DD), ascending. */
  schedule: string[];
  recurrence: 'yearly' | null;
  status: 'active' | 'completed' | 'archived';
}

export interface ContributionRow { id: string; goalId: string; amountKobo: number; date: string; transactionId: string | null }

export type GoalStatus = 'complete' | 'on_track' | 'behind' | 'missed_schedule' | 'missed_deadline';
export type GoalRisk = 'none' | 'low' | 'high';

export interface GoalForecast {
  goalId: string;
  name: string;
  currency: string;
  targetKobo: number;
  deadline: string;
  savedKobo: number;
  remainingKobo: number;
  expectedByNowKobo: number;
  /** Amount needed at each remaining scheduled date. */
  nextRequiredKobo: number;
  nextDate: string | null;
  remainingDates: number;
  missedDates: string[];
  status: GoalStatus;
  /** Affordable amount per remaining date (null when income is unknown). */
  affordablePerDateKobo: number | null;
  projectedKobo: number | null;
  shortfallKobo: number;
  risk: GoalRisk;
  contributionIds: string[];
}

/** Monthly dates on `day` (clamped to month end) from the first one after `start` up to `last`. */
export function monthlySchedule(start: string, last: string, day: number): string[] {
  const dates: string[] = [];
  for (let offset = 0; offset < 600; offset++) {
    const date = addMonths(start, offset, day); // always from `start`, so 31st → 28th → 31st without drift
    if (date <= start) continue;
    if (date > last) break;
    dates.push(date);
  }
  return dates;
}

export function validateSchedule(schedule: readonly string[], deadline: string): string[] {
  return [...new Set(schedule)].filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= deadline).sort();
}

export function forecastGoal(goal: GoalPlan, contributions: readonly ContributionRow[], asOf: string, affordableMonthlyKobo: number | null): GoalForecast {
  const own = contributions.filter(item => item.goalId === goal.id && item.date <= asOf).sort((a, b) => a.date.localeCompare(b.date));
  const saved = Math.max(0, own.reduce((sum, item) => sum + item.amountKobo, 0));
  const remaining = Math.max(0, goal.targetKobo - saved);
  const schedule = validateSchedule(goal.schedule, goal.deadline);
  const due = schedule.filter(date => date <= asOf);
  const upcoming = schedule.filter(date => date > asOf);
  const expectedAt = (count: number) => (schedule.length ? Math.round((goal.targetKobo * count) / schedule.length) : 0);
  const expectedByNow = expectedAt(due.length);

  // A scheduled date is missed when savings by that date trail the plan.
  const missedDates = due.filter((date, index) => {
    const savedBy = own.filter(item => item.date <= date).reduce((sum, item) => sum + item.amountKobo, 0);
    return savedBy < expectedAt(index + 1);
  });

  let status: GoalStatus;
  if (saved >= goal.targetKobo) status = 'complete';
  else if (asOf > goal.deadline) status = 'missed_deadline';
  else if (!upcoming.length) status = 'missed_schedule';
  else if (saved < expectedByNow) status = 'behind';
  else status = 'on_track';

  const nextRequired = upcoming.length ? Math.ceil(remaining / upcoming.length) : remaining;
  let affordablePerDate: number | null = null;
  let projected: number | null = null;
  let shortfall = 0;
  if (status !== 'complete' && affordableMonthlyKobo !== null && upcoming.length) {
    // Scale monthly affordability to the schedule's actual spacing.
    const span = Math.max(1, daysBetween(asOf, upcoming[upcoming.length - 1]!));
    const months = span / 30.4;
    affordablePerDate = Math.max(0, Math.floor((affordableMonthlyKobo * Math.max(months, 1)) / upcoming.length));
    projected = saved + affordablePerDate * upcoming.length;
    shortfall = Math.max(0, goal.targetKobo - projected);
  } else if (status === 'missed_deadline' || status === 'missed_schedule') {
    shortfall = remaining;
  }
  const risk: GoalRisk = status === 'complete' ? 'none'
    : status === 'missed_deadline' || status === 'missed_schedule' || shortfall > goal.targetKobo * 0.2 ? 'high'
      : shortfall > 0 || status === 'behind' ? 'low' : 'none';

  return {
    goalId: goal.id, name: goal.name, currency: goal.currency, targetKobo: goal.targetKobo, deadline: goal.deadline,
    savedKobo: saved, remainingKobo: remaining, expectedByNowKobo: expectedByNow, nextRequiredKobo: nextRequired,
    nextDate: upcoming[0] ?? null, remainingDates: upcoming.length, missedDates, status,
    affordablePerDateKobo: affordablePerDate, projectedKobo: projected, shortfallKobo: shortfall, risk,
    contributionIds: own.map(item => item.id),
  };
}

export interface RentGoalOffer {
  transactionId: string;
  name: string;
  targetKobo: number;
  currency: string;
  deadline: string;
  schedule: string[];
  /** True when only the keyword list (not the user) identified the payment as rent. */
  needsConfirmation: boolean;
}

/**
 * After a confirmed rent payment, offer a yearly goal for the next one:
 * same amount, due a year later, contributions on payday (or the rent day).
 */
export function rentGoalOffer(rows: readonly TransactionRecord[], existingGoals: readonly GoalPlan[], dismissed: readonly string[], paydayDay: number | null): RentGoalOffer | null {
  const rent = rows.filter(row => row.status === 'posted' && row.direction === 'debit' && row.category === 'Rent' && row.purpose === 'expense'
    && !dismissed.includes(row.id) && (row.classifiedBy === 'user' || row.classifiedBy === 'user_rule' || row.classifiedBy === 'system_rule' || row.classifiedBy === 'source'))
    .sort((a, b) => b.date.localeCompare(a.date) || b.amountKobo - a.amountKobo)[0];
  if (!rent) return null;
  const deadline = addMonths(rent.date, 12);
  if (existingGoals.some(goal => goal.status !== 'archived' && goal.kind === 'rent' && goal.currency === rent.currency && goal.deadline >= deadline)) return null;
  const day = paydayDay ?? Number(rent.date.slice(8, 10));
  // Last contribution lands before the due date.
  const schedule = monthlySchedule(rent.date, addDays(deadline, -1), day);
  return {
    transactionId: rent.id, name: 'Next rent', targetKobo: rent.amountKobo, currency: rent.currency, deadline, schedule,
    needsConfirmation: rent.classifiedBy !== 'user' && rent.classifiedBy !== 'user_rule',
  };
}
