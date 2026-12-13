import type { LedgerAPI, TransactionCandidate } from '../domain/types';
import { toCandidate, type AccountResolver } from './candidate';
import { detectAlert } from './detect';
import { ConsentRequiredError, PermissionDeniedError, TransientError, UnavailableError } from './errors';
import type { CaptureSourceStore, CaptureState } from './sourceStore';
import type { CaptureChannel, DetectorOptions, RawAlert, RejectReason } from './types';

export interface CapturePage {
  alerts: RawAlert[];
  /** Cursor that resumes after this page. Persisted only after the page commits. */
  nextCursor: string;
  /** True when the reader has caught up with the newest message. */
  done: boolean;
}

/** One channel's paged reader. `cursor` is null for the first (recent-window) scan. */
export interface CaptureReader {
  readonly channel: CaptureChannel;
  readPage(cursor: string | null): Promise<CapturePage>;
}

export interface CaptureSyncReport {
  channel: CaptureChannel;
  sourceId: string;
  state: CaptureState;
  detail: string | null;
  pages: number;
  scanned: number;
  detected: number;
  ignored: Partial<Record<RejectReason, number>>;
  added: number;
  matched: number;
  review: number;
  ledgerRejected: number;
  /** Rows created by this run, for the new-alert prompt (C5). */
  newTransactionIds: string[];
  /** Subset of `newTransactionIds` whose alert had no usable narration. */
  missingNarrationIds: string[];
}

export interface CaptureSyncDeps {
  ledger: Pick<LedgerAPI, 'saveBatch'> & { recordBalance?(profileId: string, accountId: string, balanceKobo: number, asOf: string): Promise<boolean> };
  store: CaptureSourceStore;
  profileId: string;
  sourceId: string;
  reader: CaptureReader;
  signal?: AbortSignal;
  detector: DetectorOptions;
  resolveAccount: AccountResolver;
  requireRegisteredAccount?: boolean;
  /** Upper bound per run so one sync cannot monopolise the device. */
  maxPages?: number;
}

const SOURCE_UNAVAILABLE = 'Source is unavailable';

function failureState(error: unknown): { state: CaptureState; detail: string } {
  if (error instanceof PermissionDeniedError) return { state: 'permission_denied', detail: error.message };
  if (error instanceof ConsentRequiredError) return { state: 'needs_reconnect', detail: error.message };
  if (error instanceof UnavailableError) return { state: 'unavailable', detail: error.message };
  if (error instanceof TransientError) return { state: 'error', detail: error.message };
  // Unknown errors may carry provider payloads; keep them out of storage.
  return { state: 'error', detail: 'Sync stopped before finishing. Nothing was skipped; retry to continue.' };
}

/**
 * Read → detect → saveBatch → advance cursor, one page at a time.
 * The cursor moves only after the ledger commit succeeds, so a crash, revoked
 * access or database failure re-reads the same page next time; source keys make
 * that replay idempotent. Raw messages exist only in memory during the page.
 */
