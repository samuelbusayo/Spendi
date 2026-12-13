import type { Ledger } from '../db/ledger';
import type { SaveBatchResult, TransactionCandidate } from '../domain/types';
import { sha256Hex } from '../capture/hash';
import { parseCsv } from './csv';
import { parsePdfStatement } from './statement';
import type { ImportPreview, ParsedRow } from './types';

/**
 * B1/B5 import flow: parse → preview (nothing saved) → commit selected rows through
 * saveBatch. Row keys hash content plus the occurrence number, so re-importing the same
 * file matches instead of duplicating while two identical purchases stay separate.
 */
export type ImportFile = { kind: 'csv'; text: string } | { kind: 'pdf'; bytes: Uint8Array };

export function rowKeys(kind: 'csv' | 'pdf', rows: readonly ParsedRow[]): string[] {
  const seen = new Map<string, number>();
  return rows.map(row => {
    const content = [row.date, row.direction ?? '', row.amountKobo, row.currency, row.narration ?? '', row.reference ?? '', row.balanceKobo ?? ''].join('\u0000');
    const occurrence = seen.get(content) ?? 0;
    seen.set(content, occurrence + 1);
    return `${kind}:v1:${sha256Hex(`${content}\u0000${occurrence}`)}`;
  });
}

export class StatementImporter {
  constructor(private ledger: Ledger) {}

  async preview(profileId: string, file: ImportFile, options: { defaultCurrency?: string } = {}): Promise<ImportPreview> {
    const preview = file.kind === 'csv' ? parseCsv(file.text, options) : parsePdfStatement(file.bytes, options);
    return preview;
  }

  /** Save the previewed rows (minus `skipLines`) atomically. Optionally records the closing balance. */
  async commit(profileId: string, preview: ImportPreview, options: { accountId: string | null; skipLines?: readonly number[] }): Promise<SaveBatchResult> {
    const sourceId = await this.ledger.ensureSource(profileId, preview.kind, preview.kind === 'csv' ? 'CSV imports' : 'PDF statements');
    const keys = rowKeys(preview.kind, preview.rows);
    const skip = new Set(options.skipLines ?? []);
    const candidates: TransactionCandidate[] = [];
    preview.rows.forEach((row, index) => {
      if (skip.has(row.line)) return;
      candidates.push({
        sourceId, sourceKey: keys[index]!, accountId: options.accountId, date: row.date, direction: row.direction, amountKobo: row.amountKobo,
        currency: row.currency, status: 'posted', reference: row.reference, narration: row.narration, purpose: null, category: null,
      });
    });
    const result = await this.ledger.saveBatch(profileId, candidates);
    if (!skip.size && options.accountId && preview.closingBalanceKobo !== null && preview.dateRange && !result.rejected) {
      // End of the last statement day in Lagos.
      await this.ledger.recordBalance(profileId, options.accountId, preview.closingBalanceKobo, `${preview.dateRange.to}T23:59:59+01:00`).catch(() => false);
    }
    return result;
  }
}
