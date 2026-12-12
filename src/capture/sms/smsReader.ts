import { PermissionDeniedError } from '../errors';
import type { CapturePage, CaptureReader } from '../sync';
import type { RawAlert } from '../types';

/** One Android inbox row as returned by the native module. */
export interface SmsRow {
  /** Telephony `_id`, monotonically increasing for newly received messages. */
  id: number;
  address: string;
  body: string;
  /** Receipt time, epoch milliseconds. */
  date: number;
}

/** Native boundary. Implemented in Kotlin (modules/spendi-capture) and by fakes in tests. */
export interface SmsInbox {
  hasReadPermission(): Promise<boolean>;
  /** Inbox rows with `_id > afterId` and `date >= minDateMs`, ascending by `_id`. */
  readInbox(afterId: number, minDateMs: number, limit: number): Promise<SmsRow[]>;
}

interface SmsCursor { v: 1; lastId: number; since: number }

function parseCursor(value: string | null): SmsCursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<SmsCursor>;
    if (parsed.v === 1 && Number.isSafeInteger(parsed.lastId) && Number.isSafeInteger(parsed.since)) return parsed as SmsCursor;
  } catch { /* fall through to a fresh recent-window scan */ }
  return null;
}

export interface SmsReaderOptions {
  /** First scan covers this many days back from now. */
  lookbackDays: number;
  pageSize: number;
  now?: () => number;
}

/**
 * B3: reads the Android SMS inbox in `_id` order. The first sync scans the
 * recent window; later syncs resume after the last committed `_id`.
 */
export class SmsReader implements CaptureReader {
  readonly channel = 'sms' as const;
  constructor(private inbox: SmsInbox, private options: SmsReaderOptions) {}

  async readPage(cursorValue: string | null): Promise<CapturePage> {
    if (!await this.inbox.hasReadPermission()) throw new PermissionDeniedError();
    const now = this.options.now?.() ?? Date.now();
    const cursor = parseCursor(cursorValue) ?? { v: 1, lastId: 0, since: now - this.options.lookbackDays * 86_400_000 };
    const limit = Math.max(1, Math.min(500, this.options.pageSize));
    const rows = await this.inbox.readInbox(cursor.lastId, cursor.since, limit);
    if (!await this.inbox.hasReadPermission()) throw new PermissionDeniedError();
    let lastId = cursor.lastId;
    const alerts: RawAlert[] = [];
    for (const row of rows) {
      if (!Number.isSafeInteger(row.id) || row.id <= lastId) continue;
      lastId = row.id;
      if (!row.body || !Number.isFinite(new Date(row.date).getTime())) continue;
      alerts.push({
        channel: 'sms',
        messageId: String(row.id),
        sender: typeof row.address === 'string' ? row.address : '',
        subject: null,
        body: row.body,
        receivedAt: new Date(row.date).toISOString(),
      });
    }
    const next: SmsCursor = { v: 1, lastId, since: cursor.since };
    return { alerts, nextCursor: JSON.stringify(next), done: rows.length < limit };
  }
}
