/**
 * C6 ⇄ B3/B4 contract.
 *
 * Agent B provides one `IngestionAdapter` per live source (Android SMS, Gmail),
 * usually by wrapping its `CaptureReader` with `captureAdapter()` from
 * `./captureBridge`, scoped to the current profile by `./deviceAdapters`.
 * The C6 `SourceSyncController` owns access checks before every read,
 * user-facing status, retry, disconnect, reset and revocation handling.
 * B's capture engine owns detection, `saveBatch` and cursor advancement.
 * Adapters never persist or log raw message bodies.
 */
export type ConnectableSourceKind = 'sms' | 'gmail';

/**
 * - granted: reads may proceed.
 * - undetermined: never asked; a request will show the system/OAuth prompt.
 * - denied: user declined; asking again is allowed.
 * - blocked: user chose "Don't ask again" (Android) — only system settings can re-enable.
 * - expired: OAuth consent/token expired or was revoked remotely (Gmail).
 * - unavailable: the platform or this build cannot provide the source.
 */
export type AccessState = 'granted' | 'undetermined' | 'denied' | 'blocked' | 'expired' | 'unavailable';

export type SourceStatus =
  | 'not_connected'
  | 'connecting'
  | 'connected'
  | 'syncing'
  | 'error'
  | 'denied'
  | 'blocked'
  | 'revoked'
  | 'expired'
  | 'unavailable';

export interface SyncContext {
  profileId: string;
  sourceId: string;
  /** Aborted when the user disconnects or resets mid-sync. Adapters should stop promptly. */
  signal: AbortSignal;
}

/**
 * Outcome of one adapter sync run. Mirrors B's `CaptureSyncReport` so the
 * capture engine (`runCaptureSync`) can be returned as-is via `captureBridge`.
 * The adapter's engine must advance the cursor only after `saveBatch` commits
 * and must stop when the source row is disabled.
 */
export interface AdapterSyncReport {
  state: 'ok' | 'disabled' | 'permission_denied' | 'needs_reconnect' | 'unavailable' | 'error';
  /** User-facing, content-free explanation. */
  detail: string | null;
  added: number;
  matched: number;
  review: number;
  rejected: number;
  /** Messages inspected but ignored (OTP, promotions, unrelated). Counts only. */
  ignored: number;
  /** Rows created by this run, for the C5 new-alert prompt. */
  newTransactionIds: string[];
  missingNarrationIds: string[];
}

/** Shared access/sync boundary used by the source controller and capture bridge. */
export interface IngestionAdapter {
  kind: ConnectableSourceKind;
  simulated: boolean;
  unsupportedReason(): string | null;
  checkAccess(): Promise<AccessState>;
  requestAccess(): Promise<AccessState>;
  revokeAccess(): Promise<void>;
  sync(context: SyncContext): Promise<AdapterSyncReport>;
}

/** Thrown by adapters when access disappears during a read. */
export class SourceAccessError extends Error {
  constructor(public readonly access: Exclude<AccessState, 'granted' | 'undetermined'>, message?: string) {
    super(message ?? `Source access ${access}`);
    this.name = 'SourceAccessError';
  }
}

export interface SyncSummary {
  added: number;
  matched: number;
  review: number;
  rejected: number;
  ignored: number;
}

/** Persisted per source in `preferences` under `source_state:<sourceId>`. Contains no message data. */
export interface StoredSourceState {
  status: SourceStatus;
  lastAttemptAt: string | null;
  lastError: string | null;
  lastResult: SyncSummary | null;
}

export interface SourceView {
  kind: ConnectableSourceKind;
  sourceId: string | null;
  enabled: boolean;
  simulated: boolean;
  status: SourceStatus;
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  lastResult: SyncSummary | null;
  unsupportedReason: string | null;
  hasCursor: boolean;
}

export function emptySummary(): SyncSummary {
  return { added: 0, matched: 0, review: 0, rejected: 0, ignored: 0 };
}
