import type { Habit, PeriodSummary } from './analytics';
import { isDiscretionary } from './analytics';
import type { GoalForecast } from './goals';
import type { IncomeProfile } from './income';
import type { SafeToSpend } from './safeToSpend';
import { formatDate, formatMoney } from './format';

/**
 * C3 deterministic coaching. Every recommendation names a concrete amount and date
 * and links the transactions or goal behind it. Goal progress uses recorded
 * contributions only; money reserved by safe-to-spend is never treated as saved.
 */
export interface Recommendation {
  id: string;
  kind: 'goal_behind' | 'goal_shortfall' | 'goal_missed' | 'missed_contribution' | 'cut_category' | 'overcommitted'
    | 'refresh_balance' | 'review_backlog' | 'link_savings' | 'habit' | 'income_late';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
  goalId?: string;
  transactionIds: string[];
}

export interface RecommendationInput {
  period: PeriodSummary;
  habits: readonly Habit[];
  goals: readonly GoalForecast[];
  income: IncomeProfile;
  safe: SafeToSpend;
  reviewCount: number;
  unlinkedSavings: number;
}

const RANK = { critical: 0, warning: 1, info: 2 } as const;

export function recommend(input: RecommendationInput): Recommendation[] {
  const out: Recommendation[] = [];
  const { period, income, safe } = input;
  const money = (kobo: number, currency = period.currency) => formatMoney(kobo, currency);
  const discretionary = period.categories.filter(entry => isDiscretionary(entry.category) && entry.spentKobo > 0);

  for (const goal of input.goals) {
    if (goal.status === 'complete') continue;
    if (goal.status === 'missed_deadline' || goal.status === 'missed_schedule') {
      out.push({ id: `goal-missed:${goal.goalId}`, kind: 'goal_missed', severity: 'critical', goalId: goal.goalId, transactionIds: [],
        title: `${goal.name}: ${money(goal.remainingKobo, goal.currency)} still needed`,
        body: goal.status === 'missed_deadline'
          ? `The ${formatDate(goal.deadline)} deadline has passed. Set a new deadline or lower the target to keep planning.`
          : `No contribution dates are left before ${formatDate(goal.deadline)}. Add dates or save ${money(goal.remainingKobo, goal.currency)} before the deadline.` });
      continue;
    }
    if (goal.missedDates.length) {
      const last = goal.missedDates[goal.missedDates.length - 1]!;
      out.push({ id: `goal-missed-date:${goal.goalId}:${last}`, kind: 'missed_contribution', severity: 'warning', goalId: goal.goalId, transactionIds: [],
        title: `Missed ${goal.name} contribution`,
        body: `Savings were behind plan on ${formatDate(last)}. You have ${money(goal.savedKobo, goal.currency)} of ${money(goal.expectedByNowKobo, goal.currency)} expected by now.` });
    }
    if (goal.shortfallKobo > 0 && goal.affordablePerDateKobo !== null) {
      const gapPerDate = Math.max(0, goal.nextRequiredKobo - goal.affordablePerDateKobo);
      const cut = discretionary.find(entry => entry.spentKobo >= gapPerDate) ?? discretionary[0];
      const body = cut && gapPerDate > 0 && cut.spentKobo >= gapPerDate
        ? `At your current pace you'll be ${money(goal.shortfallKobo, goal.currency)} short by ${formatDate(goal.deadline)}. Spending ${money(gapPerDate)} less on ${cut.category} each month (now ${money(cut.spentKobo)}) and saving it closes the gap.`
        : `At your current pace you'll be ${money(goal.shortfallKobo, goal.currency)} short by ${formatDate(goal.deadline)}. You need ${money(goal.nextRequiredKobo, goal.currency)} per contribution but about ${money(goal.affordablePerDateKobo, goal.currency)} is affordable. Consider a later deadline or a lower target.`;
      out.push({ id: `goal-shortfall:${goal.goalId}`, kind: 'goal_shortfall', severity: goal.risk === 'high' ? 'critical' : 'warning', goalId: goal.goalId,
        transactionIds: cut?.transactionIds ?? [], title: `${goal.name} is at risk`, body });
    } else if (goal.status === 'behind') {
      out.push({ id: `goal-behind:${goal.goalId}`, kind: 'goal_behind', severity: 'warning', goalId: goal.goalId, transactionIds: [],
        title: `${goal.name} is behind plan`,
        body: `Saved ${money(goal.savedKobo, goal.currency)}; ${money(goal.expectedByNowKobo, goal.currency)} was expected by now. Save ${money(goal.nextRequiredKobo, goal.currency)}${goal.nextDate ? ` by ${formatDate(goal.nextDate)}` : ''} to catch up.` });
    }
  }

  if (safe.status === 'overcommitted') {
    out.push({ id: `overcommitted:${safe.nextPayday}`, kind: 'overcommitted', severity: 'critical', transactionIds: [],
      title: 'Commitments exceed your balance',
      body: `Before ${formatDate(safe.nextPayday)}, upcoming bills, savings and your buffer exceed your balance by ${money(safe.shortfallKobo, safe.currency)}. Pause non-essential spending.` });
  }
  if (safe.staleAccounts.length || safe.missingAccounts.length) {
    const names = [...safe.missingAccounts, ...safe.staleAccounts];
    out.push({ id: `refresh-balance:${names.join(',')}`, kind: 'refresh_balance', severity: 'info', transactionIds: [],
      title: 'Update your balance', body: `${names.join(', ')} ${names.length === 1 ? 'needs' : 'need'} a current balance for an accurate daily amount.` });
  }
  if (income.overdue && income.lastPayday) {
    out.push({ id: `income-late:${income.lastPayday}`, kind: 'income_late', severity: 'warning', transactionIds: income.transactionIds,
      title: 'Income looks late', body: `Your usual ${income.cadence} income hasn't arrived. Plans assume it comes by ${formatDate(income.nextPayday)}.` });
  }
  for (const habit of input.habits) {
    if (habit.kind === 'rising_category' || habit.kind === 'betting' || habit.kind === 'payday_splurge') {
      out.push({ id: `habit:${habit.kind}:${habit.category ?? ''}:${period.from}`, kind: 'habit', severity: habit.kind === 'betting' ? 'warning' : 'info',
        transactionIds: habit.transactionIds,
        title: habit.category ? `${habit.category}: ${money(habit.currentKobo)}` : 'Spending right after payday',
        body: habit.previousKobo ? `${habit.detail} (${money(habit.previousKobo)} before).` : `${habit.detail}.` });
    }
  }
  if (input.reviewCount > 0) {
    out.push({ id: `review-backlog:${input.reviewCount}`, kind: 'review_backlog', severity: 'info', transactionIds: period.unresolved.transactionIds,
      title: `${input.reviewCount} transaction${input.reviewCount === 1 ? '' : 's'} need${input.reviewCount === 1 ? 's' : ''} details`,
      body: period.unresolved.debitKobo + period.unresolved.creditKobo > 0
        ? `${money(period.unresolved.debitKobo)} out and ${money(period.unresolved.creditKobo)} in are left out of your categories until described.`
        : 'Describe them so totals stay accurate.' });
  }
  if (input.unlinkedSavings > 0 && input.goals.length) {
    out.push({ id: `link-savings:${input.unlinkedSavings}`, kind: 'link_savings', severity: 'info', transactionIds: [],
      title: 'Count savings toward a goal', body: `${input.unlinkedSavings} savings transfer${input.unlinkedSavings === 1 ? ' is' : 's are'} not counted toward any goal yet.` });
  }
  return out.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}
