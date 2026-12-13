import { addDays, addMonths, daysBetween } from './dates';
import { normalizeDate, parseNaira } from '../domain/validation';

export const cycles = ['Weekly', '2 weeks', 'Monthly', 'Custom'] as const;
export type Cycle = typeof cycles[number];
export type Allocation = { name: string; value: string; target: boolean };
export interface Budget {
  cycle: Cycle; start: string; end: string; repeat: boolean; income: string; lines: Allocation[];
}
export const day = (value: string) => value.length === 10 && normalizeDate(value) === value;
export function period(plan: Budget, today: string) {
  const { start, cycle, repeat } = plan;
  if (!day(start) || cycle === 'Custom' && (!day(plan.end) || plan.end < start)) return null;
  const length = cycle === 'Weekly' ? 7 : cycle === '2 weeks' ? 14 : cycle === 'Custom' ? daysBetween(start, plan.end) + 1 : 0;
  const at = (n: number) => length ? addDays(start, length * n) : addMonths(start, n, Number(start.slice(8)));
  let n = 0;
  if (repeat && today > start) {
    n = length ? Math.floor(daysBetween(start,today)/length) :
      (Number(today.slice(0,4))-Number(start.slice(0,4)))*12 + Number(today.slice(5,7))-Number(start.slice(5,7));
    if (at(n)>today) n--;
  }
  return { from: at(n), to: addDays(at(n+1),-1), next: at(n+1) };
}
export function totals(plan: Budget) {
  const income = parseNaira(plan.income) ?? 0;
  let budget = 0, targets = 0;
  const seen = new Set<string>();
  let valid = !!income && !!plan.lines.length;
  for (const line of plan.lines) {
    const value = parseNaira(line.value);
    const key = line.target + line.name.trim().toLowerCase();
    if (!line.name.trim() || !value || seen.has(key)) valid = false;
    seen.add(key);
    if (line.target) targets += value ?? 0;
    else budget += value ?? 0;
  }
  const left = income - budget - targets;
  return { budget, targets, left, income, valid: valid && left >= 0 };
}
