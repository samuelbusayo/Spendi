import type { CapturePage, CaptureReader } from '../sync';
import type { RawAlert } from '../types';
import { StalePageTokenError, type GmailClient } from './gmailClient';
import { header, messageText } from './mime';

/**
 * Gmail lists newest first, so a run walks one fixed query (`after:<boundary>`)
 * page by page. Mid-run cursors keep the boundary and page token; when the run
 * reaches the last page the boundary moves to the newest message seen, minus an
 * overlap that message-ID source keys deduplicate.
 */
interface GmailCursor { v: 1; boundary: number; pageToken: string | null; newest: number; q?: string }

/** Short content-free fingerprint of the sender query, so a changed bank list rescans the full window. */
function queryKey(query: string): string {
  let h = 2166136261;
  for (let i = 0; i < query.length; i++) h = Math.imul(h ^ query.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

function parseCursor(value: string | null, q: string): GmailCursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<GmailCursor>;
    if (parsed.q !== q) return null; // senders changed (or an older cursor): restart from the lookback window
    if (parsed.v === 1 && Number.isSafeInteger(parsed.boundary) && Number.isSafeInteger(parsed.newest) && (parsed.pageToken === null || typeof parsed.pageToken === 'string')) return parsed as GmailCursor;
  } catch { /* fresh scan */ }
  return null;
}

export interface GmailReaderOptions {
  /** Trusted-sender query fragment from `gmailSenderQuery`. */
  senderQuery: string;
  mailboxKey?: string;
  lookbackDays: number;
  pageSize: number;
  /** Seconds re-read before the previous newest message on each run. */
  overlapSeconds?: number;
  now?: () => number;
}

export class GmailReader implements CaptureReader {
  readonly channel = 'gmail' as const;
  constructor(private client: GmailClient, private options: GmailReaderOptions) {}

  async readPage(cursorValue: string | null): Promise<CapturePage> {
    const now = this.options.now?.() ?? Date.now();
    const q = queryKey(this.options.senderQuery);
    const cursor = parseCursor(cursorValue, q)
      ?? { v: 1, boundary: Math.floor(now / 1000) - this.options.lookbackDays * 86_400, pageToken: null, newest: 0, q };
    const query = `${this.options.senderQuery} -in:sent -in:drafts after:${cursor.boundary}`;
    const size = Math.max(1, Math.min(100, this.options.pageSize));

    let list;
    try {
      list = await this.client.listMessages(query, cursor.pageToken, size);
    } catch (error) {
      if (!(error instanceof StalePageTokenError)) throw error;
      // Expired page token: restart this run's query; source keys absorb repeats.
      list = await this.client.listMessages(query, null, size);
    }

    const alerts: RawAlert[] = [];
    let newest = cursor.newest;
    for (const id of list.ids) {
      const message = await this.client.getMessage(id);
      if (!message) continue;
      const internal = Number(message.internalDate);
      const received = Number.isFinite(internal) && internal > 0 && internal <= now ? internal : now;
      newest = Math.max(newest, received);
      alerts.push({
        channel: 'gmail',
        messageId: this.options.mailboxKey ? `${this.options.mailboxKey}:${id}` : id,
        sender: header(message, 'From') ?? '',
        subject: header(message, 'Subject'),
        body: messageText(message),
        receivedAt: new Date(received).toISOString(),
      });
    }

    const done = list.nextPageToken === null;
    const overlap = this.options.overlapSeconds ?? 600;
    const next: GmailCursor = done
      ? { v: 1, boundary: newest > 0 ? Math.max(cursor.boundary, Math.floor(newest / 1000) - overlap) : cursor.boundary, pageToken: null, newest: 0, q }
      : { v: 1, boundary: cursor.boundary, pageToken: list.nextPageToken, newest, q };
    return { alerts, nextCursor: JSON.stringify(next), done };
  }
}
