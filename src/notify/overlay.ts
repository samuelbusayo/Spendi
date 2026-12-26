import type { LinkSuggestion, TransactionRecord } from '../domain/types';
import { summarizePeriod } from '../engine/analytics';
import { addDays } from '../engine/dates';
import { formatDate, formatMoney } from '../engine/format';
import type { InboxItem } from './inbox';
import { endOfLagosDay, hideNudge, quietHours, visibleNudges, type Nudge, type NudgeMemory } from './nudges';

/**
 * Home Screen cards (Android overlay). Pure rules: what to show, when, and with which words.
 * Drawing lives in SpendiOverlayModule.kt; wiring lives in overlayRunner.ts.
 */
export const OVERLAY_SETTINGS_KEY = 'overlay.settings';
export const OVERLAY_STATE_KEY = 'overlay.state';

export interface OverlaySettings {
  on: boolean;
  review: boolean;
  budget: boolean;
  daily: boolean;
  plans: boolean;
  /** Anyone looking at the phone can read the card, so amounts are opt-in. */
  amounts: boolean;
}
export const OVERLAY_DEFAULTS: OverlaySettings = { on: false, review: true, budget: true, daily: true, plans: true, amounts: false };

export type OverlayTarget = 'review' | 'plan' | 'activity' | 'notifications' | 'none';
export type OverlayTone = 'alert' | 'warning' | 'info';
export interface OverlayCard {
  key: string;
  icon: 'review' | 'budget' | 'daily' | 'plan';
  tone: OverlayTone;
  label: string;
  title: string;
  body: string;
  action: string;
  /** 0–100, budget cards only. */
  progress?: number;
  target: OverlayTarget;
  transactionId?: string;
  /** Last Lagos day this card is relevant. */
  until: string;
}

/** Recorded by the native card, possibly while the app is not running. */
export interface OverlayEvent {
  type: 'shown' | 'open' | 'later' | 'dismiss';
  key: string;
  until: string;
  profileId: string;
  target: OverlayTarget;
  transactionId?: string;
  at: number;
}

/** When each card was last shown. Entries older than a day are dropped. */
export type OverlayState = Record<string, number>;

export const MAX_PER_DAY = 3;
export const MIN_GAP_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A card waiting for the phone to be unlocked is dropped after this long. */
const WAIT_MS = 2 * 60 * 60 * 1000;
const DAILY_FROM_HOUR = 18;
const QUIET_FROM_HOUR = 21;

const lagosHour = (now: number) => new Date(now + 60 * 60 * 1000).getUTCHours();
const money = (kobo: number) => formatMoney(kobo, 'NGN');

function fromNudge(nudge: Nudge, amounts: boolean): OverlayCard {
  const budget = nudge.budget;
  const base = {
    key: nudge.key, tone: nudge.tone, until: nudge.until, target: nudge.action.target,
    ...(nudge.action.transactionId ? { transactionId: nudge.action.transactionId } : {}),
  };
  if (!budget) {
    return { ...base, icon: 'review', label: 'Quick review', action: nudge.action.label,
      title: amounts || !nudge.title.includes('₦') ? nudge.title : 'Recognise your latest payments?',
      body: amounts ? nudge.body : 'Open Spendi to see the details and add a label.' };
  }
  const { name, spent, limit } = budget;
  const label = nudge.kind === 'budget_over' ? 'Budget alert' : nudge.kind === 'budget_near' ? 'Budget warning' : 'Spending pace';
  const words = !amounts ? { title: nudge.title, body: nudge.publicBody }
    : spent > limit ? { title: `${money(spent - limit)} over on ${name}`, body: `${money(spent)} spent of ${money(limit)}. Plan ends ${formatDate(nudge.until)}.` }
    : nudge.kind === 'budget_near' ? { title: nudge.title, body: `${money(limit - spent)} left until ${formatDate(nudge.until)}.` }
    : { title: nudge.title, body: nudge.kind === 'budget_over' ? nudge.body : `${money(spent)} spent of ${money(limit)}. Plan ends ${formatDate(nudge.until)}.` };
  return { ...base, ...words, icon: 'budget', label, action: 'See my plan', progress: Math.min(100, Math.round(100 * spent / limit)) };
}

/** Evening round-up of today's recorded naira spending. Silent when nothing is recorded: that is not proof of no spending. */
export function dailyCard(rows: readonly TransactionRecord[], links: readonly LinkSuggestion[], today: string, amounts: boolean): OverlayCard | null {
  const day = summarizePeriod(rows, links, 'NGN', today, today);
  if (!day.spentKobo) return null;
  const top = [...day.categories].sort((a, b) => b.spentKobo - a.spentKobo)[0];
  const unresolved = day.unresolved.count;
  const extra = unresolved ? ` ${unresolved} more still ${unresolved === 1 ? 'needs' : 'need'} a label.` : '';
  return {
    key: `day:${today}`, icon: 'daily', tone: 'info', label: 'Today so far', until: today, target: 'activity', action: 'See today',
    title: amounts ? `${money(day.spentKobo)} spent today` : 'Your day in spending is ready',
    body: (top && top.spentKobo > 0 ? `Mostly ${top.category}.` : 'Based on what Spendi has recorded.') + extra,
  };
}

