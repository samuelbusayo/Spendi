import type { SpendiSummary } from './summary';
import { formatDate, formatMoney } from './format';

/**
 * C4 offline assistant. Keyword intents answered from the shared summary with
 * fixed templates: no model call, no invented numbers.
 */
export interface ChatAnswer { intent: string; text: string; transactionIds: string[]; goalId?: string }

const has = (text: string, pattern: RegExp) => pattern.test(text);

/** "₦5,000", "5000", "5k", "N5,000.50" → kobo. */
export function amountInQuestion(question: string): number | null {
  const match = /(?:₦|ngn|n)?\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s?(k|m)?\b/i.exec(question);
  if (!match) return null;
  const whole = Number(match[1]!.replace(/,/g, ''));
  const kobo = Number((match[2] ?? '').padEnd(2, '0'));
  const scale = match[3]?.toLowerCase() === 'k' ? 1_000 : match[3]?.toLowerCase() === 'm' ? 1_000_000 : 1;
  const value = (whole * scale) * 100 + (scale === 1 ? kobo : 0);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function answer(question: string, summary: SpendiSummary): ChatAnswer {
  const q = question.toLowerCase().trim();
  const money = (kobo: number) => formatMoney(kobo, summary.currency);
  const { current, safeToSpend: safe, income } = summary;
  const periodLabel = summary.period.kind === 'week' ? 'this week' : 'this month';

  if (has(q, /\bafford\b|\bcan i (buy|spend|pay)\b/)) {
    const amount = amountInQuestion(q);
    if (safe.status === 'needs_balance' && safe.liquidKobo === null) return { intent: 'afford', transactionIds: [], text: 'Add a current balance first, then I can check that.' };
    if (!amount) return { intent: 'afford', transactionIds: [], text: `You can spend about ${money(safe.dailyKobo)} a day until ${formatDate(safe.nextPayday)}. Ask with an amount, e.g. "Can I afford ₦15,000?"` };
    const room = Math.max(0, safe.availableKobo);
    if (amount <= safe.remainingTodayKobo) return { intent: 'afford', transactionIds: [], text: `Yes. ${money(amount)} fits today's safe amount of ${money(safe.remainingTodayKobo)}.` };
    if (amount <= room) {
      const after = Math.floor((room - amount) / Math.max(1, safe.daysLeft));
      return { intent: 'afford', transactionIds: [], text: `Possible, but it lowers your daily amount from ${money(safe.dailyKobo)} to about ${money(after)} until ${formatDate(safe.nextPayday)}.` };
    }
    return { intent: 'afford', transactionIds: [], text: `Not safely. ${money(amount)} is more than the ${money(room)} left after bills, savings and your buffer before ${formatDate(safe.nextPayday)}.` };
  }

  if (has(q, /safe to spend|how much can i spend|daily (limit|allowance|budget)|left to spend/)) {
    if (safe.liquidKobo === null) return { intent: 'safe_to_spend', transactionIds: [], text: safe.explanation };
    return { intent: 'safe_to_spend', transactionIds: [], text: safe.status === 'overcommitted'
      ? `Nothing is safe to spend right now: commitments exceed your balance by ${money(safe.shortfallKobo)} before ${formatDate(safe.nextPayday)}.`
      : `${money(safe.remainingTodayKobo)} left today (${money(safe.dailyKobo)} a day until ${formatDate(safe.nextPayday)}). ${safe.explanation}` };
  }

  if (has(q, /\b(rent|goal|sav(e|ing|ings)|target)\b/)) {
    const goal = summary.goals.find(item => q.includes(item.name.toLowerCase())) ?? summary.goals.find(item => has(q, /rent/) && item.name.toLowerCase().includes('rent')) ?? summary.goals[0];
    if (!goal) {
      return { intent: 'goal', transactionIds: summary.rentGoalOffer ? [summary.rentGoalOffer.transactionId] : [], text: summary.rentGoalOffer
        ? `You have no goal yet. I can set up "${summary.rentGoalOffer.name}" for ${money(summary.rentGoalOffer.targetKobo)} by ${formatDate(summary.rentGoalOffer.deadline)}.`
        : 'You have no savings goal yet. Create one in Plan.' };
    }
    const next = goal.nextDate ? ` Next: ${money(goal.nextRequiredKobo)} by ${formatDate(goal.nextDate)}.` : '';
    const risk = goal.shortfallKobo > 0 ? ` At this pace you'd be ${money(goal.shortfallKobo)} short.` : '';
    return { intent: 'goal', goalId: goal.goalId, transactionIds: [], text: `${goal.name}: ${money(goal.savedKobo)} of ${money(goal.targetKobo)} saved (${money(goal.expectedByNowKobo)} expected by now).${next}${risk}` };
  }

  if (has(q, /\b(earn|earned|income|salary|paid me|payday)\b/)) {
    const pay = income.cadence ? ` Next ${income.cadence} pay expected ${formatDate(income.nextPayday)}${income.expectedAmountKobo ? ` (about ${money(income.expectedAmountKobo)})` : ''}.` : '';
    return { intent: 'income', transactionIds: income.transactionIds, text: `You earned ${money(current.earnedKobo)} ${periodLabel}.${pay}` };
  }

  const category = current.categories.find(entry => q.includes(entry.category.toLowerCase()));
  if (category) {
    const before = summary.previous.categories.find(entry => entry.category === category.category)?.spentKobo ?? 0;
    return { intent: 'category', transactionIds: category.transactionIds, text: `${category.category}: ${money(category.spentKobo)} ${periodLabel} over ${category.count} payment${category.count === 1 ? '' : 's'} (${money(before)} in the same days last ${summary.period.kind}).` };
  }

  if (has(q, /\b(top|most|where).*(spend|money|go)|habit|breakdown|categor/)) {
    const top = current.categories.slice(0, 3);
    if (!top.length) return { intent: 'top', transactionIds: [], text: `No categorised spending ${periodLabel} yet.` };
    const habits = summary.habits.slice(0, 2).map(habit => ` ${habit.category ?? 'Spending'}: ${habit.detail}.`).join('');
    return { intent: 'top', transactionIds: top.flatMap(entry => entry.transactionIds), text: `Top spending ${periodLabel}: ${top.map(entry => `${entry.category} ${money(entry.spentKobo)}`).join(', ')}.${habits}` };
  }

  if (has(q, /\b(spend|spent|spending|expense)/)) {
    return { intent: 'spent', transactionIds: current.transactionIds, text: `You spent ${money(current.spentKobo)} ${periodLabel}${current.unresolved.count ? `, plus ${money(current.unresolved.debitKobo)} not yet described` : ''}.` };
  }

  if (has(q, /\b(bill|bills|due|upcoming)\b/)) {
    const bills = safe.obligations.filter(item => item.kind === 'bill');
    return { intent: 'bills', transactionIds: [], text: bills.length
      ? `Before ${formatDate(safe.nextPayday)}: ${bills.map(bill => `${bill.name} ${money(bill.amountKobo)} on ${formatDate(bill.date)}`).join('; ')}.`
      : `No bills due before ${formatDate(safe.nextPayday)}.` };
  }

  if (has(q, /\b(review|unresolved|description|narration|missing)\b/)) {
    return { intent: 'reviews', transactionIds: current.unresolved.transactionIds, text: summary.reviews.open
      ? `${summary.reviews.open} transaction${summary.reviews.open === 1 ? '' : 's'} need${summary.reviews.open === 1 ? 's' : ''} details.`
      : 'Nothing needs review.' };
  }

  if (has(q, /\b(advice|should i|what do i do|tips?|help me|improve)\b/)) {
    const top = summary.recommendations.slice(0, 2);
    return { intent: 'advice', transactionIds: top.flatMap(item => item.transactionIds), text: top.length ? top.map(item => `${item.title}. ${item.body}`).join('\n') : 'You are on track. Keep recording transactions.' };
  }

  return { intent: 'help', transactionIds: [], text: 'Ask me: "How much can I spend today?", "Can I afford ₦10,000?", "How is my rent goal?", "Where is my money going?" or "How much did I spend on food?"' };
}
