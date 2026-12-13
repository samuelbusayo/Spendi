import type { Direction, Purpose, TransactionStatus } from '../domain/types';

/** Capture channels owned by B3 (SMS) and B4 (Gmail). */
export type CaptureChannel = 'sms' | 'gmail';

/**
 * One message as read from a device or mailbox. It lives in memory only:
 * raw bodies are never written to SQLite, preferences or logs.
 */
export interface RawAlert {
  channel: CaptureChannel;
  /** Provider message identifier (Android `_id`, Gmail message id). */
  messageId: string;
  /** SMS sender ID / phone number, or the email `From` header. */
  sender: string;
  /** Email subject. Null or blank for SMS and subjectless mail. */
  subject: string | null;
  /** Plain-text body (HTML already reduced to text by the adapter). */
  body: string;
  /** When the device/mailbox received the message, ISO instant with offset. */
  receivedAt: string;
}

export type RejectReason =
  | 'empty'
  | 'otp'
  | 'promotion'
  | 'account_not_registered'
  | 'untrusted_sender'
  | 'no_amount'
  | 'not_transaction'
  | 'request_only';

export type DetectionFlag =
  | 'missing_narration'
  | 'uncertain_direction'
  | 'uncertain_status'
  | 'unverified_sender'
  | 'date_from_receipt';

export interface DetectedTransaction {
  kind: 'transaction';
  direction: Direction | null;
  status: TransactionStatus | null;
  amountKobo: number;
  currency: string;
  /** Lagos calendar date (YYYY-MM-DD). */
  date: string;
  reference: string | null;
  narration: string | null;
  counterparty?: string | null;
  occurredAt?: string;
  purpose: Purpose | null;
  /** Last four digits of the account, when present in the alert. */
  accountMask: string | null;
  /** Institution label resolved from the trusted sender rule. */
  institution: string | null;
  /** Available/ledger balance after the movement, when the alert states it. */
  balanceKobo: number | null;
  flags: DetectionFlag[];
  /** Names of the deterministic rules that fired. Contains no message text. */
  signals: string[];
}

export interface RejectedMessage {
  kind: 'rejected';
  reason: RejectReason;
  signals: string[];
}

export type Detection = DetectedTransaction | RejectedMessage;

export interface SenderRule {
  /** Institution label shown to the user and used for account names. */
  institution: string;
  /** Exact-ish SMS sender IDs (compared case-insensitively, punctuation ignored). */
  smsSenders: readonly string[];
  /** Email domains or full addresses. `bank.example` also matches `alerts.bank.example`. */
  emailDomains: readonly string[];
}

export interface DetectorOptions {
  senderRules: readonly SenderRule[];
  /** Currency assumed for bare "Amt: 1,000.00" amounts with no currency marker. */
  defaultCurrency: string;
  /**
   * Accept alphanumeric senders not in the rule list when the body is a strong,
   * structured alert. Such rows are saved with an unknown status so they stay
   * visible for review but never affect totals.
   */
  allowUnverifiedSenders: boolean;
}
