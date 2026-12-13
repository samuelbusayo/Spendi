import type { Direction, Purpose } from '../domain/types';

/**
 * A3 deterministic classification. No AI: user rules first, then a short
 * merchant/keyword list, then direction defaults (debit = expenditure,
 * credit = income). Rows with no narration are never guessed.
 */
export type ClassifiedBy = 'source' | 'user' | 'user_rule' | 'system_rule' | 'default';

export interface CategoryRule {
  pattern: string;
  direction: Direction | 'any';
  purpose: Purpose;
  category: string | null;
}

export interface Classification { purpose: Purpose | null; category: string | null; by: ClassifiedBy }

const NOISE = new Set([
  'pos', 'purchase', 'web', 'trf', 'trx', 'txn', 'transfer', 'to', 'from', 'frm', 'nip', 'ussd', 'card', 'payment', 'pymt',
  'pmt', 'via', 'ref', 'debit', 'credit', 'dr', 'cr', 'alert', 'transaction', 'nibss', 'inst', 'mobile', 'app', 'ng', 'lagos',
  'nga', 'nigeria', 'ltd', 'limited', 'plc', 'the', 'and', 'for', 'of', 'by', 'mb', 'ib', 'online', 'paystack', 'flutterwave',
  'opay', 'palmpay', 'moniepoint', 'kuda', 'outward', 'inward', 'fip', 'neft', 'cip', 'at', 'on', 'in',
]);

/** Lowercase words, punctuation removed. Digits kept so "1xbet" still matches. */
export function normalizeNarration(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

/** Stable merchant key for learning a user correction, e.g. "POS PURCHASE CHOWDECK 0391 LAGOS" → "chowdeck". */
export function merchantKey(narration: string): string | null {
  const words = normalizeNarration(narration).split(' ').filter(word => word.length > 1 && !/\d/.test(word) && !NOISE.has(word));
  return words.length ? words.slice(0, 2).join(' ') : null;
}

function matches(normalized: string, pattern: string): boolean { return ` ${normalized} `.includes(` ${pattern} `); }

function rule(purpose: Purpose, category: string | null, direction: CategoryRule['direction'], patterns: string): CategoryRule[] {
  return patterns.split(',').map(pattern => ({ pattern: pattern.trim(), direction, purpose, category }));
}

export const SYSTEM_RULES: readonly CategoryRule[] = [
  ...rule('fee', 'Bank charges', 'debit', 'sms alert,sms charge,sms charges,alert charge,stamp duty,vat,maintenance fee,card maintenance,account maintenance,commission,transfer fee,nip charge,emtl,electronic money transfer levy,cot,bank charge,bank charges'),
  ...rule('savings', 'Savings', 'any', 'piggyvest,piggybank,cowrywise,risevest,target savings,fixed deposit,savings plan,kuda save,ajo,esusu,save for rent,rent savings'),
  ...rule('loan', 'Loan', 'any', 'fairmoney,carbon,palmcredit,renmoney,aella,lidya,loan repayment,loan disbursement,loan'),
  ...rule('own_transfer', 'Own transfer', 'any', 'own account,self transfer,to self,my account'),
  ...rule('income', 'Salary', 'credit', 'salary,payroll,wages,stipend,monthly pay'),
  ...rule('income', 'Interest', 'credit', 'interest,dividend'),
  ...rule('expense', 'Rent', 'debit', 'rent,house rent,landlord,caution fee,agency fee,agent fee,service charge'),
  ...rule('expense', 'Transport', 'debit', 'uber,bolt,taxify,indrive,lagride,rida,gokada,brt,cowry,danfo,keke,okada,taxi,ride'),
  ...rule('expense', 'Fuel', 'debit', 'fuel,petrol,filling station,nnpc,conoil,ardova,mobil,total energies,totalenergies'),
  ...rule('expense', 'Food', 'debit', 'chicken republic,kfc,dominos,domino,chowdeck,glovo,jumia food,heyfood,restaurant,eatery,cafe,kitchen,suya,mr biggs,sweet sensation,foodco,bukka,coldstone,pizza,shawarma,food'),
  ...rule('expense', 'Data & airtime', 'debit', 'mtn,airtel,glo,9mobile,airtime,data bundle,data plan,data sub,vtu,recharge,spectranet,smile'),
  ...rule('expense', 'Bills', 'debit', 'dstv,gotv,startimes,multichoice,ikedc,ekedc,aedc,phed,ibedc,phcn,electricity,prepaid meter,lawma,water bill,showmax,netflix,spotify,youtube premium'),
  ...rule('expense', 'Shopping', 'debit', 'jumia,konga,shoprite,spar,ebeano,justrite,supermarket,mall,market,temu,aliexpress'),
  ...rule('expense', 'Health', 'debit', 'pharmacy,hospital,clinic,medplus,hmo,lab test'),
  ...rule('expense', 'Education', 'debit', 'school fees,tuition,waec,jamb,udemy,coursera'),
  ...rule('expense', 'Betting', 'debit', 'bet9ja,sportybet,betking,1xbet,nairabet,msport,betway'),
];

const BY_LENGTH = (a: CategoryRule, b: CategoryRule) => b.pattern.length - a.pattern.length;
const SYSTEM_SORTED = [...SYSTEM_RULES].sort(BY_LENGTH);

function find(rules: readonly CategoryRule[], normalized: string, direction: Direction): CategoryRule | undefined {
  return rules.find(rule => (rule.direction === 'any' || rule.direction === direction) && matches(normalized, rule.pattern));
}

/** Purposes that only make sense for one direction. */
export function purposeFits(purpose: Purpose, direction: Direction | null): boolean {
  if (!direction) return true;
  if (direction === 'debit') return purpose !== 'income' && purpose !== 'refund';
  return purpose !== 'expense' && purpose !== 'fee';
}

export function classify(
  input: { narration: string | null; direction: Direction | null; purpose: Purpose | null; category: string | null },
  userRules: readonly CategoryRule[] = [],
): Classification {
  if (input.purpose && input.category) return { purpose: input.purpose, category: input.category, by: 'source' };
  if (input.purpose && input.purpose !== 'expense' && input.purpose !== 'fee' && input.purpose !== 'refund' && input.purpose !== 'reversal') {
    return { purpose: input.purpose, category: null, by: 'source' };
  }
  // Refunds and reversals are decided by the alert wording; only fill a category.
  if (input.purpose === 'refund' || input.purpose === 'reversal') return { purpose: input.purpose, category: input.category ?? 'Refunds', by: 'source' };
  if (!input.narration?.trim() || !input.direction) return { purpose: input.purpose, category: input.category, by: 'source' };
  const normalized = normalizeNarration(input.narration);
  const user = find([...userRules].sort(BY_LENGTH), normalized, input.direction);
  if (user && purposeFits(user.purpose, input.direction)) return { purpose: user.purpose, category: user.category, by: 'user_rule' };
  if (input.purpose === 'fee') return { purpose: 'fee', category: input.category ?? 'Bank charges', by: 'source' };
  const system = find(SYSTEM_SORTED, normalized, input.direction);
  if (system) return { purpose: system.purpose, category: system.category, by: 'system_rule' };
  return input.direction === 'debit'
    ? { purpose: 'expense', category: 'Other', by: 'default' }
    : { purpose: 'income', category: 'Other income', by: 'default' };
}
