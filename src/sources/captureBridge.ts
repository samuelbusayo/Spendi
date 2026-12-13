import type { LedgerDatabase } from '../db/connection';
import type { LedgerAPI } from '../domain/types';
import { ledgerAccountResolver, type AccountResolver } from '../capture/candidate';
import { CaptureSourceStore } from '../capture/sourceStore';
import { runCaptureSyncOnce, type CaptureReader, type CaptureSyncReport } from '../capture/sync';
import type { CaptureChannel, DetectorOptions } from '../capture/types';
import type { AccessState, AdapterSyncReport, IngestionAdapter } from './types';

export interface CaptureAccess {
  /** Null when supported; otherwise a user-facing reason (e.g. Expo Go lacks the native SMS module). */
  unsupportedReason(): string | null;
  check(): Promise<AccessState>;
  request(): Promise<AccessState>;
  revoke(): Promise<void>;
}

export interface CaptureAdapterOptions {
  channel: CaptureChannel;
  /** Label simulated readers so their events are never mistaken for live data. */
  simulated?: boolean;
  access: CaptureAccess;
  /** Built per run so readers can pick up fresh tokens. */
  reader: (profileId: string, signal: AbortSignal, detector: DetectorOptions) => CaptureReader;
  detector: DetectorOptions;
  accountScope?: () => Promise<{rules: NonNullable<DetectorOptions['senderRules']>; resolveAccount:AccountResolver}>;
  db: LedgerDatabase;
  ledger: Pick<LedgerAPI, 'saveBatch'> & { createAccount(profileId: string, name: string, currency: string): Promise<string>; recordBalance?(profileId: string, accountId: string, balanceKobo: number, asOf: string): Promise<boolean> };
  newId: () => string;
  maxPages?: number;
}

export function toAdapterReport(report: CaptureSyncReport): AdapterSyncReport {
  const ignored = Object.values(report.ignored).reduce((sum, n) => sum + (n ?? 0), 0);
  const state = report.state === 'idle' || report.state === 'syncing' ? 'ok' : report.state;
  return {
    state, detail: report.detail, added: report.added, matched: report.matched, review: report.review,
    rejected: report.ledgerRejected, ignored, newTransactionIds: report.newTransactionIds, missingNarrationIds: report.missingNarrationIds,
  };
}

/**
 * Wraps B's capture engine (`runCaptureSync`: read → detect → saveBatch →
 * advance cursor after commit) as a C6 `IngestionAdapter`. The engine stops
 * when the source row is disabled, which is how disconnect and revocation
 * halt reads mid-run.
 */
export function captureAdapter(options: CaptureAdapterOptions): IngestionAdapter {
  const store = new CaptureSourceStore(options.db, options.newId);
  return {
    kind: options.channel,
    simulated: options.simulated ?? false,
    unsupportedReason: () => options.access.unsupportedReason(),
    checkAccess: () => options.access.check(),
    requestAccess: () => options.access.request(),
    revokeAccess: () => options.access.revoke(),
    async sync({ profileId, sourceId, signal }) {
      const scope = await options.accountScope?.();
      const detector = scope ? {...options.detector, senderRules:scope.rules} : options.detector;
      const reader = options.reader(profileId, signal, detector);
      const report = await runCaptureSyncOnce({
        ledger: options.ledger, store, profileId, sourceId,
        reader, signal, detector, requireRegisteredAccount: !!scope,
        resolveAccount: scope?.resolveAccount ?? ledgerAccountResolver(options.ledger, profileId),
        maxPages: options.maxPages,
      });
      return toAdapterReport(report);
    },
  };
}
