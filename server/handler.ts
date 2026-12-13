import { groundReply, groundStory } from '../src/insights/guard';
import type { ChatRequest, ChatTurn, LifestyleFacts, StoryRequest } from '../src/insights/types';
import { groundResults, validClassifyRequest, type ClassifyRequest } from '../src/insights/classifyTypes';
import { chatPrompt, classifyPrompt, classifySchema, STORY_SCHEMA, storyPrompt } from './prompt';

/**
 * Spendi Insights API. Stateless: it keeps no user data, logs no payloads and
 * forwards only the fact sheet to OpenAI (Responses API, store: false). The
 * OpenAI key lives here, never in the app.
 */
export interface ServerConfig {
  apiKey: string;
  storyModel: string;
  chatModel: string;
  /** Model for sorting older Gmail debits by recipient name. Defaults to chatModel. */
  classifyModel?: string;
  /** OpenAI reasoning effort ("none" to "max"); null leaves the model default. */
  reasoningEffort?: string | null;
  appKey: string | null;
  allowedOrigins: string[];
  rateLimit: { requests: number; windowMs: number };
  /** Optional shared limiter (e.g. a Cloudflare rate-limit binding). Resolves true when the caller is over the limit. */
  sharedLimit?: (ip: string) => Promise<boolean>;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface HttpRequest { method: string; path: string; headers: Record<string, string | undefined>; body: string; ip: string }
export interface HttpResponse { status: number; headers: Record<string, string>; body: string }

const OPENAI = 'https://api.openai.com/v1/responses';
export const MAX_BODY = 96 * 1024;

type Message = { role: 'system' | 'user' | 'assistant'; content: string };

export function validFacts(value: unknown): value is LifestyleFacts {
  const facts = value as LifestyleFacts;
  return !!facts && facts.version === 1 && typeof facts.period?.label === 'string' && !!facts.totals?.spent && Array.isArray(facts.categories)
    && Array.isArray(facts.beats) && Array.isArray(facts.months) && Array.isArray(facts.weekdays) && Array.isArray(facts.merchants);
}
const validTone = (tone: unknown) => tone === 'pidgin' || tone === 'english';
function validTurns(turns: unknown): turns is ChatTurn[] {
  return Array.isArray(turns) && turns.length > 0 && turns.length <= 12 && turns.every(turn => (turn?.role === 'user' || turn?.role === 'assistant') && typeof turn.text === 'string' && turn.text.length <= 800)
    && turns[turns.length - 1]!.role === 'user';
}

/** Pulls the first JSON object out of a model reply, tolerating code fences. */
export function parseJsonObject(text: string): unknown {
  const fenced = text.replace(/```(?:json)?/gi, '');
  const start = fenced.indexOf('{');
  const end = fenced.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(fenced.slice(start, end + 1)); } catch { return null; }
}

export function createHandler(config: ServerConfig) {
  const hits = new Map<string, number[]>();
  const now = config.now ?? Date.now;

  function limited(ip: string): boolean {
    const t = now();
    const recent = (hits.get(ip) ?? []).filter(time => t - time < config.rateLimit.windowMs);
    if (recent.length >= config.rateLimit.requests) { hits.set(ip, recent); return true; }
    recent.push(t); hits.set(ip, recent);
    if (hits.size > 5000) for (const [key, times] of hits) if (!times.some(time => t - time < config.rateLimit.windowMs)) hits.delete(key);
    return false;
  }

  type OutputItem = { type?: string; content?: { type?: string; text?: unknown }[] };

  /** One call to the OpenAI Responses API. The first message is the system prompt. */
  async function complete(model: string, messages: Message[], schema: Record<string, unknown> | null, maxTokens: number, schemaName = 'spendi_story'): Promise<string> {
    const [system, ...turns] = messages;
    const call = (full: boolean) => (config.fetchImpl ?? fetch)(OPENAI, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        instructions: system?.content ?? '',
        input: turns.map(turn => ({ role: turn.role, content: turn.content })),
        store: false,
        max_output_tokens: maxTokens,
        ...(full && config.reasoningEffort ? { reasoning: { effort: config.reasoningEffort } } : {}),
        ...(full && schema ? { text: { format: { type: 'json_schema', name: schemaName, strict: true, schema } } } : {}),
      }),
      signal: AbortSignal.timeout(40_000),
    });
    let response = await call(true);
    // A model may reject the schema or reasoning setting; retry once with neither (the prompt still asks for JSON).
    if (response.status === 400 && (schema || config.reasoningEffort)) response = await call(false);
    if (!response.ok) {
      // OpenAI's error code (e.g. model_not_found) is safe to surface; the message and key are not.
      const detail = await response.json().then((body: { error?: { code?: unknown } }) => body?.error?.code, () => null).catch(() => null);
      throw new Error(`openai_${response.status}${typeof detail === 'string' && /^[a-z_]{1,40}$/.test(detail) ? `_${detail}` : ''}`);
    }
    const body = await response.json() as { status?: string; output?: OutputItem[] };
    const content = (body.output ?? []).filter(item => item.type === 'message').flatMap(item => item.content ?? [])
      .filter(part => part.type === 'output_text' && typeof part.text === 'string').map(part => part.text as string).join('');
    if (!content.trim()) throw new Error(body.status === 'incomplete' ? 'openai_incomplete' : 'openai_empty');
    return content;
  }

  async function story(request: StoryRequest) {
    const { system, user } = storyPrompt(request);
    const messages: Message[] = [{ role: 'system', content: system }, { role: 'user', content: user }];
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await complete(config.storyModel, messages, STORY_SCHEMA, 4000);
      const grounded = groundStory(parseJsonObject(reply), request.facts, request.history);
      if (grounded && grounded.dropped === 0) return grounded.story;
      if (grounded && attempt === 1) return grounded.story;
      messages.push({ role: 'assistant', content: reply }, { role: 'user', content:
        'Some sentences quoted amounts or percentages that are not in FACTS or HISTORY, or the JSON was invalid. Rewrite the whole JSON, copying every number exactly from FACTS or HISTORY, with no shorthand.' });
    }
    return null;
  }

  async function chat(request: ChatRequest) {
    const { system, turns } = chatPrompt(request);
    const messages: Message[] = [{ role: 'system', content: system }, ...turns.map(turn => ({ role: turn.role, content: turn.text }))];
    const reply = await complete(config.chatModel, messages, null, 1500);
    return groundReply(reply, request.facts, request.history, request.turns);
  }

  const classifyModel = config.classifyModel || config.chatModel;
  async function classify(request: ClassifyRequest) {
    const { system, user } = classifyPrompt(request);
    const reply = await complete(classifyModel, [{ role: 'system', content: system }, { role: 'user', content: user }], classifySchema(request.categories), 6000, 'spendi_classify');
    return groundResults(parseJsonObject(reply), request);
  }

  return async function handle(request: HttpRequest): Promise<HttpResponse> {
    const origin = request.headers.origin;
    const cors: Record<string, string> = origin && (config.allowedOrigins.includes('*') || config.allowedOrigins.includes(origin))
      ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, x-spendi-app-key', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin' } : {};
    const reply = (status: number, body: unknown): HttpResponse => ({ status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors }, body: JSON.stringify(body) });

    if (request.method === 'OPTIONS') return { status: 204, headers: cors, body: '' };
    if (request.method === 'GET' && request.path === '/health') return reply(200, { ok: true, storyModel: config.storyModel, chatModel: config.chatModel, classifyModel });
    if (request.method !== 'POST' || !['/v1/insights/story', '/v1/insights/chat', '/v1/classify'].includes(request.path)) return reply(404, { error: 'not_found' });
    if (config.appKey && request.headers['x-spendi-app-key'] !== config.appKey) return reply(401, { error: 'unauthorized' });
    if (request.body.length > MAX_BODY) return reply(413, { error: 'too_large' });
    if (limited(request.ip) || (config.sharedLimit && await config.sharedLimit(request.ip).catch(() => false))) return reply(429, { error: 'rate_limited' });

    let payload: Record<string, unknown>;
    try { payload = JSON.parse(request.body) as Record<string, unknown>; } catch { return reply(400, { error: 'bad_json' }); }
    if (request.path === '/v1/classify') {
      if (!validClassifyRequest(payload)) return reply(400, { error: 'bad_request' });
      try {
        return reply(200, { results: await classify(payload), model: classifyModel });
      } catch (error) {
        const code = error instanceof Error ? error.message : 'upstream';
        return reply(502, { error: code.startsWith('openai_') ? code : 'upstream' });
      }
    }
    if (payload.version !== 1 || !validTone(payload.tone) || !validFacts(payload.facts) || !Array.isArray(payload.history) || payload.history.length > 12) return reply(400, { error: 'bad_request' });

    try {
      if (request.path === '/v1/insights/story') {
        const result = await story(payload as unknown as StoryRequest);
        return result ? reply(200, { story: result, model: config.storyModel }) : reply(502, { error: 'ungrounded' });
      }
      if (!validTurns(payload.turns)) return reply(400, { error: 'bad_turns' });
      const text = await chat(payload as unknown as ChatRequest);
      return text ? reply(200, { text, model: config.chatModel }) : reply(502, { error: 'ungrounded' });
    } catch (error) {
      const code = error instanceof Error ? error.message : 'upstream';
      return reply(502, { error: code.startsWith('openai_') ? code : 'upstream' });
    }
  };
}