export async function runCaptureSync(deps: CaptureSyncDeps): Promise<CaptureSyncReport> {
  const { ledger, store, profileId, sourceId, reader, detector, resolveAccount } = deps;
  const maxPages = deps.maxPages ?? 50;
  const report: CaptureSyncReport = {
    channel: reader.channel, sourceId, state: 'ok', detail: null, pages: 0, scanned: 0, detected: 0,
    ignored: {}, added: 0, matched: 0, review: 0, ledgerRejected: 0, newTransactionIds: [], missingNarrationIds: [],
  };

  let finished = false;
  for (let page = 0; page < maxPages && !finished; page++) {
    // Revocation or disconnect stops reads before the next page is requested.
    const source = await store.get(profileId, sourceId);
    if (deps.signal?.aborted || !source?.enabled || source.kind !== reader.channel) {
      report.state = 'disabled'; report.detail = 'Source is turned off.'; break;
    }

    let result: CapturePage;
    try {
      result = await reader.readPage(source.cursor);
    } catch (error) {
      Object.assign(report, failureState(error));
      break;
    }
    if (deps.signal?.aborted || !(await store.get(profileId, sourceId))?.enabled) {
      report.state = 'disabled'; break;
    }
    report.pages++;
    report.scanned += result.alerts.length;

    const candidates: TransactionCandidate[] = [];
    const missing: boolean[] = [];
    const balances: { accountId: string; balanceKobo: number; asOf: string }[] = [];
    for (const alert of result.alerts) {
      const detection = detectAlert(alert, detector);
      if (detection.kind === 'rejected') {
        report.ignored[detection.reason] = (report.ignored[detection.reason] ?? 0) + 1;
        continue;
      }
      report.detected++;
      let accountId: string | null = null;
      try {
        accountId = await resolveAccount({ institution: detection.institution, accountMask: detection.accountMask, currency: detection.currency });
      } catch {
        accountId = null; // stays reviewable as unknown_account
      }
      if (deps.requireRegisteredAccount && !accountId) {
        report.ignored.account_not_registered = (report.ignored.account_not_registered ?? 0) + 1;
        continue;
      }
      candidates.push(toCandidate(alert, detection, sourceId, accountId));
      if (accountId && detection.balanceKobo !== null && detection.status === 'posted') balances.push({ accountId, balanceKobo: detection.balanceKobo, asOf: alert.receivedAt });
      missing.push(detection.flags.includes('missing_narration'));
    }

    let saved;
    let known: Set<string>;
    try {
      known = await store.knownKeys(profileId, sourceId, candidates.map(candidate => candidate.sourceKey));
      if (deps.signal?.aborted) { report.state = 'disabled'; break; }
      saved = await ledger.saveBatch(profileId, candidates);
    } catch {
      report.state = 'error';
      report.detail = 'Could not save to the local ledger. The same messages will be read again next sync.';
      break;
    }

    if (saved.rejections.some(rejection => rejection.reason.startsWith(SOURCE_UNAVAILABLE))) {
      // Disabled between the check and the commit: do not advance past unsaved rows.
      report.state = 'disabled';
      report.detail = 'Source was turned off during sync.';
      break;
    }

    const rejected = new Set(saved.rejections.map(rejection => rejection.index));
    const seen = new Set<string>();
    let next = 0;
    candidates.forEach((candidate, index) => {
      if (rejected.has(index)) return;
      const id = saved.transactionIds[next++];
      if (!id) return;
      if (!known.has(candidate.sourceKey) && !seen.has(candidate.sourceKey)) {
        report.newTransactionIds.push(id);
        if (missing[index]) report.missingNarrationIds.push(id);
      }
      seen.add(candidate.sourceKey);
    });
    report.added += saved.added;
    report.matched += saved.matched;
    report.review += saved.review;
    report.ledgerRejected += saved.rejected;
    if (saved.rejected) {
      report.state = 'error';
      report.detail = 'Some transactions could not be saved. Retry after resolving the validation error.';
      break;
    }
    if (deps.signal?.aborted) { report.state = 'disabled'; break; }
    if (ledger.recordBalance) {
      // Stated balances feed safe-to-spend. Older readings never replace newer ones; failures are non-fatal.
      for (const balance of balances) await ledger.recordBalance(profileId, balance.accountId, balance.balanceKobo, balance.asOf).catch(() => false);
    }

    try {
      await store.advance(profileId, sourceId, result.nextCursor);
    } catch {
      // Rows are committed; replaying this page next time is idempotent.
      report.state = 'error';
      report.detail = 'Saved new messages but could not record sync progress. Retry to continue.';
      break;
    }
    finished = result.done;
  }

  if (report.state === 'ok' && !finished) report.detail = 'More messages remain and will be read on the next sync.';
  await store.setStatus(profileId, sourceId, report.state, report.detail);
  return report;
}

const running = new Map<string, Promise<CaptureSyncReport>>();

/** Coalesce overlapping triggers (manual sync, incoming SMS, app resume) per source. */
export function runCaptureSyncOnce(deps: CaptureSyncDeps): Promise<CaptureSyncReport> {
  const key = `${deps.profileId}\u0000${deps.sourceId}`;
  const active = running.get(key);
  if (active) return active;
  const next = runCaptureSync(deps).finally(() => running.delete(key));
  running.set(key, next);
  return next;
}
