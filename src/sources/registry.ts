import type { AccessState, AdapterSyncReport, ConnectableSourceKind, IngestionAdapter } from './types';

/** Unsupported builds never ask for permission. */
export function unavailableAdapter(kind: ConnectableSourceKind, reason?: string): IngestionAdapter {
  const message = reason ?? (kind === 'sms'
    ? 'SMS alert reading is not included in this build yet.'
    : 'Gmail alert reading is not included in this build yet.');
  return {
    kind,
    simulated: false,
    unsupportedReason: () => message,
    checkAccess: async (): Promise<AccessState> => 'unavailable',
    requestAccess: async (): Promise<AccessState> => 'unavailable',
    revokeAccess: async () => undefined,
    sync: async (): Promise<AdapterSyncReport> => ({
      state: 'unavailable', detail: message, added: 0, matched: 0, review: 0, rejected: 0, ignored: 0, newTransactionIds: [], missingNarrationIds: [],
    }),
  };
}

export const CONNECTABLE_SOURCES: readonly ConnectableSourceKind[] = ['sms', 'gmail'];