const PLAN_KINDS: readonly InboxItem['kind'][] = ['bill_due', 'overcommitted', 'goal_risk'];

function fromInbox(item: InboxItem, today: string, amounts: boolean): OverlayCard {
  return {
    key: item.dedupeKey, icon: 'plan', tone: item.kind === 'bill_due' ? 'info' : 'warning', until: today, target: 'notifications',
    label: item.kind === 'bill_due' ? 'Bill coming up' : item.kind === 'goal_risk' ? 'Goal check' : 'Before payday',
    title: item.title, body: amounts ? item.body : item.publicBody, action: 'See details',
  };
}

export interface OverlayInput {
  settings: OverlaySettings;
  state: OverlayState;
  memory: NudgeMemory;
  nudges: readonly Nudge[];
  inbox: readonly InboxItem[];
  rows: readonly TransactionRecord[];
  links: readonly LinkSuggestion[];
  today: string;
  now: number;
}

/**
 * The one card worth interrupting for, or null. At most three a day, two hours apart, never in quiet hours,
 * and the same card at most once in 24 hours. Order: budget, bills and goals, the evening round-up, review.
 */
export function chooseCard(input: OverlayInput): OverlayCard | null {
  const { settings, state, memory, today, now } = input;
  if (!settings.on || quietHours(new Date(now))) return null;
  const recent = Object.values(state).filter(at => now - at < DAY_MS);
  if (recent.length >= MAX_PER_DAY || recent.some(at => now - at < MIN_GAP_MS)) return null;

  const cards: OverlayCard[] = [];
  const nudges = visibleNudges(input.nudges, memory, now);
  if (settings.budget) cards.push(...nudges.filter(n => n.kind !== 'review').map(n => fromNudge(n, settings.amounts)));
  if (settings.plans) {
    cards.push(...input.inbox.filter(item => PLAN_KINDS.includes(item.kind) && !item.readAt && now - Date.parse(item.createdAt) < DAY_MS)
      .map(item => fromInbox(item, today, settings.amounts)));
  }
  if (settings.daily && lagosHour(now) >= DAILY_FROM_HOUR) {
    const card = dailyCard(input.rows, input.links, today, settings.amounts);
    if (card) cards.push(card);
  }
  if (settings.review) cards.push(...nudges.filter(n => n.kind === 'review').map(n => fromNudge(n, settings.amounts)));
  // Budget alerts lead; pace is only a hint, so it waits behind everything else.
  const rank = (card: OverlayCard) => card.tone === 'alert' ? 0 : card.label === 'Spending pace' ? 2 : 1;
  cards.sort((a, b) => rank(a) - rank(b));
  return cards.find(card => !(memory[card.key]! > now) && !(now - (state[card.key] ?? 0) < DAY_MS)) ?? null;
}

/** Latest moment a queued card may appear: two hours on, or when quiet hours start. */
export function showBefore(now: number, today: string): number {
  const quiet = Date.parse(`${today}T${QUIET_FROM_HOUR}:00:00+01:00`);
  return Math.min(now + WAIT_MS, quiet);
}

/** Folds what happened on the Home Screen into the stored state, shared with the in-app card. */
export function applyEvents(events: readonly OverlayEvent[], memory: NudgeMemory, state: OverlayState, now: number) {
  let nextMemory = memory;
  const nextState: OverlayState = {};
  for (const [key, at] of Object.entries(state)) if (now - at < DAY_MS) nextState[key] = at;
  for (const event of events) {
    if (event.type === 'shown') nextState[event.key] = event.at;
    else nextMemory = hideNudge(nextMemory, event, event.type === 'later' ? 'snooze' : 'dismiss', event.at);
  }
  return { memory: nextMemory, state: nextState };
}

/** The latest tap that should still move the app somewhere. Old taps are ignored. */
export function pendingOpen(events: readonly OverlayEvent[], profileId: string, now: number): OverlayEvent | null {
  return [...events].reverse().find(e => e.type === 'open' && e.profileId === profileId && e.target !== 'none' && now - e.at < 10 * 60 * 1000) ?? null;
}

/** Clearly labelled sample for the settings screen. */
export function exampleCard(today: string): OverlayCard {
  return { key: 'example', icon: 'review', tone: 'info', label: 'Example card', title: 'What was this payment for?',
    body: 'Real cards point to your own records.', action: 'Back to Spendi', target: 'none', until: addDays(today, -1) };
}
