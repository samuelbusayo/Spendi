import { ConsentRequiredError, TransientError } from '../errors';
import type { GmailMessage } from './mime';
import type { GmailTokenManager } from './tokens';

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; signal?: AbortSignal }) => Promise<{
  status: number;
  json(): Promise<unknown>;
}>;

export interface MessageList {
  ids: string[];
  nextPageToken: string | null;
}

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

/** Thrown when Gmail no longer recognises a page token; the reader restarts the query. */
export class StalePageTokenError extends Error {
  constructor() { super('Stale Gmail page token'); this.name = 'StalePageTokenError'; }
}

/**
 * Read-only Gmail REST client (profile, messages.list and messages.get).
 * A 401 triggers one token refresh; a second 401 or a scope 403 means consent is
 * gone. Rate limits and server errors back off briefly and then surface as
 * TransientError so the sync cursor stays put.
 */
export class GmailClient {
  constructor(
    private tokens: Pick<GmailTokenManager, 'getAccessToken'>,
    private fetchFn: FetchLike,
    private sleep: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
    private signal?: AbortSignal,
  ) {}

  private async get(url: string): Promise<unknown> {
    let refreshed = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (this.signal?.aborted) throw new TransientError('Sync stopped.');
      const token = await this.tokens.getAccessToken(false);
      if (this.signal?.aborted) throw new TransientError('Sync stopped.');
      let response: Awaited<ReturnType<FetchLike>>;
      try {
        response = await this.fetchFn(url, { method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: this.signal });
      } catch {
        throw new TransientError('Could not reach Gmail. Check your connection and retry.');
      }
      if (response.status >= 200 && response.status < 300) return response.json();
      // A message can disappear between list and get. A missing mailbox is a separate error.
      if (response.status === 404 && url.startsWith(`${API}/messages/`)) return null;
      if (response.status === 401) {
        if (refreshed) throw new ConsentRequiredError();
        refreshed = true;
        await this.tokens.getAccessToken(true);
        continue;
      }
      if (response.status === 403) {
        const body = await response.json().catch(() => null) as { error?: { errors?: { reason?: string }[]; status?: string } } | null;
        const reason = body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? '';
        if (/rateLimit|userRateLimit/i.test(reason) && attempt < 3) { await this.sleep(500 * 2 ** attempt); continue; }
        if (/rateLimit/i.test(reason)) throw new TransientError('Gmail is rate limiting requests. Retry shortly.');
        throw new ConsentRequiredError('Gmail read-only access is missing. Reconnect Gmail to resume.');
      }
      if (response.status === 400 && url.includes('pageToken=')) throw new StalePageTokenError();
      if ((response.status === 429 || response.status >= 500) && attempt < 3) { await this.sleep(500 * 2 ** attempt); continue; }
      throw new TransientError(`Gmail returned an error (${response.status}). Retry later.`);
    }
    throw new TransientError('Gmail did not respond. Retry later.');
  }

  async profileEmail(): Promise<string> {
    const profile = await this.get(`${API}/profile?fields=emailAddress`) as { emailAddress?: string };
    if (!profile?.emailAddress) throw new ConsentRequiredError();
    return profile.emailAddress;
  }

  async listMessages(query: string, pageToken: string | null, maxResults: number): Promise<MessageList> {
    const page = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const params = `q=${encodeURIComponent(query)}&maxResults=${maxResults}&includeSpamTrash=false${page}`;
    const body = await this.get(`${API}/messages?${params}`) as { messages?: { id?: string }[]; nextPageToken?: string };
    return {
      ids: (body.messages ?? []).map(message => message.id).filter((id): id is string => typeof id === 'string' && id.length > 0),
      nextPageToken: typeof body.nextPageToken === 'string' && body.nextPageToken ? body.nextPageToken : null,
    };
  }

  async getMessage(id: string): Promise<GmailMessage | null> {
    return await this.get(`${API}/messages/${encodeURIComponent(id)}?format=full`) as GmailMessage | null;
  }
}
