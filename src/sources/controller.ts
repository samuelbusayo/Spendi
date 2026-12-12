import { TransientError, UnavailableError } from '../capture/errors';
import type { SourceRepository, SourceRow } from './repository';
import {
  SourceAccessError,
  type AccessState, type AdapterSyncReport, type ConnectableSourceKind, type IngestionAdapter, type SourceStatus, type SourceView, type SyncSummary,
} from './types';

export interface ControllerDeps {
  profileId: string;
  repo: SourceRepository;
  getAdapter: (kind: ConnectableSourceKind) => IngestionAdapter;
  now?: () => string;
}

export type ActionOutcome = { ok: true; status: SourceStatus } | { ok: false; status: SourceStatus; message: string };

/** Keeps adapter errors short and free of message content. */
export function safeErrorMessage(error: unknown): string {
  const text = error instanceof TransientError || error instanceof UnavailableError ? error.message : '';
  if (!text) return 'Sync failed. Check your connection and try again.';
  const firstLine = text.split('\n')[0]!.trim();
  return firstLine.length > 140 ? `${firstLine.slice(0, 137)}…` : firstLine;
}

function statusForAccess(access: AccessState, wasEnabled: boolean): SourceStatus {
  switch (access) {
    case 'expired': return 'expired';
    case 'unavailable': return 'unavailable';
    case 'blocked': return wasEnabled ? 'revoked' : 'blocked';
    case 'denied': return wasEnabled ? 'revoked' : 'denied';
    case 'undetermined': return wasEnabled ? 'revoked' : 'not_connected';
    default: return 'connected';
  }
}

/**
 * Orchestrates SMS/Gmail sources for one profile. Reads happen only while the
 * source is enabled and access is granted; a revoked permission disables the
 * source before any further read. The adapter's engine advances cursors only
 * after `saveBatch` commits; this controller never moves them forward.
 */
export class SourceSyncController {
  private running = new Map<ConnectableSourceKind, { promise: Promise<ActionOutcome>; abort: AbortController }>();
  private transient = new Map<ConnectableSourceKind, SourceStatus>();
  private listeners = new Set<() => void>();
  private reportListeners = new Set<(kind: ConnectableSourceKind, report: AdapterSyncReport) => void>();
  private now: () => string;

  constructor(private deps: ControllerDeps) {
    this.now = deps.now ?? (() => new Date().toISOString());
  }

  get profileId() { return this.deps.profileId; }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** C5 hook: fires after a sync that created transactions (ids only, no message data). */
  onNewTransactions(listener: (kind: ConnectableSourceKind, report: AdapterSyncReport) => void): () => void {
    this.reportListeners.add(listener);
    return () => { this.reportListeners.delete(listener); };
  }

  private emit() { for (const listener of this.listeners) listener(); }

  private setTransient(kind: ConnectableSourceKind, status: SourceStatus | null) {
    if (status) this.transient.set(kind, status); else this.transient.delete(kind);
    this.emit();
  }

  async view(kind: ConnectableSourceKind): Promise<SourceView> {
    const adapter = this.deps.getAdapter(kind);
    const unsupportedReason = adapter.unsupportedReason();
    const row = await this.deps.repo.find(this.profileId, kind);
    const state = row ? await this.deps.repo.getState(this.profileId, row.id) : null;
    let status: SourceStatus = this.transient.get(kind) ?? state?.status ?? 'not_connected';
    if (unsupportedReason && !this.transient.has(kind)) status = 'unavailable';
    return {
      kind, sourceId: row?.id ?? null, enabled: row?.enabled ?? false, simulated: adapter.simulated,
      status, lastSyncAt: row?.lastSyncAt ?? null, lastAttemptAt: state?.lastAttemptAt ?? null,
      lastError: state?.lastError ?? null, lastResult: state?.lastResult ?? null,
      unsupportedReason, hasCursor: Boolean(row?.cursor),
    };
  }

  cancel() {
    for (const run of this.running.values()) run.abort.abort();
  }

  isBusy(kind: ConnectableSourceKind) { return this.running.has(kind) || this.transient.has(kind); }

  /** Explicit user action: request access, enable the source and run a first scan. */
  connect(kind: ConnectableSourceKind): Promise<ActionOutcome> {
    return this.runOnce(kind, signal => this.requestAndSync(kind, signal));
  }

