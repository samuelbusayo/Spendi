import type { Direction } from '../domain/types';
import { finishPreview, parseAmountCell, parseDateCell } from './common';
import { ImportError, type ImportPreview, type ParsedRow } from './types';

/** B1 CSV import: header detection, debit/credit or signed amounts, running-balance checks. */
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 20_000;

type Column = 'date' | 'valueDate' | 'narration' | 'amount' | 'debit' | 'credit' | 'type' | 'reference' | 'balance' | 'currency';
const ALIASES: Record<Column, string[]> = {
  date: ['date', 'transaction date', 'trans date', 'txn date', 'tran date', 'posting date', 'posted date', 'booking date', 'trans. date'],
  valueDate: ['value date', 'val date', 'effective date'],
  narration: ['description', 'narration', 'details', 'remarks', 'memo', 'particulars', 'transaction details', 'narrative', 'transaction description'],
  amount: ['amount', 'transaction amount', 'amt', 'amount (ngn)', 'amount(ngn)'],
  debit: ['debit', 'debits', 'withdrawal', 'withdrawals', 'money out', 'dr', 'debit amount', 'paid out', 'debit (ngn)', 'debit(ngn)', 'outflow'],
  credit: ['credit', 'credits', 'deposit', 'deposits', 'money in', 'cr', 'credit amount', 'paid in', 'credit (ngn)', 'credit(ngn)', 'inflow'],
  type: ['type', 'dr/cr', 'cr/dr', 'transaction type', 'direction', 'debit/credit'],
  reference: ['reference', 'ref', 'ref no', 'ref. no', 'reference number', 'reference no', 'transaction id', 'session id', 'transaction reference', 'trans ref'],
  balance: ['balance', 'running balance', 'closing balance', 'available balance', 'balance (ngn)', 'balance(ngn)', 'bal'],
  currency: ['currency', 'ccy'],
};

/** RFC 4180 parsing with quoted fields, embedded newlines and doubled quotes. */
export function parseCsvRecords(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.trim() === '') { quoted = true; field = ''; }
    else if (char === delimiter) { record.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      record.push(field); records.push(record); record = []; field = '';
    } else field += char;
  }
  if (field !== '' || record.length) { record.push(field); records.push(record); }
  return records.filter(row => row.some(cell => cell.trim() !== ''));
}

function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 20).join('\n');
  const score = (d: string) => sample.split('\n').map(line => line.split(d).length - 1).filter(n => n > 0).length;
  return [',', ';', '\t', '|'].sort((a, b) => score(b) - score(a))[0]!;
}

function normaliseHeader(cell: string): string { return cell.toLowerCase().replace(/[_*]/g, ' ').replace(/\s+/g, ' ').trim(); }

function mapHeader(cells: string[]): Partial<Record<Column, number>> {
  const map: Partial<Record<Column, number>> = {};
  cells.forEach((cell, index) => {
    const name = normaliseHeader(cell);
    for (const column of Object.keys(ALIASES) as Column[]) {
      if (map[column] === undefined && ALIASES[column].includes(name)) { map[column] = index; return; }
    }
  });
  // Some banks only have "value date".
  if (map.date === undefined && map.valueDate !== undefined) map.date = map.valueDate;
  return map;
}

function directionFromType(value: string | undefined): Direction | null {
  const text = (value ?? '').trim().toLowerCase();
  if (/^(dr|d|debit|withdrawal|out|outflow|purchase|payment)$/.test(text)) return 'debit';
  if (/^(cr|c|credit|deposit|in|inflow)$/.test(text)) return 'credit';
  return null;
}

export function parseCsv(input: string, options: { defaultCurrency?: string } = {}): ImportPreview {
  if (input.length > MAX_BYTES) throw new ImportError('too_large', 'This file is larger than 5 MB. Export a shorter date range.');
  const text = input.replace(/^﻿/, '');
  if (!text.trim()) throw new ImportError('empty', 'The file is empty.');
  const records = parseCsvRecords(text, detectDelimiter(text));
  // Bank exports often start with account details; look for the header in the first 30 rows.
  let headerIndex = -1;
  let map: Partial<Record<Column, number>> = {};
  for (let i = 0; i < Math.min(30, records.length); i++) {
    const candidate = mapHeader(records[i]!);
    if (candidate.date !== undefined && (candidate.amount !== undefined || candidate.debit !== undefined || candidate.credit !== undefined)) { headerIndex = i; map = candidate; break; }
  }
  if (headerIndex < 0) throw new ImportError('no_header', 'Could not find Date and Amount (or Debit/Credit) columns.');
  if (records.length - headerIndex - 1 > MAX_ROWS) throw new ImportError('too_large', `More than ${MAX_ROWS} rows. Export a shorter date range.`);

  const rows: ParsedRow[] = [];
  const errors: ImportPreview['errors'] = [];
  let opening: number | null = null;
  let signed = false;
  const fallbackCurrency = options.defaultCurrency ?? 'NGN';
  for (let i = headerIndex + 1; i < records.length; i++) {
    const cells = records[i]!;
    const line = i + 1;
    const cell = (column: Column) => (map[column] === undefined ? undefined : cells[map[column]!]);
    const narration = cell('narration')?.trim() || null;
    if (/^(opening|balance b\/?f|brought forward)/i.test(narration ?? '') || /opening balance/i.test(cells.join(' '))) {
      const balance = parseAmountCell(cell('balance'));
      if (balance !== null && !Number.isNaN(balance)) opening = balance;
      continue;
    }
    if (/^(closing balance|total|totals)\b/i.test((narration ?? cells[0] ?? '').trim())) continue;
    const date = parseDateCell(cell('date') ?? '');
    if (!date) { errors.push({ line, reason: 'Unreadable date' }); continue; }
    const debit = parseAmountCell(cell('debit'));
    const credit = parseAmountCell(cell('credit'));
    const amount = parseAmountCell(cell('amount'));
    if ([debit, credit, amount].some(value => Number.isNaN(value))) { errors.push({ line, reason: 'Unreadable amount' }); continue; }
    let direction: Direction | null = null;
    let kobo = 0;
    const debitValue = Math.abs(debit ?? 0);
    const creditValue = Math.abs(credit ?? 0);
    if (debitValue && creditValue) { errors.push({ line, reason: 'Both debit and credit are filled' }); continue; }
    if (debitValue) { direction = 'debit'; kobo = debitValue; }
    else if (creditValue) { direction = 'credit'; kobo = creditValue; }
    else if (amount) {
      kobo = Math.abs(amount);
      direction = directionFromType(cell('type')) ?? (amount < 0 ? 'debit' : null);
      if (amount < 0) signed = true;
    }
    if (!kobo) { errors.push({ line, reason: 'Zero or missing amount' }); continue; }
    const balance = parseAmountCell(cell('balance'));
    const currency = (cell('currency')?.trim().toUpperCase() || fallbackCurrency);
    if (!/^[A-Z]{3}$/.test(currency)) { errors.push({ line, reason: 'Unknown currency' }); continue; }
    rows.push({ line, date, direction, amountKobo: kobo, currency, narration, reference: cell('reference')?.trim() || null,
      balanceKobo: balance === null || Number.isNaN(balance) ? null : balance, balanceVerified: false });
  }
  // Signed single-amount files: once any row is negative, unsigned rows are credits.
  if (signed && map.type === undefined) for (const row of rows) if (!row.direction) row.direction = 'credit';
  const warnings: string[] = [];
  if (new Set(rows.map(row => row.currency)).size > 1) warnings.push('This file mixes currencies. Each stays separate.');
  return finishPreview('csv', rows, errors, opening, warnings);
}
