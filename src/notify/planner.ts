import {recentAlert} from '../engine/gmailRanking';
import type { TransactionRecord } from '../domain/types';
import type { SpendiSummary } from '../engine/summary';
import type { GoalRisk } from '../engine/goals';
import { formatDate, formatMoney } from '../engine/format';

/**
 * C5 notification planning (pure). Each notice has a dedupe key so it is sent once.
 * `body` carries amounts for the in-app inbox; `publicBody` never does and is what the
 * lock screen shows while amounts are hidden.
 */
export interface Notice {
  kind: 'missing_narration' | 'missing_narration_batch' | 'goal_progress' | 'goal_risk' | 'overcommitted' | 'bill_due' | 'budget_alert';
  dedupeKey: string;
  title: string;
  body: string;
  publicBody: string;
  transactionId?: string;
  goalId?: string;
}

/** Remembered between runs (preferences) so alerts fire only on material change. */
export interface NotifyState {
  goals: Record<string, { risk: GoalRisk; shortfallKobo: number }>;
  overcommitted: boolean;
}

export const EMPTY_STATE: NotifyState = { goals: {}, overcommitted: false };
/** Above this many new undescribed rows in one sync, send one grouped notice (historical import). */
export const BATCH_LIMIT = 3;
const RISK_ORDER: Record<GoalRisk, number> = { none: 0, low: 1, high: 2 };

export function planNotices(input: {
  summary: SpendiSummary;
  newMissingNarration: readonly TransactionRecord[];
  state: NotifyState;
}): { notices: Notice[]; state: NotifyState } {
  const { summary } = input;
  const notices: Notice[] = [];
  const money = (kobo: number, currency = summary.currency) => formatMoney(kobo, currency);

  // Missing narration: one prompt per new row, or one grouped prompt for a historical batch.
  const missing = input.newMissingNarration.filter(row => !row.narration);
  if (missing.length > BATCH_LIMIT) {
    const ids = missing.map(row => row.id).sort();
    notices.push({ kind: 'missing_narration_batch', dedupeKey: `narration-batch:${ids[0]}:${ids.length}`,
      title: `${missing.length} transactions need descriptions`,
      body: `${missing.length} imported transactions have no description. Add details so they count in your spending.`,
      publicBody: 'Some transactions need descriptions.' });
  } else {
    for (const row of missing) {
      notices.push({ kind: 'missing_narration', dedupeKey: `narration:${row.id}`, transactionId: row.id,
        title: 'What was this for?',
        body: `${money(row.amountKobo, row.currency)} ${row.direction === 'credit' ? 'received' : row.direction === 'debit' ? 'sent' : 'moved'} on ${formatDate(row.date)} has no description.`,
        publicBody: 'A new transaction needs a description.' });
    }
  }

  const goals: NotifyState['goals'] = {};
  const month = summary.asOf.slice(0, 7);
  for (const goal of summary.goals) {
    goals[goal.goalId] = { risk: goal.risk, shortfallKobo: goal.shortfallKobo };
    if (goal.status === 'complete') continue;
    // Monthly progress: saved vs expected and the next required contribution.
    notices.push({ kind: 'goal_progress', dedupeKey: `goal-progress:${goal.goalId}:${month}`, goalId: goal.goalId,
      title: `${goal.name}: monthly check-in`,
      body: `Saved ${money(goal.savedKobo, goal.currency)} of ${money(goal.targetKobo, goal.currency)} (${money(goal.expectedByNowKobo, goal.currency)} expected by now).${goal.nextDate ? ` Next: ${money(goal.nextRequiredKobo, goal.currency)} by ${formatDate(goal.nextDate)}.` : ''}`,
      publicBody: `Your ${goal.name} progress update is ready.` });
    // Risk alerts only when the level rises or the shortfall grows by 10% of the target.
    const before = input.state.goals[goal.goalId];
    const worse = before
      ? RISK_ORDER[goal.risk] > RISK_ORDER[before.risk] || (goal.risk !== 'none' && goal.shortfallKobo - before.shortfallKobo >= goal.targetKobo * 0.1)
      : goal.risk !== 'none';
    if (worse) {
      notices.push({ kind: 'goal_risk', dedupeKey: `goal-risk:${goal.goalId}:${goal.risk}:${summary.asOf}`, goalId: goal.goalId,
        title: `${goal.name} is at risk`,
        body: goal.shortfallKobo > 0
          ? `At this pace you'll be ${money(goal.shortfallKobo, goal.currency)} short by ${formatDate(goal.deadline)}.`
          : `You're behind plan: ${money(goal.savedKobo, goal.currency)} saved, ${money(goal.expectedByNowKobo, goal.currency)} expected.`,
        publicBody: `Your ${goal.name} plan needs attention.` });
    }
  }

  const overcommitted = summary.safeToSpend.status === 'overcommitted';
  if (overcommitted && !input.state.overcommitted) {
    notices.push({ kind: 'overcommitted', dedupeKey: `overcommitted:${summary.safeToSpend.nextPayday}`,
      title: 'Spending pause suggested',
      body: `Bills, savings and your buffer exceed your balance by ${money(summary.safeToSpend.shortfallKobo)} before ${formatDate(summary.safeToSpend.nextPayday)}.`,
      publicBody: 'Your plan before payday needs attention.' });
  }

  for (const bill of summary.safeToSpend.obligations.filter(item => item.kind === 'bill')) {
    const days = Math.round((Date.parse(`${bill.date}T00:00:00Z`) - Date.parse(`${summary.asOf}T00:00:00Z`)) / 86_400_000);
    if (days < 0 || days > 2) continue;
    notices.push({ kind: 'bill_due', dedupeKey: `bill:${bill.id}:${bill.date}`,
      title: `${bill.name} due ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `on ${formatDate(bill.date)}`}`,
      body: `${bill.name}: ${money(bill.amountKobo)} due ${formatDate(bill.date)}.`, publicBody: `${bill.name} is due soon.` });
  }

  return { notices, state: { goals, overcommitted } };
}

export function classificationNotices(rows:readonly TransactionRecord[],day:string,now=Date.now()):Notice[]{
  const result:Notice[]=[];
  let backlog=0;
  for(const row of rows){
    if(!row.gmailAt||Date.parse(row.gmailAt)>now||row.status!=='posted'||!row.direction||
      (row.deferredUntil&&row.deferredUntil>day)||(row.narration&&row.purpose&&!(row.purpose==='expense'&&!row.category)))continue;
    if(!row.narration&&recentAlert(row.gmailAt,now)){
      result.push({kind:'missing_narration',dedupeKey:'narration:'+row.id,transactionId:row.id,
        title:row.direction==='debit'?'What was this payment for?':'What was this money for?',
        body:formatMoney(row.amountKobo,row.currency)+' · Tap to classify this transaction.',
        publicBody:'Tap to classify this transaction in Spendi.'});
    }else backlog++;
  }
  if(backlog)result.push({kind:'missing_narration_batch',dedupeKey:'review-day:'+day,
    title:'A quick spending check-in',body:backlog+' transaction'+(backlog===1?' needs':'s need')+' your attention. Tap to review.',
    publicBody:'Take a moment to classify your transactions.'});
  return result;
}