  private async requestAndSync(kind: ConnectableSourceKind, signal: AbortSignal): Promise<ActionOutcome> {
    const adapter = this.deps.getAdapter(kind);
    const reason = adapter.unsupportedReason();
    if (reason) return { ok: false, status: 'unavailable', message: reason };
    const row = await this.deps.repo.ensure(this.profileId, kind);
    if (signal.aborted) return { ok: false, status: 'not_connected', message: 'Connection stopped.' };
    this.setTransient(kind, 'connecting');
    let access: AccessState;
    try {
      access = await adapter.requestAccess();
      if (signal.aborted) return { ok: false, status: 'not_connected', message: 'Connection stopped.' };
    } catch (error) {
      this.setTransient(kind, null);
      const message = safeErrorMessage(error);
      await this.deps.repo.setState(this.profileId, row.id, { status: 'error', lastError: message, lastAttemptAt: this.now() });
      this.emit();
      return { ok: false, status: 'error', message };
    }
    if (access !== 'granted') {
      const status = statusForAccess(access, false);
      await this.deps.repo.setEnabled(this.profileId, row.id, false);
      await this.deps.repo.setState(this.profileId, row.id, { status, lastError: null, lastAttemptAt: this.now() });
      this.setTransient(kind, null);
      return { ok: false, status, message: accessMessage(kind, status) };
    }
    await this.deps.repo.setEnabled(this.profileId, row.id, true);
    await this.deps.repo.setState(this.profileId, row.id, { status: 'connected', lastError: null });
    this.setTransient(kind, null);
    return this.runSync(kind, signal);
  }

  /** Reads new alerts. Concurrent calls share the run in progress. */
  sync(kind: ConnectableSourceKind): Promise<ActionOutcome> {
    return this.runOnce(kind, signal => this.runSync(kind, signal));
  }

  private runOnce(kind: ConnectableSourceKind, work: (signal: AbortSignal) => Promise<ActionOutcome>) {
    const active = this.running.get(kind);
    if (active) return active.promise;
    const abort = new AbortController();
    const promise = work(abort.signal).finally(() => {
      this.running.delete(kind);
      this.setTransient(kind, null);
    });
    this.running.set(kind, { promise, abort });
    return promise;
  }

  private async runSync(kind: ConnectableSourceKind, signal: AbortSignal): Promise<ActionOutcome> {
    const { repo } = this.deps;
    const adapter = this.deps.getAdapter(kind);
    const reason = adapter.unsupportedReason();
    if (reason) return { ok: false, status: 'unavailable', message: reason };
    const row = await repo.find(this.profileId, kind);
    if (!row || !row.enabled) return { ok: false, status: row ? (await repo.getState(this.profileId, row.id)).status : 'not_connected', message: 'Connect this source first.' };
    this.setTransient(kind, 'syncing');
    const startedAt = this.now();
    try {
      // Every run re-checks access first, so a permission revoked in system settings stops reads.
      const access = await adapter.checkAccess();
      if (signal.aborted) return { ok: false, status: 'not_connected', message: 'Sync stopped.' };
      if (access !== 'granted') return await this.loseAccess(row, access);
      const report = await adapter.sync({ profileId: this.profileId, sourceId: row.id, signal });
      if (signal.aborted) return { ok: false, status: 'not_connected', message: 'Sync stopped.' };
      const summary: SyncSummary = { added: report.added, matched: report.matched, review: report.review, rejected: report.rejected, ignored: report.ignored };
      switch (report.state) {
        case 'permission_denied': return await this.loseAccess(row, 'denied');
        case 'needs_reconnect': return await this.loseAccess(row, 'expired');
        case 'disabled': {
          const status = (await repo.getState(this.profileId, row.id)).status;
          return { ok: false, status, message: accessMessage(kind, status) || 'Sync stopped.' };
        }
        case 'unavailable':
        case 'error': {
          const message = report.detail ? safeErrorMessage(new TransientError(report.detail)) : safeErrorMessage(null);
          await repo.setState(this.profileId, row.id, { status: 'error', lastAttemptAt: startedAt, lastError: message, lastResult: summary });
          return { ok: false, status: 'error', message };
        }
        case 'ok':
          await repo.setState(this.profileId, row.id, { status: 'connected', lastAttemptAt: startedAt, lastError: null, lastResult: summary });
          if (report.newTransactionIds.length) for (const listener of this.reportListeners) listener(kind, report);
          return { ok: true, status: 'connected' };
      }
    } catch (error) {
      if (signal.aborted) return { ok: false, status: 'not_connected', message: 'Sync stopped.' };
      if (error instanceof SourceAccessError) return await this.loseAccess(row, error.access);
      const message = safeErrorMessage(error);
      await repo.setState(this.profileId, row.id, { status: 'error', lastAttemptAt: startedAt, lastError: message });
      return { ok: false, status: 'error', message };
    }
  }

  /** Access disappeared: disable first so no further read or write can occur. */
  private async loseAccess(row: SourceRow, access: AccessState): Promise<ActionOutcome> {
    const status = statusForAccess(access, row.enabled);
    await this.deps.repo.setEnabled(this.profileId, row.id, false);
    await this.deps.repo.setState(this.profileId, row.id, { status, lastAttemptAt: this.now(), lastError: null });
    this.emit();
    return { ok: false, status, message: accessMessage(row.kind, status) };
  }

