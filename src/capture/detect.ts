import type { Direction, Purpose, TransactionStatus } from '../domain/types';
import { findMoney, primaryAmount, type MoneyToken } from './amounts';
import { alertInstant, transactionDate } from './dates';
import { isPhoneSender, matchSender } from './senders';
import { clauses, isSafetyClause, normalizeText } from './text';
import type { Detection, DetectionFlag, DetectorOptions, RawAlert, RejectReason } from './types';

/**
 * Deterministic financial-alert detector shared by the SMS and Gmail adapters.
 *
 * It reads the sender, subject (optional) and body; a subject without "debit" or
 * "credit" — or no subject at all — never prevents detection. Every decision is
 * a named regular-expression rule, so results are reproducible and explainable.
 * No amounts, dates or references are embedded here: all values come from the
 * message text. There is no AI classification.
 */

type Rule = readonly [pattern: RegExp, weight: number, name: string];

const TYPE_LABEL = String.raw`\b(?:type|txn\s*type|trans(?:action)?\s*type|dr\s*/\s*cr|cr\s*/\s*dr)\s*[:=|\-]?\s*`;

const CREDIT_RULES: readonly Rule[] = [
  [new RegExp(`${TYPE_LABEL}(?:cr|credit)\\b`, 'i'), 4, 'credit_label'],
  [/\bcredit\s+alert\b/i, 4, 'credit_alert'],
  [/\bcredited\b/i, 3, 'credited'],
  [/\b(?:sent|paid|transferred)\s+you\b/i, 3, 'paid_you'],
  [/\byou(?:\s+have)?\s+received\b|\breceived\s+(?:a\s+)?(?:payment|transfer|deposit)\b|\breceived\s+from\b/i, 3, 'received'],
  [/\b(?:deposit(?:ed)?|lodge?ment|inflow|incoming\s+transfer)\b/i, 2, 'deposit'],
  [/\bto\s+your\s+(?:account|acct|wallet|a\/c)\b/i, 2, 'into_your_account'],
  [/\btransfer(?:red)?\s+from\b(?!\s+your\b)/i, 2, 'transfer_from'],
  [/\breceived\s+(?:ngn|usd|gbp|eur|₦|£|€|\$|n)\s*\d|\b(?:inward|incoming)\s+(?:nip|payment|transfer)\b/i, 3, 'incoming'],
  [/(?:\d|\b)cr\b/i, 2, 'cr_marker'],
  [/\bcredit\b/i, 1, 'credit_word'],
];

const DEBIT_RULES: readonly Rule[] = [
  [new RegExp(`${TYPE_LABEL}(?:dr|debit)\\b`, 'i'), 4, 'debit_label'],
  [/\bdebit\s+alert\b/i, 4, 'debit_alert'],
  [/\bdebited\b/i, 3, 'debited'],
  [/\byou(?:\s+have)?\s+(?:sent|paid|transferred|spent|withdrawn|withdrew|bought|purchased)\b/i, 3, 'you_sent'],
  // "Your transfer of ₦3,000.00 is successful" (OPay and similar wallets).
  [/\byour\s+(?:transfer|payment|withdrawal|purchase)\s+(?:of|to)\b/i, 3, 'your_transfer'],
  [/\b(?:withdrawal|withdrawn|cash\s?out)\b/i, 2, 'withdrawal'],
  [/\b(?:purchase[sd]?|pos|spent|web\s+payment|card\s+payment|bill\s+payment|airtime|data\s+bundle|subscription)\b/i, 2, 'purchase'],
  [/\b(?:transfer(?:red)?|sent|paid|payment)\b[^\n]{0,40}?\bto\b(?!\s+(?:your|ur)\b)/i, 2, 'to_party'],
  [/\bfrom\s+your\s+(?:account|acct|wallet|a\/c)\b/i, 2, 'out_of_your_account'],
  [/\bcharged\b/i, 2, 'charged'],
  [/\b(?:deducted|outflow|outgoing transfer|outward transfer|outward nip)\b/i, 3, 'outgoing'],
  [/(?:\d|\b)dr\b/i, 2, 'dr_marker'],
  [/\bdebit\b/i, 1, 'debit_word'],
];

