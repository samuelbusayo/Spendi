/**
 * Shared shapes for the story-led Insights feature. Pure types: imported by the
 * app, the offline narrator, the brief store and the AI server.
 *
 * Numbers always come from `LifestyleFacts`, built on the device from the ledger.
 * A story (AI or offline) only narrates them; `guard.ts` drops any sentence that
 * quotes an amount or percentage the facts do not contain.
 */
export type InsightScope = 'week' | 'month' | 'quarter' | 'year';
export type GistTone = 'pidgin' | 'english';
export type Mood = 'celebrate' | 'steady' | 'warning' | 'alarm';
export type BeatId = 'cashflow' | 'categories' | 'trend' | 'rhythm' | 'merchants' | 'goals';

/** A money value with its display string, so models and templates quote it verbatim. */
export interface Money { kobo: number; text: string }

export interface CategoryFact {
  name: string;
  spent: Money;
  share: number; // whole percent of period spending
  count: number;
  previous: Money; // same-length period before
  difference: Money; // absolute gap to previous
  change: number | null; // whole percent vs previous; null when previous is zero
}

export interface MonthPoint { month: string; label: string; earned: Money; spent: Money; saved: Money }

export interface LifestyleFacts {
  version: 1;
  scope: InsightScope;
  asOf: string;
  period: { from: string; to: string; days: number; label: string };
  previousPeriod: { from: string; to: string; label: string };
  currency: 'NGN';
  totals: {
    earned: Money; spent: Money; net: Money; saved: Money; fees: Money;
    previousEarned: Money; previousSpent: Money; spentDifference: Money; earnedDifference: Money;
    spentChange: number | null; earnedChange: number | null;
    savingsRate: number | null; // whole percent of earned set aside
    dailyAverage: Money;
    biggestPayment: Money | null;
    transactions: number;
  };
  categories: CategoryFact[];
  /** Up to 12 calendar months ending with the period, oldest first. */
  months: MonthPoint[];
  /** Spending by weekday, Monday first. */
  weekdays: { day: string; spent: Money; count: number }[];
  busiestDay: string | null;
  weekendShare: number | null;
  /** Well-known brands matched by Spendi's own keyword list. Never personal names. */
  merchants: { name: string; category: string; spent: Money; count: number }[];
  habits: { kind: string; category: string | null; detail: string }[];
  plan: { budget: Money; used: Money; usedShare: number; daysLeft: number; dailyLeft: Money } | null;
  personas: { id: string; title: string; detail: string }[];
  coverage: { historyDays: number; unresolvedCount: number; unresolved: Money; firstRecorded: string | null };
  /** Beats with enough data to chart. */
  beats: BeatId[];
}

export interface StoryBeat { id: BeatId; title: string; caption: string }
export interface StoryTip { title: string; body: string }

export interface Story {
  headline: string;
  mood: Mood;
  paragraphs: string[];
  beats: StoryBeat[];
  tips: StoryTip[];
}

/** Compact metrics kept with every brief so later gists can compare. */
export interface BriefMetrics {
  earnedKobo: number;
  spentKobo: number;
  savedKobo: number;
  savingsRate: number | null;
  topCategories: { name: string; kobo: number }[];
  personas: string[];
}

export interface InsightBrief {
  id: string;
  createdAt: string;
  scope: InsightScope;
  from: string;
  to: string;
  tone: GistTone;
  source: 'ai' | 'offline';
  model: string | null;
  story: Story;
  metrics: BriefMetrics;
}

/** What a previous brief contributes to a new one: metrics plus its headline. */
export interface BriefDigest {
  createdAt: string;
  scope: InsightScope;
  from: string;
  to: string;
  headline: string;
  earned: string;
  spent: string;
  saved: string;
  savingsRate: number | null;
  topCategories: { name: string; spent: string }[];
  /** Gap between that brief's spending and the current period's, quoted verbatim. */
  spentDifference: string;
  spentDirection: 'up' | 'down' | 'same';
}

export interface ChatTurn { role: 'user' | 'assistant'; text: string }

export interface StoryRequest { version: 1; tone: GistTone; facts: LifestyleFacts; history: BriefDigest[] }
export interface ChatRequest { version: 1; tone: GistTone; facts: LifestyleFacts; story: Story | null; history: BriefDigest[]; turns: ChatTurn[] }
export interface StoryResponse { story: Story; model: string }
export interface ChatResponse { text: string; model: string }
