import type { TransactionCandidate } from './types';

export function lagosDate(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

export function normalizeDate(value: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const datePart = value.slice(0, 10);
  if (!normalizeDate(datePart)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? lagosDate(date) : null;
}

/** Parse decimal naira without rounding floating point money. */
export function parseNaira(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const kobo = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(kobo) && kobo > 0 ? kobo : null;
}

export function validateCandidate(value: TransactionCandidate): string | null {
  if (!value || typeof value !== 'object') return 'Invalid record';
  if (typeof value.sourceId !== 'string' || !value.sourceId.trim() || typeof value.sourceKey !== 'string' || !value.sourceKey.trim()) return 'Source and source key are required';
  if (!Number.isSafeInteger(value.amountKobo) || value.amountKobo <= 0) return 'Amount must be positive integer kobo';
  if (typeof value.currency !== 'string' || !/^[A-Z]{3}$/.test(value.currency)) return 'Currency must be a three-letter uppercase code';
  if (typeof value.date !== 'string' || !normalizeDate(value.date)) return 'Invalid date; supply a Lagos date or offset ISO instant';
  if (value.direction !== null && !['credit', 'debit'].includes(value.direction)) return 'Invalid direction';
  if (value.status !== null && !['posted', 'pending', 'failed', 'reversed'].includes(value.status)) return 'Invalid status';
  if (value.purpose !== null && !['income', 'expense', 'fee', 'own_transfer', 'loan', 'savings', 'refund', 'reversal'].includes(value.purpose)) return 'Invalid purpose';
  for (const field of ['accountId', 'reference', 'narration', 'category'] as const) {
    if (value[field] !== null && (typeof value[field] !== 'string' || value[field].length > 2000)) return `Invalid ${field}`;
  }
  return null;
}
