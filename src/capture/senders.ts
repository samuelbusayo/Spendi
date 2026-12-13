import type { CaptureChannel, SenderRule } from './types';

/**
 * Starter list of Nigerian bank and wallet alert senders. It decides which
 * senders are trusted and which Gmail senders are fetched; it never decides
 * amounts or classifications. Verify IDs against real device alerts:
 * institutions change sender IDs and alert domains without notice.
 */
export const DEFAULT_SENDER_RULES: readonly SenderRule[] = [
  { institution: 'GTBank', smsSenders: ['GTBank', 'GTB', 'GTWORLD'], emailDomains: ['gtbank.com'] },
  { institution: 'Access Bank', smsSenders: ['AccessBank', 'Access'], emailDomains: ['accessbankplc.com'] },
  { institution: 'Zenith Bank', smsSenders: ['ZENITHBANK', 'Zenith'], emailDomains: ['zenithbank.com'] },
  { institution: 'UBA', smsSenders: ['UBA'], emailDomains: ['ubagroup.com'] },
  { institution: 'First Bank', smsSenders: ['FirstBank', 'FBN'], emailDomains: ['firstbanknigeria.com'] },
  { institution: 'Fidelity Bank', smsSenders: ['FidelityBk', 'Fidelity'], emailDomains: ['fidelitybank.ng'] },
  { institution: 'Stanbic IBTC', smsSenders: ['StanbicIBTC', 'Stanbic'], emailDomains: ['stanbicibtc.com'] },
  { institution: 'Sterling Bank', smsSenders: ['Sterling'], emailDomains: ['sterling.ng'] },
  { institution: 'FCMB', smsSenders: ['FCMB'], emailDomains: ['fcmb.com'] },
  { institution: 'Union Bank', smsSenders: ['UnionBank'], emailDomains: ['unionbankng.com'] },
  { institution: 'Ecobank', smsSenders: ['Ecobank'], emailDomains: ['ecobank.com'] },
  { institution: 'Wema Bank', smsSenders: ['WEMA', 'ALAT'], emailDomains: ['wemabank.com', 'alat.ng'] },
  { institution: 'Polaris Bank', smsSenders: ['PolarisBnk', 'Polaris'], emailDomains: ['polarisbanklimited.com'] },
  { institution: 'Providus Bank', smsSenders: ['Providus'], emailDomains: ['providusbank.com'] },
  { institution: 'Keystone Bank', smsSenders: ['Keystone'], emailDomains: ['keystonebankng.com'] },
  { institution: 'Kuda', smsSenders: ['Kuda'], emailDomains: ['kuda.com'] },
  { institution: 'OPay', smsSenders: ['OPay'], emailDomains: ['opay-nigeria.com', 'opay-inc.com', 'opayweb.com'] },
  { institution: 'PalmPay', smsSenders: ['PalmPay'], emailDomains: ['palmpay.com'] },
  { institution: 'Moniepoint', smsSenders: ['Moniepoint'], emailDomains: ['moniepoint.com'] },
];

export const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The bare address from an RFC 5322 `From` header. */
export function emailAddress(from: string): string | null {
  const address = /^[^<>]*<\s*([^<>\s]+)\s*>$/.exec(from.trim())?.[1] ?? from.trim();
  return /^[^\s<>"',;@]+@[a-z0-9.-]+$/i.test(address) ? address.toLowerCase() : null;
}

/** Phone-number senders: personal numbers, the usual source of fake credit alerts. */
export function isPhoneSender(sender: string): boolean {
  return /^\+?[\d\s\-()]{6,}$/.test(sender.trim());
}

export function matchSender(sender: string, channel: CaptureChannel, rules: readonly SenderRule[]): SenderRule | null {
  if (channel === 'sms') {
    const id = compact(sender);
    if (!id) return null;
    return rules.find(rule => rule.smsSenders.some(candidate => compact(candidate) === id)) ?? null;
  }
  const address = emailAddress(sender);
  if (!address) return null;
  const domain = address.slice(address.lastIndexOf('@') + 1);
  return rules.find(rule => rule.emailDomains.some(entry => {
    const value = entry.toLowerCase();
    return value.includes('@') ? value === address : domain === value || domain.endsWith(`.${value}`);
  })) ?? null;
}

/** Gmail search fragment restricted to trusted alert senders: `{from:a from:b}`. */
export function gmailSenderQuery(rules: readonly SenderRule[]): string {
  const entries = [...new Set(rules.flatMap(rule => rule.emailDomains.map(entry => entry.trim().toLowerCase())))]
    .filter(entry => /^[a-z0-9.@_+-]+$/.test(entry));
  if (!entries.length) throw new Error('No email alert senders are configured.');
  return `{${entries.map(entry => `from:${entry}`).join(' ')}}`;
}

/** Validate user-supplied rules loaded from preferences. Invalid entries are dropped. */
export function parseSenderRules(value: unknown): SenderRule[] {
  if (!Array.isArray(value)) return [];
  const strings = (items: unknown) => Array.isArray(items) ? items.filter((item): item is string => typeof item === 'string' && item.trim().length > 0 && item.length <= 120).map(item => item.trim()) : [];
  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const record = item as Record<string, unknown>;
    if (typeof record.institution !== 'string' || !record.institution.trim() || record.institution.length > 100) return [];
    const rule = { institution: record.institution.trim(), smsSenders: strings(record.smsSenders), emailDomains: strings(record.emailDomains) };
    return rule.smsSenders.length || rule.emailDomains.length ? [rule] : [];
  });
}
