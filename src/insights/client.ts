import { groundReply, groundStory } from './guard';
import { offlineReply, offlineStory } from './narrator';
import type { BriefDigest, ChatRequest, ChatTurn, GistTone, LifestyleFacts, Story, StoryRequest } from './types';

/**
 * Talks to the Spendi Insights server (server/), which holds the OpenAI key.
 * The app never holds a provider key. Only the fact sheet leaves the device:
 * totals, category totals, weekday totals, and brand names from Spendi's fixed
 * keyword list. No narrations, references, account names or numbers, contacts or
 * transaction IDs. Every reply is checked against the facts again here.
 */
export interface AiConfig { endpoint: string | null; appKey: string | null; fetchImpl?: typeof fetch; timeoutMs?: number }

export function defaultConfig(): AiConfig {
  let endpoint: string | null = null;
  let appKey: string | null = null;
  try {
    // Literal access so Expo inlines EXPO_PUBLIC_ values at build time.
    endpoint = process.env.EXPO_PUBLIC_SPENDI_AI_URL ?? null;
    appKey = process.env.EXPO_PUBLIC_SPENDI_APP_KEY ?? null;
  } catch { /* no process.env on this runtime */ }
  return { endpoint, appKey };
}

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+)(:\d+)?(\/|$)/;
/** HTTPS, or plain HTTP to a local development server only. */
export function usableEndpoint(endpoint: string | null | undefined): string | null {
  if (!endpoint) return null;
  const base = endpoint.trim().replace(/\/+$/, '');
  return /^https:\/\//.test(base) || LOCAL.test(base) ? base : null;
}

export type GistSource = { source: 'ai'; model: string } | { source: 'offline'; reason: string };

export async function post<T>(config: AiConfig, path: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; reason: string }> {
  const base = usableEndpoint(config.endpoint);
  if (!base) return { ok: false, reason: 'not_configured' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 45_000);
  try {
    const response = await (config.fetchImpl ?? fetch)(`${base}${path}`, {
      method: 'POST', signal: controller.signal, body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(config.appKey ? { 'x-spendi-app-key': config.appKey } : {}) },
    });
    if (response.status === 429) return { ok: false, reason: 'busy' };
    if (!response.ok) return { ok: false, reason: `http_${response.status}` };
    return { ok: true, data: await response.json() as T };
  } catch (error) {
    return { ok: false, reason: (error as { name?: string })?.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchStory(facts: LifestyleFacts, tone: GistTone, history: BriefDigest[], config: AiConfig, useAi: boolean): Promise<{ story: Story } & GistSource> {
  const offline = (reason: string) => ({ story: offlineStory(facts, tone, history), source: 'offline' as const, reason });
  if (!useAi) return offline('ai_off');
  if (!facts.totals.spent.kobo && !facts.totals.earned.kobo) return offline('no_activity');
  const request: StoryRequest = { version: 1, tone, facts, history };
  const result = await post<{ story?: unknown; model?: unknown }>(config, '/v1/insights/story', request);
  if (!result.ok) return offline(result.reason);
  const grounded = groundStory(result.data.story, facts, history);
  if (!grounded) return offline('ungrounded');
  return { story: grounded.story, source: 'ai', model: typeof result.data.model === 'string' ? result.data.model.slice(0, 80) : 'ai' };
}

export async function fetchReply(input: { facts: LifestyleFacts; story: Story | null; history: BriefDigest[]; turns: ChatTurn[]; tone: GistTone }, config: AiConfig, useAi: boolean): Promise<{ text: string } & GistSource> {
  const question = [...input.turns].reverse().find(turn => turn.role === 'user')?.text ?? '';
  const offline = (reason: string) => ({ text: offlineReply(question, input.facts, input.tone), source: 'offline' as const, reason });
  if (!useAi) return offline('ai_off');
  const request: ChatRequest = { version: 1, tone: input.tone, facts: input.facts, story: input.story, history: input.history,
    turns: input.turns.slice(-12).map(turn => ({ role: turn.role, text: turn.text.slice(0, 800) })) };
  const result = await post<{ text?: unknown; model?: unknown }>(config, '/v1/insights/chat', request);
  if (!result.ok) return offline(result.reason);
  const text = groundReply(result.data.text, input.facts, input.history, request.turns);
  if (!text) return offline('ungrounded');
  return { text, source: 'ai', model: typeof result.data.model === 'string' ? result.data.model.slice(0, 80) : 'ai' };
}

export function offlineReason(reason: string): string {
  switch (reason) {
    case 'ai_off': return 'Offline gist. Turn on AI stories for a fresh take.';
    case 'not_configured': return 'Offline gist. The AI service is not set up in this build.';
    case 'busy': return 'Offline gist. The AI service is busy, try again shortly.';
    case 'timeout': case 'network': return 'Offline gist. Couldn’t reach the AI service.';
    case 'ungrounded': return 'Offline gist. The AI reply quoted figures we couldn’t verify, so it was set aside.';
    case 'no_activity': return 'Nothing recorded for this period yet.';
    default: return 'Offline gist. The AI service had a problem.';
  }
}
