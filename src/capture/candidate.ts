import type { TransactionCandidate } from '../domain/types';
import { sha256Hex } from './hash';
import type { DetectedTransaction, RawAlert } from './types';

/**
 * Stable, content-free source key.
 * - Gmail message IDs are permanent per mailbox, so the ID is the key.
 * - Android `_id` values can be renumbered by backup/restore, so SMS keys hash
 *   the sender, receipt instant and body. The hash keeps the body out of storage.
 */
export function sourceKeyFor(alert: RawAlert): string {
  if (alert.channel === 'gmail') return `gmail:${alert.messageId}`;
  const sender = alert.sender.trim().toLowerCase();
  return `sms:v1:${sha256Hex(`${sender}\u0000${alert.receivedAt}\u0000${alert.body}`)}`;
}

export interface AccountHint {
  institution: string | null;
  accountMask: string | null;
  currency: string;
}

/** Maps an alert's institution/mask to a ledger account in the profile, or null. */
export type AccountResolver = (hint: AccountHint) => Promise<string | null>;

/** The shared adapter record. Category is left for A3 rules; unknowns are null. */
export function toCandidate(alert: RawAlert, detection: DetectedTransaction, sourceId: string, accountId: string | null): TransactionCandidate {
  return {
    sourceId,
    sourceKey: sourceKeyFor(alert),
    accountId,
    date: detection.date,
    direction: detection.direction,
    amountKobo: detection.amountKobo,
    currency: detection.currency,
    status: detection.status,
    reference: detection.reference,
    narration: detection.narration,
    ...(alert.channel==='gmail'?{gmailAt:detection.occurredAt??alert.receivedAt,counterparty:detection.counterparty??null}:{}),
    purpose: detection.purpose,
    category: null,
  };
}

/** Account label derived from the alert, never from sample data: "GTBank ••1234". */
export function accountLabel(hint: AccountHint): string | null {
  // The sender alone cannot distinguish multiple accounts at one bank.
  if (!hint.institution || !hint.accountMask) return null;
  return `${hint.institution} ••${hint.accountMask}`;
}

/** Default resolver: find-or-create a profile account named from the alert. */
export function ledgerAccountResolver(
  ledger: { createAccount(profileId: string, name: string, currency: string): Promise<string> },
  profileId: string,
): AccountResolver {
  const cache = new Map<string, Promise<string>>();
  return async hint => {
    const name = accountLabel(hint);
    if (!name) return null;
    const key = `${name}\u0000${hint.currency}`;
    let pending = cache.get(key);
    if (!pending) {
      pending = ledger.createAccount(profileId, name, hint.currency);
      cache.set(key, pending);
      pending.catch(() => cache.delete(key));
    }
    return pending;
  };
}
