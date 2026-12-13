export type Direction = 'credit' | 'debit';
export type TransactionStatus = 'posted' | 'pending' | 'failed' | 'reversed';
export type Purpose = 'income' | 'expense' | 'fee' | 'own_transfer' | 'loan' | 'savings' | 'refund' | 'reversal';
export type SourceKind = 'manual' | 'csv' | 'pdf' | 'sms' | 'gmail';

export interface AccountRecord { id: string; name: string; currency: string }

/** Adapter boundary. Unknown values are null; amounts are positive integer kobo. */
export interface TransactionCandidate {
  sourceId: string;
  sourceKey: string;
  accountId: string | null;
  date: string; // YYYY-MM-DD in Africa/Lagos, or an ISO instant with an explicit offset
  direction: Direction | null;
  amountKobo: number;
  currency: string;
  status: TransactionStatus | null;
  reference: string | null;
  narration: string | null;
  gmailAt?: string | null;
  counterparty?: string | null;
  purpose: Purpose | null;
  category: string | null;
}

export interface SaveBatchResult {
  added: number;
  matched: number;
  review: number; // subset of added rows that need review
  rejected: number;
  transactionIds: string[];
  rejections: { index: number; reason: string }[];
}

export interface TransactionRecord {
  id: string;
  accountId: string | null;
  accountName: string | null;
  date: string;
  direction: Direction | null;
  amountKobo: number;
  currency: string;
  status: TransactionStatus | null;
  reference: string | null;
  narration: string | null;
  gmailAt?: string | null;
  counterparty?: string | null;
  purpose: Purpose | null;
  category: string | null;
  needsReview: number;
  userEdited: number;
  deferredUntil: string | null;
  classifiedBy: string | null;
  categoryScore?: number | null;
  editedAt?: string;
}

export interface TransactionPatch {
  narration?: string | null;
  direction?: Direction;
  status?: TransactionStatus;
  purpose?: Purpose;
  category?: string | null;
  accountId?: string | null;
}

export type ReviewReason = 'missing_narration' | 'unknown_direction' | 'unknown_status' | 'unknown_purpose' | 'unknown_account' | 'link_refund' | 'possible_own_transfer';

export interface LinkSuggestion { id: string; kind: 'refund' | 'reversal' | 'own_transfer'; transactionId: string; targetId: string; status: 'suggested' | 'confirmed' | 'rejected' }

export interface ReviewItem { transaction: TransactionRecord; reasons: ReviewReason[]; links: LinkSuggestion[] }

export interface LedgerAPI {
  saveBatch(profileId: string, candidates: readonly TransactionCandidate[]): Promise<SaveBatchResult>;
  listTransactions(profileId: string): Promise<TransactionRecord[]>;
  createAccount(profileId: string, name: string, currency: string): Promise<string>;
  listAccounts(profileId: string): Promise<AccountRecord[]>;
}
