import { findDates } from '../capture/dates';
import { addDays } from '../engine/dates';
import type { ImportPreview, ParsedRow } from './types';

/** Signed kobo from a statement cell: "₦1,234.50", "(500.00)", "-500", "1,000.00 DR". Null when blank. */
export function parseAmountCell(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  let text = raw.trim();
  if (!text || /^[-–—]$/.test(text) || /^n\/?a$/i.test(text)) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(text)) { sign = -1; text = text.slice(1, -1); }
  if (/\b(dr|debit)\.?$/i.test(text)) { sign = -1; text = text.replace(/\b(dr|debit)\.?$/i, ''); }
  text = text.replace(/\b(cr|credit)\.?$/i, '');
  text = text.replace(/^(ngn|₦|n(?=[\d\s]))/i, '').replace(/(ngn)$/i, '').trim();
  if (text.startsWith('-')) { sign = -sign; text = text.slice(1); }
  else if (text.startsWith('+')) text = text.slice(1);
  text = text.replace(/[,\s]/g, '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return Number.NaN;
  const kobo = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(kobo) ? sign * kobo : Number.NaN;
}

/** Statement date cell → YYYY-MM-DD. Day-first numeric dates (Nigerian banks), Excel serials, ISO. */
export function parseDateCell(raw: string): string | null {
  const text = raw.trim();
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const serial = Math.floor(Number(text));
    if (serial > 30000 && serial < 80000) return addDays('1899-12-30', serial);
  }
  const iso = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})/.exec(text);
  const normalised = iso ? `${iso[1]}-${iso[2]!.padStart(2, '0')}-${iso[3]!.padStart(2, '0')}` : text;
  return findDates(normalised)[0] ?? null;
}

/**
 * Put rows in date order, use running balances to fill unknown directions and
 * verify each row. Newest-first statements are reversed before checking.
 */
export function reconcileBalances(rows: ParsedRow[], openingKobo: number | null): { rows: ParsedRow[]; mismatches: number[] } {
  const descending = rows.length > 1 && rows[0]!.date > rows[rows.length - 1]!.date;
  const ordered = descending ? [...rows].reverse() : [...rows];
  const mismatches: number[] = [];
  let previous = openingKobo;
  for (const row of ordered) {
    if (row.balanceKobo === null) { previous = null; continue; }
    if (previous !== null) {
      const diff = row.balanceKobo - previous;
      if (!row.direction && Math.abs(diff) === row.amountKobo) row.direction = diff > 0 ? 'credit' : 'debit';
      const expected = row.direction === 'credit' ? previous + row.amountKobo : row.direction === 'debit' ? previous - row.amountKobo : null;
      row.balanceVerified = expected === row.balanceKobo;
      if (expected !== null && !row.balanceVerified) mismatches.push(row.line);
    }
    previous = row.balanceKobo;
  }
  return { rows: descending ? ordered.reverse() : ordered, mismatches };
}

export function finishPreview(kind: ImportPreview['kind'], rows: ParsedRow[], errors: ImportPreview['errors'], openingKobo: number | null, warnings: string[]): ImportPreview {
  const { rows: checked, mismatches } = reconcileBalances(rows, openingKobo);
  const seen = new Map<string, number>();
  let repeated = 0;
  const totals = { creditKobo: 0, debitKobo: 0, unknownKobo: 0 };
  for (const row of checked) {
    const key = `${row.date}|${row.direction}|${row.amountKobo}|${row.narration}|${row.reference}|${row.balanceKobo}`;
    const count = seen.get(key) ?? 0;
    if (count) repeated++;
    seen.set(key, count + 1);
    if (row.direction === 'credit') totals.creditKobo += row.amountKobo;
    else if (row.direction === 'debit') totals.debitKobo += row.amountKobo;
    else totals.unknownKobo += row.amountKobo;
  }
  const dates = checked.map(row => row.date).sort();
  const chronological = checked.length > 1 && checked[0]!.date > checked[checked.length - 1]!.date ? [...checked].reverse() : checked;
  const closing = [...chronological].reverse().find(row => row.balanceKobo !== null)?.balanceKobo ?? null;
  if (mismatches.length) warnings.push(`${mismatches.length} row${mismatches.length === 1 ? '' : 's'} do not match the running balance. Check them before saving.`);
  if (totals.unknownKobo) warnings.push('Some rows have no clear debit/credit. They will be saved for review.');
  return {
    kind, rows: checked, errors, balanceMismatches: mismatches, repeatedRows: repeated, totals,
    dateRange: dates.length ? { from: dates[0]!, to: dates[dates.length - 1]! } : null, closingBalanceKobo: closing, warnings,
  };
}
