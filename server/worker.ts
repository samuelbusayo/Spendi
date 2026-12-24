import {privacyPolicy} from '../src/privacy';
import {mailRequest,type MailEnv} from './mail';
import { createHandler, MAX_BODY } from './handler';

/**
 * Cloudflare Workers entry for the Spendi Insights API. Same handler as the
 * Node server (server/index.ts); mail routes use a separate D1 binding.
 * Setup: see README "AI stories (optional)" and server/wrangler.toml.
 */
interface RateLimiter { limit(options: { key: string }): Promise<{ success: boolean }> }

export interface Env extends MailEnv {
  OPENAI_API_KEY?: string;
  SPENDI_APP_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_CHAT_MODEL?: string;
  OPENAI_CLASSIFY_MODEL?: string;
  OPENAI_REASONING_EFFORT?: string;
  ALLOWED_ORIGINS?: string;
  RATE_LIMIT_REQUESTS?: string;
  RATE_LIMIT_WINDOW_MINUTES?: string;
  LIMITER?: RateLimiter;
}

let cached: { env: Env; handle: ReturnType<typeof createHandler> } | null = null;

function handlerFor(env: Env, apiKey: string) {
  if (cached?.env === env) return cached.handle;
  const storyModel = env.OPENAI_MODEL?.trim() || 'gpt-6-luna';
  const limiter = env.LIMITER;
  const handle = createHandler({
    apiKey,
    storyModel,
    chatModel: env.OPENAI_CHAT_MODEL?.trim() || 'gpt-6-luna',
    classifyModel: env.OPENAI_CLASSIFY_MODEL?.trim() || 'gpt-6-luna',
    reasoningEffort: env.OPENAI_REASONING_EFFORT?.trim() || 'low',
    appKey: env.SPENDI_APP_KEY?.trim() || null,
    allowedOrigins: String(env.ALLOWED_ORIGINS ?? '').split(',').map(item => item.trim()).filter(Boolean),
    // Per-isolate backstop; the LIMITER binding is the limit shared across Cloudflare's network.
    rateLimit: { requests: Number(env.RATE_LIMIT_REQUESTS) || 30, windowMs: (Number(env.RATE_LIMIT_WINDOW_MINUTES) || 10) * 60_000 },
    sharedLimit: limiter ? async ip => !(await limiter.limit({ key: ip })).success : undefined,
  });
  cached = { env, handle };
  return handle;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if(request.method==='GET'&&new URL(request.url).pathname==='/privacy'){
      return new Response(privacyPolicy,{headers:{'content-type':'text/plain; charset=utf-8'}});
    }
    if(new URL(request.url).pathname.startsWith('/mail/')){
      if(Number(request.headers.get('content-length'))>8192)return json(413,{});
      if(env.LIMITER && !(await env.LIMITER.limit({key:'mail:'+request.headers.get('cf-connecting-ip')})).success)return json(429,{});
      return mailRequest(request,env);
    }
    const apiKey = env.OPENAI_API_KEY?.trim();
    if (!apiKey) return json(503, { error: 'not_configured' });
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return json(413, { error: 'too_large' });

    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => { headers[key] = value; });
    const result = await handlerFor(env, apiKey)({
      method: request.method,
      path: new URL(request.url).pathname,
      headers,
      body: request.method === 'POST' ? await request.text() : '',
      ip: request.headers.get('cf-connecting-ip') ?? 'unknown',
    }).catch(() => ({ status: 500, headers: { 'content-type': 'application/json' }, body: '{"error":"internal"}' }));
    return new Response(result.status === 204 ? null : result.body, { status: result.status, headers: result.headers });
  },
};
