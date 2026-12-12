/** Text helpers shared by the detector and the Gmail MIME reader. */

/** Unicode-normalise, unify dashes/spaces, keep line breaks as boundaries. */
export function normalizeText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[​-‍﻿]/g, '')
    .replace(/[   ]/g, ' ')
    .replace(/[‐-―−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** Sentence-ish clauses. A "." only ends a clause when not inside a number. */
export function clauses(value: string): string[] {
  return value
    .replace(/(\d)\.(?=\d)/g, '$1\u0000')
    .split(/[.!?\n;]+/)
    .map(part => part.replace(/\u0000/g, '.').trim())
    .filter(Boolean);
}

const SAFETY = /\b(never|do not|don't|dont|nobody|no one|will not|won't|should not|must not)\b[\s\S]*\b(share|disclose|give|reveal|send|tell|ask(?:s|ed)? (?:for|you))\b|\b(?:bank|we) (?:will )?never ask\b|\bbeware of\b|\bfraudsters?\b|\bscam\b/i;

/**
 * Remove security disclaimers ("Never share your OTP or PIN") that genuine
 * transaction alerts often carry, so they do not look like OTP messages.
 */
export function stripSafetyClauses(value: string): string {
  return clauses(value).filter(clause => !isSafetyClause(clause)).join('. ');
}

export function isSafetyClause(clause: string): boolean {
  return SAFETY.test(clause);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', naira: '₦', pound: '£', euro: '€', dollar: '$', ndash: '-', mdash: '-', hellip: '...', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', bull: ' ', middot: ' ', copy: '(c)', reg: '(R)', trade: '(TM)', zwnj: '', zwj: '' };

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/**
 * Reduce an HTML email to text. Table cells become "|"-separated so labelled
 * values ("Amount | NGN 1.00") stay adjacent; rows and blocks become lines.
 */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(head|style|script|title|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|section|article|header|footer|blockquote)\s*>/gi, '\n')
    .replace(/<\/(td|th)\s*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ');
  return normalizeText(decodeEntities(text).replace(/[ \t]*\|[ \t]*(?=\n|$)/g, '').replace(/:[ \t]*\|/g, ':'));
}