  /** Retry picks the right recovery for the current state. */
  async retry(kind: ConnectableSourceKind): Promise<ActionOutcome> {
    const view = await this.view(kind);
    if (view.status === 'blocked') return { ok: false, status: 'blocked', message: accessMessage(kind, 'blocked') };
    if (!view.enabled || ['not_connected', 'denied', 'revoked', 'expired'].includes(view.status)) return this.connect(kind);
    return this.sync(kind);
  }

  private async stopRunning(kind: ConnectableSourceKind) {
    const active = this.running.get(kind);
    if (!active) return;
    active.abort.abort();
    await active.promise.catch(() => undefined);
  }

  /** Stops reads, revokes adapter access and forgets the cursor. Imported records stay unless asked. */
  async disconnect(kind: ConnectableSourceKind, options: { removeRecords?: boolean } = {}): Promise<{ removed: number; revokeFailed: boolean }> {
    const row = await this.deps.repo.find(this.profileId, kind);
    if (!row) return { removed: 0, revokeFailed: false };
    await this.deps.repo.setEnabled(this.profileId, row.id, false);
    await this.stopRunning(kind);
    await this.deps.repo.setEnabled(this.profileId, row.id, false);
    let revokeFailed = false;
    try { await this.deps.getAdapter(kind).revokeAccess(); } catch { revokeFailed = true; }
    await this.deps.repo.clearCursor(this.profileId, row.id);
    const removed = options.removeRecords ? await this.deps.repo.removeRecords(this.profileId, row.id) : 0;
    await this.deps.repo.setState(this.profileId, row.id, { status: 'not_connected', lastError: null, lastResult: null, lastAttemptAt: null });
    this.emit();
    return { removed, revokeFailed };
  }

  /** Forgets the cursor so the next sync rescans the recent window. Source keys keep the rescan idempotent. */
  async reset(kind: ConnectableSourceKind, options: { removeRecords?: boolean } = {}): Promise<{ removed: number; outcome: ActionOutcome | null }> {
    const row = await this.deps.repo.find(this.profileId, kind);
    if (!row) return { removed: 0, outcome: null };
    await this.stopRunning(kind);
    await this.deps.repo.clearCursor(this.profileId, row.id);
    const removed = options.removeRecords ? await this.deps.repo.removeRecords(this.profileId, row.id) : 0;
    await this.deps.repo.setState(this.profileId, row.id, { lastResult: null, lastError: null });
    this.emit();
    const fresh = await this.deps.repo.find(this.profileId, kind);
    return { removed, outcome: fresh?.enabled ? await this.sync(kind) : null };
  }

  /**
   * Run when the app returns to the foreground. Detects permissions revoked in
   * system settings (stops reads) and resumes a source the user re-allowed
   * after we sent them to settings.
   */
  async refreshAccess(): Promise<void> {
    for (const kind of ['sms', 'gmail'] as const) {
      const adapter = this.deps.getAdapter(kind);
      if (adapter.unsupportedReason()) continue;
      const row = await this.deps.repo.find(this.profileId, kind);
      if (!row || this.isBusy(kind)) continue;
      if (!row.enabled && kind === 'gmail') continue;
      const state = await this.deps.repo.getState(this.profileId, row.id);
      let access: AccessState;
      try { access = await adapter.checkAccess(); } catch { continue; }
      if (this.isBusy(kind)) continue;
      const fresh = await this.deps.repo.find(this.profileId, kind);
      if (!fresh || fresh.enabled !== row.enabled) continue;
      if (row.enabled && access !== 'granted') {
        await this.loseAccess(row, access);
      } else if (!row.enabled && access === 'granted' && (state.status === 'blocked' || state.status === 'denied')) {
        await this.deps.repo.setEnabled(this.profileId, row.id, true);
        await this.deps.repo.setState(this.profileId, row.id, { status: 'connected', lastError: null });
        await this.sync(kind);
      }
    }
    this.emit();
  }
}

export function accessMessage(kind: ConnectableSourceKind, status: SourceStatus): string {
  const name = kind === 'sms' ? 'SMS' : 'Gmail';
  switch (status) {
    case 'denied': return kind === 'sms' ? 'SMS access was not allowed. Spendi will not read your messages.' : 'Gmail access was not allowed. Spendi will not read your email.';
    case 'blocked': return `${name} access is turned off for Spendi. Turn it on in Android settings to connect.`;
    case 'revoked': return `${name} access was turned off. Spendi stopped reading and kept the records already saved.`;
    case 'expired': return 'Gmail sign-in expired. Reconnect to resume reading alerts.';
    case 'unavailable': return `${name} is not available on this device or build.`;
    default: return '';
  }
}