const PROMO_RULES: readonly Rule[] = [
  [/\b(?:promo(?:tion)?|offers?|discounts?|deals?|sale|bonus|giveaway|freebies?)\b/i, 1, 'promo_word'],
  [/\b(?:stand\s+a\s+chance|win(?:ners?)?|limited\s+time|hurry|don't\s+miss|apply\s+now|click(?:\s+here)?|sign\s+up|join\s+now|shop\s+now|download\s+(?:the|our)\s+app|t\s?&\s?cs?\s+apply|terms\s+(?:and|&)\s+conditions\s+apply)\b/i, 2, 'promo_call'],
  [/\b(?:get|enjoy|earn|borrow|access|grab)\b[^.\n]{0,30}\b(?:up\s?to|instant|cashback|loans?|interest)\b/i, 2, 'promo_offer'],
  [/\d+\s?%\s?(?:off|discount|cashback|interest|p\.?a\.?)/i, 2, 'promo_percent'],
  [/\bdial\s*\*[\d*#]+/i, 1, 'promo_ussd'],
  [/\bunsubscribe\b/i, 1, 'promo_unsubscribe'],
];

const OTP_PHRASE = /\b(?:otp|one[\s-]?time\s+(?:password|passcode|pin|code)|verification\s+code|security\s+code|auth(?:entication|ori[sz]ation)?\s+code|passcode|login\s+code|confirmation\s+code|access\s+code)\b|\bcode\s*(?:is|:)\s*\d{4,8}\b|\b\d{4,8}\s+is\s+your\b/i;
const OTP_CODE = /(?:^|[^\d,.])\d{4,8}(?![\d,]|\.\d)/;
const REQUEST = /\b(?:payment\s+request|request(?:ed|s|ing)?\s+(?:for|of|to|money)|has\s+requested|is\s+requesting|invoice|is\s+due|due\s+(?:on|date|today|tomorrow|in)|will\s+be\s+(?:debited|charged|deducted|credited)|reminder|to\s+authori[sz]e|authori[sz]e\s+(?:this|the|a)|to\s+approve|approve\s+(?:this|the)|to\s+(?:complete|confirm|proceed)|expires?\s+(?:in|at|on)|valid\s+for|pay\s+(?:now|before)|kindly\s+pay|overdue)\b/i;
const COMPLETION = /\b(?:credited|debited|deducted|received|sent|paid|withdrawn|withdrew|deposited|transferred|purchased|spent|charged|reversed|refunded|successful(?:ly)?|completed|posted|processed|approved)\b/i;
const NON_PAYMENT = /\b(?:loan (?:application|approval|offer|limit)|pre-?approved|credit (?:facility|limit|line)|(?:weekly|monthly|annual) (?:statement|summary|report)|(?:may|will|shall|would|could) (?:soon )?be (?:sent|paid|transferred|charged|deducted|debited|credited)|(?:have|has|was|is) not (?:been )?(?:debited|credited|charged|paid|sent)|(?:sign|log)[ -]?in (?:alert|notification|successful)|scheduled (?:transfer|payment)|(?:transfer|payment) scheduled)\b/i;
const FAILED = /\b(?:failed|unsuccessful|declined|not\s+successful|could\s+not\s+be\s+(?:completed|processed)|was\s+not\s+(?:completed|successful|processed)|insufficient\s+(?:funds|balance)|rejected|cancell?ed)\b/i;
const PENDING = /\b(?:pending|processing|in\s+progress|awaiting|queued|on\s+hold|being\s+processed|in\s+transit)\b/i;
const REVERSAL = /\b(?:revers(?:al|ed)|refund(?:ed)?)\b/i;
const TRANSACTION_NOUN = /\b(?:transfer|trf|payment|purchase|withdrawal|deposit|transaction|txn|trx|pos|atm|debit|credit|remittance|nip|ussd)\b|(?:\d|\b)(?:cr|dr)\b/i;
const FEE_WORDING = /\b(?:fee|fees|charge|charges|commission|levy|stamp\s+duty|maintenance)\b/i;

const ACCOUNT = /\b(?:acct|account|a\/c|ac)(?:\s*(?:no|num|number))?\.?\s*[:#=|\-]?\s*([*xX•.\d][*xX•.\d-]{0,24}\d)/i;
const ACCOUNT_ENDING = /\b(?:account|acct|card)\s+ending\s+(?:in\s+|with\s+)?(\d{2,4})\b/i;
const MASKED_DIGITS = /(?:\*{2,}|[xX]{2,}|•{2,})(\d{3,4})\b/;

const REFERENCE = /\b(?:ref(?:erence)?|txn\s*(?:id|ref|no)|trans(?:action)?\s*(?:id|ref|no|reference|number)|session\s*id|rrn|stan)\b\.?\s*(?:no\.?|number|id|#)?\s*[:#=|\-]?\s*([A-Za-z0-9][A-Za-z0-9/_\-.]{2,79})/i;

/** Labels whose value is a narration. Strict labels may omit the separator. */
const NARRATION_STRICT = /\b(?:desc(?:ription)?|narration|naration|narr|memo|remarks?)\b\s*[:=|\-]?\s*/gi;
const NARRATION_LOOSE = /\b(?:details?|purpose|note|info|narrative)\b\s*[:=|]\s*/gi;
const PARTY_LABEL = /\b(?:beneficiary|recipient|merchant|payee|sender|from|to)(?:\s+name)?\s*[:=|]\s*([^\n|]{2,80})/i;
// "Transfer Details: Name: … Account Number: …" describes the other party, not the user.
const PARTY_SECTION = /\b(?:transfer|beneficiary|recipient|receiver|sender|payee)\s+details?\b/i;
const SECTION_NAME = /\b(transfer|beneficiary|recipient|receiver|sender|payee)\s+details?\b\s*[:=|]?[\s\S]{0,40}?\bname\s*[:=|]\s*([^\n|]{2,80})/i;
const PARTY_PHRASE = /\b(to|from)\s+((?:[A-Z][A-Za-z.'&-]*)(?:\s+[A-Z][A-Za-z.'&-]*){0,5})/;

/** Where a labelled value stops: next label, balance, reference or date. */
const VALUE_STOPS: readonly RegExp[] = [
  /\|/,
  /\b(?:beneficiary|recipient|merchant|payee|sender|narration|description|acct|account|a\/c|amt|amount|date|time|value\s+date|type|channel|location|fee|charges?|vat|status|ref(?:erence)?|txn\s*id|session\s*id|trans(?:action)?\s*(?:id|ref|no))\b\s*(?:no\.?)?\s*[:=#]/i,
  /\b(?:(?:avail(?:able)?|avl|ledger|cleared|closing|book)\s*)?bal(?:ance)?\b\s*[:=]?\s*(?:ngn|₦|usd|\$|£|€|n?\s?-?\d)/i,
  /\bref(?:erence)?\b\s*[:#=]?\s*[A-Za-z0-9/_-]*\d/i,
  /\b(?:at|on)\s+\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/i,
  /\b(?:at|on)\s+\d{1,2}[\s-](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i,
  /\n/,
];
const PARTY_STOP_WORDS = new Set(['ref', 'reference', 'acct', 'account', 'amt', 'amount', 'bal', 'balance', 'avail', 'available', 'date', 'time', 'on', 'at', 'via', 'with', 'was', 'is', 'has', 'have', 'successful', 'successfully', 'desc', 'narration', 'memo', 'fee', 'charges', 'session', 'txn', 'for', 'and', 'ngn', 'usd', 'gbp', 'eur']);
const PARTY_REJECT_FIRST = new Set(['your', 'you', 'the', 'a', 'an', 'acct', 'account', 'ngn', 'usd', 'gbp', 'eur', 'ref', 'date', 'bal', 'avail', 'wallet', 'bank', 'card', 'pos', 'atm', 'web', 'self', 'my', 'our', 'us']);
const GENERIC_NARRATION = /^(?:trf|transfer|nip(?:\s+transfer)?|pos|web|payment|txn|trx|transaction|debit|credit|cr|dr|na|n\/a|nil|null|none|others?|-+|\.+)$/i;

function score(text: string, rules: readonly Rule[], signals: string[]): number {
  let total = 0;
  for (const [pattern, weight, name] of rules) {
    if (pattern.test(text)) { total += weight; signals.push(name); }
  }
  return total;
}

function valueAfter(text: string, start: number, maxLength: number): string {
  const rest = text.slice(start, start + maxLength + 40);
  let end = Math.min(rest.length, maxLength);
  for (const stop of VALUE_STOPS) {
    const match = stop.exec(rest);
    if (match && match.index < end) end = match.index;
  }
  return rest.slice(0, end).replace(/^[\s:;,.\-|=]+|[\s:;,\-|=]+$/g, '').replace(/\.+$/, '').replace(/\s+/g, ' ').trim();
}

function labelledNarration(text: string): { found: boolean; value: string | null } {
  for (const pattern of [NARRATION_STRICT, NARRATION_LOOSE]) {
    pattern.lastIndex = 0;
    const match = pattern.exec(text);
    // A section heading ("Transfer Details:") is not a narration.
    if (match && pattern === NARRATION_LOOSE && PARTY_SECTION.test(text.slice(Math.max(0, match.index - 14), match.index + match[0].length))) continue;
    if (match) {
      const value = valueAfter(text, match.index + match[0].length, 160);
      return { found: true, value: value || null };
    }
  }
  return { found: false, value: null };
}

function counterparty(text: string): string | null {
  const labelled = PARTY_LABEL.exec(text);
  if (labelled) {
    const value = valueAfter(labelled[1]!, 0, 80);
    const word = /^(?:from|sender)/i.test(labelled[0]) ? 'From' : 'To';
    if (value && /[A-Za-z]{2}/.test(value)) return `${word} ${value}`;
  }
  const section = SECTION_NAME.exec(text);
  if (section) {
    const value = valueAfter(section[2]!, 0, 80);
    if (value && /[A-Za-z]{2}/.test(value)) return `${/^sender/i.test(section[1]!) ? 'From' : 'To'} ${value}`;
  }
  const phrase = PARTY_PHRASE.exec(text);
  if (!phrase) return null;
  const words = phrase[2]!.split(/\s+/);
  if (PARTY_REJECT_FIRST.has(words[0]!.toLowerCase().replace(/[^a-z]/g, ''))) return null;
  const kept: string[] = [];
  for (const word of words) {
    if (PARTY_STOP_WORDS.has(word.toLowerCase().replace(/[^a-z]/g, ''))) break;
    kept.push(word);
  }
  const name = kept.join(' ').replace(/[.'&-]+$/, '');
  return /[A-Za-z]{2}/.test(name) ? `${phrase[1]![0]!.toUpperCase()}${phrase[1]!.slice(1).toLowerCase()} ${name}` : null;
}

function usableNarration(value: string | null, reference: string | null): string | null {
  if (!value) return null;
  const text = value.slice(0, 160).trim();
  if (!/[A-Za-z]/.test(text)) return null; // digits/punctuation only
  if (GENERIC_NARRATION.test(text)) return null;
  if (reference && text.toLowerCase() === reference.toLowerCase()) return null;
  if (!/\s/.test(text) && /\d/.test(text) && /^[A-Za-z0-9/_\-.]{8,}$/.test(text)) return null; // bare reference code
  return text;
}

function accountMask(text: string): string | null {
  // Ignore the other party's account number listed under a details section.
  const section = PARTY_SECTION.exec(text);
  if (section) text = text.slice(0, section.index);
  for (const pattern of [ACCOUNT_ENDING, ACCOUNT, MASKED_DIGITS]) {
    const match = pattern.exec(text);
    const digits = match?.[1]?.replace(/\D/g, '') ?? '';
    if (digits.length >= 2) return digits.slice(-4);
  }
  return null;
}

function reference(text: string): string | null {
  const value = REFERENCE.exec(text)?.[1]?.replace(/[.\-/]+$/, '');
  return value && /\d/.test(value) ? value : null;
}

function otpLike(text: string): boolean {
  for (const clause of clauses(text)) {
    if (!OTP_PHRASE.test(clause)) continue;
    // A safety footer ("Never share your OTP") is not an OTP unless it carries a code.
    if (!isSafetyClause(clause) || OTP_CODE.test(clause.replace(/(?:ngn|₦|usd|\$|£|€|n(?=\d))\s?[\d,]+(?:\.\d{1,2})?/gi, ' '))) return true;
  }
  return false;
}

function reject(reason: RejectReason, signals: string[]): Detection {
  return { kind: 'rejected', reason, signals };
}

export function detectAlert(alert: RawAlert, options: DetectorOptions): Detection {
  const signals: string[] = [];
  const rule = matchSender(alert.sender, alert.channel, options.senderRules);
  if (!rule && (!options.allowUnverifiedSenders || alert.channel !== 'sms' || !alert.sender.trim() || isPhoneSender(alert.sender))) {
    return reject('untrusted_sender', signals);
  }
  const subject = alert.subject?.trim() ? normalizeText(alert.subject) : '';
  const body = normalizeText(alert.body ?? '');
  if (!body) return reject('empty', signals);
  const full = subject ? `${body}\n${subject}` : body;
  if (!subject) signals.push('no_subject');

  // Disclaimers are removed for intent checks; OTP detection inspects them separately.
  const clean = clauses(full).filter(clause => !isSafetyClause(clause)).join('\n');
  const otp = otpLike(full);
  const request = REQUEST.test(clean);
  const completion = COMPLETION.test(clean);
  const failed = FAILED.test(clean);
  const pending = PENDING.test(clean);
  if (otp) return reject('otp', [...signals, 'otp_phrase']);
  if (request || NON_PAYMENT.test(clean)) return reject('request_only', [...signals, 'request_wording']);
  if (completion) signals.push('completion_wording');
  const promo = score(clean, PROMO_RULES, signals);
  const promoWords = /\b(?:promo(?:tion)?|offer|giveaway|cashback when|stand to win)\b/i.test(clean);

  const tokens = findMoney(clean, options.defaultCurrency);
  let primary: MoneyToken | null = primaryAmount(tokens);
  let feeOnly = false;
  if (!primary) {
    const fee = tokens.find(token => token.role === 'fee');
    if (fee && FEE_WORDING.test(clean) && completion && !promo) { primary = fee; feeOnly = true; signals.push('fee_only'); }
  }
  const balance = tokens.find(token => token.role === 'balance' && token !== primary) ?? null;
  const mask = accountMask(clean);
  const ref = reference(clean);

  const credit = score(clean, CREDIT_RULES, signals);
  const debit = score(clean, DEBIT_RULES, signals);
  const reversal = REVERSAL.test(clean);
  const explicitDebit = /\bdebited\b/i.test(clean) || new RegExp(`${TYPE_LABEL}(?:dr|debit)\\b`, 'i').test(clean);
  const creditScore = credit + (reversal && !explicitDebit ? 3 : 0);
  const hasMovement = TRANSACTION_NOUN.test(clean) || credit > 0 || debit > 0 || reversal || feeOnly;
  const structured = hasMovement && (balance !== null || (mask !== null && (ref !== null || credit > 0 || debit > 0))
    || /\b(?:debit|credit) alert\b/i.test(clean) || signals.includes('credit_label') || signals.includes('debit_label'));
  const completed = completion || structured;
  if (structured) signals.push('structured_alert');
  // Marketing footers (unsubscribe, "click here", "download our app") sit under real receipts. A
  // completed, structured movement with a clear direction survives them; offer/promo wording never does.
  const receipt = structured && completion && !pending && !failed && Math.max(credit, debit) >= 3;
  if (promoWords || (promo >= 2 && !receipt)) return reject('promotion', signals);

  if (!primary) return reject('no_amount', signals);
  if (!hasMovement || (!completed && !failed && !pending && !ref)) return reject('not_transaction', signals);

  let direction: Direction | null = null;
  if (creditScore > 0 && debit === 0) direction = 'credit';
  else if (debit > 0 && creditScore === 0) direction = 'debit';
  else if (creditScore >= debit + 2) direction = 'credit';
  else if (debit >= creditScore + 2) direction = 'debit';
  else {
    // A strong phrase ("your transfer of", "you sent", "credited") outweighs stray weak words
    // from the other side, such as "deposit" or "credit" in a marketing footer.
    const strong = (rules: readonly Rule[]) => rules.some(([pattern, weight]) => weight >= 3 && pattern.test(clean));
    const strongCredit = strong(CREDIT_RULES) || (reversal && !explicitDebit);
    const strongDebit = strong(DEBIT_RULES);
    if (strongDebit && !strongCredit) direction = 'debit';
    else if (strongCredit && !strongDebit) direction = 'credit';
  }
  if (feeOnly && direction === null) direction = 'debit';

  const flags: DetectionFlag[] = [];
  let unverified = false;
  if (!rule) {
    const strong = completed && direction !== null && (mask !== null || balance !== null || ref !== null);
    if (!strong) return reject('untrusted_sender', signals);
    unverified = true;
    flags.push('unverified_sender');
  } else {
    signals.push('trusted_sender');
  }

  let status: TransactionStatus | null = failed ? 'failed' : pending ? 'pending' : completed ? 'posted' : null;
  if (unverified) status = null; // visible for review, never counted until confirmed
  else if (status === null) flags.push('uncertain_status');
  if (direction === null) flags.push('uncertain_direction');

  const purpose: Purpose | null = reversal ? (/\brefund/i.test(clean) ? 'refund' : 'reversal') : feeOnly ? 'fee' : null;
  const content = clauses(body).filter(clause => !isSafetyClause(clause)).join('\n');
  const labelled = labelledNarration(content);
  const party = usableNarration(counterparty(content),ref);
  const gmail = alert.channel==='gmail';
  const description = usableNarration(labelled.found ? labelled.value : gmail ? null : party, ref);
  const narration = gmail && description && /^(?:(?:nip|trf|transfer|payment)\s+)*(?:to|from)\s+/i.test(description) && party
    ? null : description;
  if (labelled.found) signals.push(labelled.value ? 'narration_label' : 'narration_label_empty');
  if (!narration) flags.push('missing_narration');

  const when = transactionDate(clean, alert.receivedAt);
  if (when.fromReceipt) flags.push('date_from_receipt');

  return {
    kind: 'transaction',
    direction,
    status,
    amountKobo: primary.kobo,
    currency: primary.currency,
    date: when.date,
    ...(gmail?{counterparty:party,occurredAt:alertInstant(clean,when.date,alert.receivedAt)}:{}),
    reference: ref,
    narration,
    purpose,
    accountMask: mask,
    institution: rule?.institution ?? null,
    balanceKobo: balance && balance.currency === primary.currency ? balance.kobo : null,
    flags,
    signals,
  };
}
