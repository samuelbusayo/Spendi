import type { Direction } from '../domain/types';
import { finishPreview, parseAmountCell, parseDateCell } from './common';
import { extractPdfLines } from './pdfText';
import { ImportError, type ImportPreview, type ParsedRow } from './types';

/**
 * B5 generic statement layout: a row starts with a date, ends with money columns
 * ("Debit Credit Balance" or "Amount Balance"), and may wrap its description onto
 * following lines. Directions come from columns, Dr/Cr markers or the running balance.
 */
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*';
const DATE = new RegExp(String.raw`^\s*(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}[\s\-/]${MONTH}[\s\-/,]*\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?`, 'i');
/** Money needs two decimals so references and IDs are not mistaken for amounts. */
const MONEY = /(?:^|\s)(\(?[-+]?(?:₦|NGN\s?)?\d{1,3}(?:,\d{3})*\.\d{2}\)?(?:\s?(?:DR|CR))?|[-–—](?=\s|$))(?=\s|$)/gi;
const REFERENCE = /\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z]?)[A-Z0-9]{12,}\b/;
const HEADER = /\b(debit|credit|withdrawal|deposit|balance)\b.*\b(debit|credit|balance)\b/i;
const OPENING = /\b(opening balance|balance b\/?f|brought forward|balance at period start)\b/i;
const NOISE = /\b(closing balance|total debits?|total credits?|page \d+ of \d+|statement period|account number|account name)\b/i;

function moneyTokens(text: string): { value: string; index: number }[] {
  return [...text.matchAll(MONEY)].map(match => ({ value: match[1]!, index: match.index! + match[0].indexOf(match[1]!) }));
}

function markerDirection(text: string): Direction | null {
  if (/\b(DR|debit)\b/i.test(text)) return 'debit';
  if (/\b(CR|credit)\b/i.test(text)) return 'credit';
  return null;
}

export function parseStatementLines(lines: readonly string[], options: { defaultCurrency?: string; kind?: ImportPreview['kind'] } = {}): ImportPreview {
  const currency = options.defaultCurrency ?? 'NGN';
  const rows: ParsedRow[] = [];
  const errors: ImportPreview['errors'] = [];
  let opening: number | null = null;
  let current: ParsedRow | null = null;
  lines.forEach((raw, index) => {
    const line = raw.replace(/\s+$/, '');
    const number = index + 1;
    if (HEADER.test(line) && !DATE.test(line)) { current = null; return; }
    if (OPENING.test(line)) {
      const tokens = moneyTokens(line);
      const value = parseAmountCell(tokens[tokens.length - 1]?.value);
      if (value !== null && !Number.isNaN(value)) opening = value;
      current = null; return;
    }
    if (NOISE.test(line)) { current = null; return; }
    const dateMatch = DATE.exec(line);
    if (!dateMatch) {
      // Wrapped description line.
      if (current && !moneyTokens(line).length && line.trim().length < 120) current.narration = `${current.narration ?? ''} ${line.trim()}`.trim();
      return;
    }
    const date = parseDateCell(dateMatch[1]!);
    if (!date) { errors.push({ line: number, reason: 'Unreadable date' }); current = null; return; }
    let rest = line.slice(dateMatch[0].length);
    // Optional value-date column.
    const valueDate = DATE.exec(rest);
    if (valueDate) rest = rest.slice(valueDate[0].length);
    const tokens = moneyTokens(rest);
    if (!tokens.length) { errors.push({ line: number, reason: 'No amount found' }); current = null; return; }
    const description = rest.slice(0, tokens[0]!.index).trim();
    const values = tokens.map(token => /^[-–—]$/.test(token.value) ? null : parseAmountCell(token.value));
    if (values.some(value => value !== null && Number.isNaN(value))) { errors.push({ line: number, reason: 'Unreadable amount' }); current = null; return; }
    let direction: Direction | null = null;
    let amount: number | null = null;
    let balance: number | null = null;
    if (values.length >= 3) {
      const [debit, credit] = values.slice(-3) as (number | null)[];
      balance = values[values.length - 1] ?? null;
      const d = Math.abs(debit ?? 0), c = Math.abs(credit ?? 0);
      if (d && c) { errors.push({ line: number, reason: 'Both debit and credit are filled' }); current = null; return; }
      if (d) { direction = 'debit'; amount = d; } else if (c) { direction = 'credit'; amount = c; }
    } else if (values.length === 2) {
      const first = values[0] ?? null;
      const second = values[1] ?? null;
      // Debit/Credit layouts with one blank cell also land here; the running balance decides direction.
      amount = first === null ? null : Math.abs(first);
      balance = second;
      direction = first !== null && first < 0 ? 'debit' : markerDirection(tokens[0]!.value) ?? markerDirection(description.slice(-6));
    } else {
      amount = values[0] === null || values[0] === undefined ? null : Math.abs(values[0]);
      direction = values[0] !== null && values[0]! < 0 ? 'debit' : markerDirection(tokens[0]!.value);
    }
    if (!amount) { errors.push({ line: number, reason: 'Zero or missing amount' }); current = null; return; }
    const reference = REFERENCE.exec(description)?.[0] ?? null;
    const narration = (reference ? description.replace(reference, ' ') : description).replace(/\s{2,}/g, ' ').trim() || null;
    current = { line: number, date, direction, amountKobo: amount, currency, narration, reference, balanceKobo: balance, balanceVerified: false };
    rows.push(current);
  });
  const warnings: string[] = [];
  if (!rows.length) throw new ImportError('unsupported', 'No transactions found in this statement layout. Export CSV instead.');
  return finishPreview(options.kind ?? 'pdf', rows, errors, opening, warnings);
}

export function parsePdfStatement(bytes: Uint8Array, options: { defaultCurrency?: string } = {}): ImportPreview {
  return parseStatementLines(extractPdfLines(bytes), { ...options, kind: 'pdf' });
}
