import type { Direction } from '../domain/types';

/** One statement row, before it becomes a ledger candidate. Amount is positive kobo. */
export interface ParsedRow {
  line: number;
  date: string;
  direction: Direction | null;
  amountKobo: number;
  currency: string;
  narration: string | null;
  reference: string | null;
  balanceKobo: number | null;
  /** True when the running balance confirms this row. */
  balanceVerified: boolean;
}

export interface ImportPreview {
  kind: 'csv' | 'pdf';
  rows: ParsedRow[];
  errors: { line: number; reason: string }[];
  /** Rows whose running balance does not add up (kept, but worth checking). */
  balanceMismatches: number[];
  /** Identical rows within the file. Kept as separate purchases. */
  repeatedRows: number;
  totals: { creditKobo: number; debitKobo: number; unknownKobo: number };
  dateRange: { from: string; to: string } | null;
  closingBalanceKobo: number | null;
  warnings: string[];
}

export class ImportError extends Error {
  constructor(public code: 'empty' | 'no_header' | 'not_pdf' | 'encrypted' | 'scanned' | 'unsupported' | 'too_large', message: string) { super(message); }
}
