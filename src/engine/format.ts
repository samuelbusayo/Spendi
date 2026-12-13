/** ₦12,500 or ₦12,500.50. Other currencies keep their code: USD 1,200.00. */
export function formatMoney(kobo: number, currency = 'NGN'): string {
  const negative = kobo < 0;
  const absolute = Math.abs(Math.round(kobo));
  const whole = Math.floor(absolute / 100).toLocaleString('en-US');
  const cents = absolute % 100;
  const sign = negative ? '-' : '';
  if (currency === 'NGN') return `${sign}₦${whole}${cents ? `.${String(cents).padStart(2, '0')}` : ''}`;
  return `${sign}${currency} ${whole}.${String(cents).padStart(2, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "3 Feb 2027" from YYYY-MM-DD. */
export function formatDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
