import { parseNaira } from '../domain/validation';

export type AmountRole = 'amount' | 'balance' | 'fee' | 'limit' | 'plain';

export interface MoneyToken {
  kobo: number;
  currency: string;
  role: AmountRole;
  index: number;
  end: number;
  /** True when no currency marker was present and the default was assumed. */
  assumedCurrency: boolean;
}

const CURRENCY_CODES: Record<string, string> = {
  ngn: 'NGN', '₦': 'NGN', n: 'NGN', naira: 'NGN',
  usd: 'USD', 'us$': 'USD', $: 'USD', dollars: 'USD',
  gbp: 'GBP', '£': 'GBP', eur: 'EUR', '€': 'EUR',
  ghs: 'GHS', kes: 'KES', zar: 'ZAR',
};

const NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`;
const PREFIX = String.raw`(?:NGN|USD|US\$|GBP|EUR|GHS|KES|ZAR|₦|\$|£|€|N(?=\s?\d))`;
const SUFFIX = String.raw`(?:NGN|USD|GBP|EUR|GHS|KES|ZAR|naira|dollars)`;
/** Currency before the number ("NGN 1,000.00", "₦1,000", "N1,000"). */
const PREFIXED = new RegExp(String.raw`(^|[^A-Za-z0-9])(${PREFIX})\s?(${NUMBER})(?![\d,]*\d)(?!\.\d)`, 'gi');
/** Currency after the number ("1,000.00 NGN", "1000 naira"). */
const SUFFIXED = new RegExp(String.raw`(^|[^A-Za-z0-9.,])(${NUMBER})\s?(${SUFFIX})\b`, 'gi');
/** A bare number directly after an amount label ("Amt: 1,000.00"). */
const LABELLED = new RegExp(String.raw`\b(?:amt|amount|value|sum)\b\s*(?:of|is)?\s*[:=|\-]?\s*(${NUMBER})(?![\d,]*\d|\.\d|\s?(?:%|percent))`, 'gi');

const ROLE_BEFORE: [AmountRole, RegExp][] = [
  ['balance', /\b(?:bal|balance|avail(?:able)?|avl|ledger|closing|opening|book|clr|cleared)\b[^0-9]{0,14}$/i],
  ['fee', /\b(?:fee|fees|charge|charges|vat|commission|levy|stamp duty|tax)\b[^0-9a-z]{0,6}(?:of|is|:)?[^0-9a-z]{0,4}$/i],
  ['limit', /\b(?:limit|up to|upto|max(?:imum)?|min(?:imum)?|as low as|from as little as)\b[^0-9]{0,8}$/i],
  ['amount', /\b(?:amt|amount|value|sum|total)\b[^0-9a-z]{0,6}(?:of|is)?[^0-9a-z]{0,4}$/i],
];

function roleFor(text: string, index: number): AmountRole {
  const before = text.slice(Math.max(0, index - 28), index);
  for (const [role, pattern] of ROLE_BEFORE) if (pattern.test(before)) return role;
  return 'plain';
}

function toKobo(number: string): number | null {
  return parseNaira(number.replace(/,/g, ''));
}

/** Every money amount in the text, in reading order, with its contextual role. */
export function findMoney(text: string, defaultCurrency: string): MoneyToken[] {
  const tokens: MoneyToken[] = [];
  const taken: [number, number][] = [];
  const overlaps = (start: number, end: number) => taken.some(([a, b]) => start < b && end > a);
  const push = (token: MoneyToken) => {
    if (overlaps(token.index, token.end)) return;
    taken.push([token.index, token.end]);
    tokens.push(token);
  };

  for (const match of text.matchAll(PREFIXED)) {
    const index = match.index! + match[1]!.length;
    const kobo = toKobo(match[3]!);
    // A lone lowercase "n" is a word fragment, not the naira sign.
    const currency = match[2] === 'n' ? undefined : CURRENCY_CODES[match[2]!.toLowerCase()];
    if (kobo !== null && currency) push({ kobo, currency, role: roleFor(text, index), index, end: match.index! + match[0].length, assumedCurrency: false });
  }
  for (const match of text.matchAll(SUFFIXED)) {
    const index = match.index! + match[1]!.length;
    const kobo = toKobo(match[2]!);
    const currency = CURRENCY_CODES[match[3]!.toLowerCase()];
    if (kobo !== null && currency) push({ kobo, currency, role: roleFor(text, index), index, end: match.index! + match[0].length, assumedCurrency: false });
  }
  for (const match of text.matchAll(LABELLED)) {
    const end = match.index! + match[0].length;
    const index = end - match[1]!.length;
    const kobo = toKobo(match[1]!);
    if (kobo !== null) push({ kobo, currency: defaultCurrency, role: 'amount', index, end, assumedCurrency: true });
  }
  return tokens.sort((a, b) => a.index - b.index);
}

/**
 * The movement amount: an explicitly labelled amount first, then the first
 * unlabelled amount. Balances, limits and fees are never the movement unless the
 * alert is a fee-only charge (handled by the caller via `role === 'fee'`).
 */
export function primaryAmount(tokens: readonly MoneyToken[]): MoneyToken | null {
  return tokens.find(token => token.role === 'amount')
    ?? tokens.find(token => token.role === 'plain')
    ?? null;
}
