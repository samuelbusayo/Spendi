import { lagosDate, normalizeDate } from '../domain/validation';

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
const MONTH = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;

const ISO = /\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s?(Z|[+-]\d{2}:?\d{2})?)?\b/;
const DAY_MONTH_NAME = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*${MONTH}[\s\-/.,]*(\d{4}|\d{2})\b`, 'i');
const MONTH_NAME_DAY = new RegExp(String.raw`\b${MONTH}[\s.]+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b`, 'i');
/** Nigerian alerts write numeric dates day-first. */
const NUMERIC = /\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})\b/;

function pad(value: number): string { return String(value).padStart(2, '0'); }
function year(value: string): number { return value.length === 2 ? 2000 + Number(value) : Number(value); }
function ymd(y: number, m: number, d: number): string | null { return normalizeDate(`${y}-${pad(m)}-${pad(d)}`); }

/** Every calendar date stated in the text, as Lagos dates, in reading order. */
export function findDates(text: string): string[] {
  const found: { index: number; date: string }[] = [];
  const iso = ISO.exec(text);
  if (iso) {
    const [, y, m, d, hh, mm, ss, zone] = iso;
    let date: string | null;
    if (hh && zone) {
      const offset = zone === 'Z' ? 'Z' : zone.includes(':') ? zone : `${zone.slice(0, 3)}:${zone.slice(3)}`;
      date = normalizeDate(`${y}-${m}-${d}T${hh}:${mm}:${ss ?? '00'}${offset}`);
    } else {
      // No offset: the alert already speaks local (Lagos) time.
      date = ymd(Number(y), Number(m), Number(d));
    }
    if (date) found.push({ index: iso.index, date });
  }
  const named = DAY_MONTH_NAME.exec(text);
  if (named) {
    const date = ymd(year(named[3]!), MONTHS[named[2]!.slice(0, 3).toLowerCase()]!, Number(named[1]));
    if (date) found.push({ index: named.index, date });
  }
  const american = MONTH_NAME_DAY.exec(text);
  if (american) {
    const date = ymd(Number(american[3]), MONTHS[american[1]!.slice(0, 3).toLowerCase()]!, Number(american[2]));
    if (date) found.push({ index: american.index, date });
  }
  const numeric = NUMERIC.exec(text.replace(ISO, ' '));
  if (numeric) {
    const date = ymd(year(numeric[3]!), Number(numeric[2]), Number(numeric[1]));
    if (date) found.push({ index: numeric.index, date });
  }
  return found.sort((a, b) => a.index - b.index).map(item => item.date);
}

function daysBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
}

/**
 * The transaction's Lagos date. Prefer a date stated in the alert when it is
 * plausible relative to receipt (not in the future, not older than a year);
 * otherwise fall back to the receipt time.
 */
export function transactionDate(text: string, receivedAt: string): { date: string; fromReceipt: boolean } {
  const received = normalizeDate(receivedAt) ?? lagosDate(new Date(receivedAt));
  for (const date of findDates(text)) {
    const age = daysBetween(date, received);
    if (age >= 0 && age <= 366) return { date, fromReceipt: false };
  }
  return { date: received, fromReceipt: true };
}

/** Prefer a labelled Lagos transaction time. Date-only delayed mail uses end of that day. */
export function alertInstant(text:string,date:string,receivedAt:string):string{
  const received=Date.parse(receivedAt);
  const iso=ISO.exec(text);
  if(iso?.[7]){
    const instant=Date.parse(iso[0].replace(' ','T'));
    if(instant<=received&&lagosDate(new Date(instant))===date)return new Date(instant).toISOString();
  }
  const match=/\b(?:time\s*[:=-]\s*|(?:\d{2,4}[-/]\d{1,2}[-/]\d{2,4})[ T]+)(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*(am|pm)?\b/i.exec(text);
  if(match){
    let hour=Number(match[1]);
    if(match[4] && hour>=1 && hour<=12)hour=hour%12+(match[4].toLowerCase()==='pm'?12:0);
    if(hour<24){
      const at=Date.parse(date+'T'+String(hour).padStart(2,'0')+':'+match[2]+':'+(match[3]??'00')+'+01:00');
      if(at<=received)return new Date(at).toISOString();
    }
  }
  return new Date(Math.min(received,Date.parse(date+'T23:59:59.999+01:00'))).toISOString();
}
