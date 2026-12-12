import type { TransactionRecord } from './types';

export function money(kobo: number | bigint, currency: string): string {
  const amount = BigInt(kobo);
  const absolute = amount < 0n ? -amount : amount;
  return `${amount < 0n ? '-' : ''}${currency} ${(absolute / 100n).toLocaleString('en-NG')}.${(absolute % 100n).toString().padStart(2, '0')}`;
}

/** Ledger activity only. Spending classification and balances belong to A3–A6. */
export function activityByCurrency(rows: readonly TransactionRecord[]) {
  const groups = new Map<string, { currency: string; credit: bigint; debit: bigint }>();
  for (const row of rows) {
    if (row.status !== 'posted' || !row.direction) continue;
    const group = groups.get(row.currency) ?? { currency: row.currency, credit: 0n, debit: 0n };
    group[row.direction] += BigInt(row.amountKobo);
    groups.set(row.currency, group);
  }
  return [...groups.values()];
}
