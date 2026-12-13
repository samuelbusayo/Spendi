import type { SpendiSummary } from './summary';
import { answer, type ChatAnswer } from './chat';

/**
 * C2 client stub for optional AI explanations. The app never holds a provider key:
 * it calls a Spendi endpoint (EXPO_PUBLIC_SPENDI_AI_URL) with a user token, sending
 * only an aggregated summary the user consented to share. No narrations, references,
 * account names, transaction IDs or raw messages leave the device. Any failure falls
 * back to the offline template answer.
 */
export interface AiPayload {
  version: 1;
  question: string;
  currency: string;
  period: { kind: 'week' | 'month'; days: number };
  totals: { earnedKobo: number; spentKobo: number; unresolvedDebitKobo: number };
  categories: { category: string; spentKobo: number; previousKobo: number }[];
  safeToSpend: { dailyKobo: number; daysLeft: number; status: string };
  goals: { name: string; targetKobo: number; savedKobo: number; status: string; shortfallKobo: number; daysToDeadline: number }[];
  habits: string[];
}

export interface AiOptions {
  endpoint?: string | null;
  consent: boolean;
  getToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface AiAnswer extends ChatAnswer { source: 'ai' | 'offline'; reason?: string }

const GOAL_NAME = /^[\p{L}\p{N} '&-]{1,40}$/u;

export function buildAiPayload(question: string, summary: SpendiSummary): AiPayload {
  const days = (iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${summary.asOf}T00:00:00Z`)) / 86_400_000);
  const previous = new Map(summary.previous.categories.map(entry => [entry.category, entry.spentKobo]));
  return {
    version: 1,
    question: question.slice(0, 500),
    currency: summary.currency,
    period: { kind: summary.period.kind, days: days(summary.period.to) - days(summary.period.from) + 1 },
    totals: { earnedKobo: summary.current.earnedKobo, spentKobo: summary.current.spentKobo, unresolvedDebitKobo: summary.current.unresolved.debitKobo },
    categories: summary.current.categories.slice(0, 8).map(entry => ({ category: entry.category, spentKobo: entry.spentKobo, previousKobo: previous.get(entry.category) ?? 0 })),
    safeToSpend: { dailyKobo: summary.safeToSpend.dailyKobo, daysLeft: summary.safeToSpend.daysLeft, status: summary.safeToSpend.status },
    // User-typed goal names may hold personal text; send a generic label unless plainly safe.
    goals: summary.goals.map((goal, index) => ({ name: GOAL_NAME.test(goal.name) ? goal.name : `Goal ${index + 1}`, targetKobo: goal.targetKobo, savedKobo: goal.savedKobo,
      status: goal.status, shortfallKobo: goal.shortfallKobo, daysToDeadline: days(goal.deadline) })),
    habits: summary.habits.map(habit => `${habit.kind}${habit.category ? `:${habit.category}` : ''}`),
  };
}

export async function explain(question: string, summary: SpendiSummary, options: AiOptions): Promise<AiAnswer> {
  const offline = (reason: string): AiAnswer => ({ ...answer(question, summary), source: 'offline', reason });
  const endpoint = options.endpoint ?? (typeof process !== 'undefined' ? process.env?.EXPO_PUBLIC_SPENDI_AI_URL : undefined);
  if (!options.consent) return offline('no_consent');
  if (!endpoint || !/^https:\/\//.test(endpoint)) return offline('no_endpoint');
  const token = await options.getToken().catch(() => null);
  if (!token) return offline('signed_out');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);
  try {
    const response = await (options.fetchImpl ?? fetch)(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(buildAiPayload(question, summary)),
      signal: controller.signal,
    });
    if (!response.ok) return offline(`http_${response.status}`);
    const body = await response.json() as { text?: unknown };
    if (typeof body.text !== 'string' || !body.text.trim()) return offline('bad_response');
    // The model explains; numbers on screen still come from the deterministic summary.
    return { intent: 'ai', text: body.text.trim().slice(0, 2000), transactionIds: [], source: 'ai' };
  } catch {
    return offline('network');
  } finally {
    clearTimeout(timer);
  }
}
