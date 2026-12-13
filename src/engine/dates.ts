/** Calendar arithmetic on Lagos YYYY-MM-DD dates. Lagos has no DST, so UTC days are safe. */

function toUtc(date: string): number { return Date.parse(`${date}T00:00:00Z`); }
function fromUtc(ms: number): string { return new Date(ms).toISOString().slice(0, 10); }

export function addDays(date: string, days: number): string { return fromUtc(toUtc(date) + days * 86_400_000); }

/** Whole days from `a` to `b` (positive when b is later). */
export function daysBetween(a: string, b: string): number { return Math.round((toUtc(b) - toUtc(a)) / 86_400_000); }

export function daysInMonth(year: number, month: number): number { return new Date(Date.UTC(year, month, 0)).getUTCDate(); }

/** Same day in a month offset by `months`, clamped to month end (31 Jan + 1 → 28/29 Feb). */
export function addMonths(date: string, months: number, preferredDay?: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const day = Math.min(preferredDay ?? d, daysInMonth(year, month));
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function monthKey(date: string): string { return date.slice(0, 7); }

export function startOfMonth(date: string): string { return `${date.slice(0, 7)}-01`; }

export function endOfMonth(date: string): string {
  const [y, m] = date.split('-').map(Number) as [number, number];
  return `${date.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
}

/** Monday-start week containing `date`. */
export function startOfWeek(date: string): string {
  const weekday = new Date(toUtc(date)).getUTCDay(); // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7));
}

export function median(values: readonly number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function stdev(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
}
