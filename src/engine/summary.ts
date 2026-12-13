import type { LedgerDatabase } from '../db/connection';
import type { Ledger } from '../db/ledger';
import type { PlanStore } from '../db/plan';
import { Preferences } from '../settings/preferences';
import { coverage, detectHabits, summarizePeriod, type Coverage, type Habit, type PeriodSummary } from './analytics';
import { addDays, addMonths, daysBetween, startOfMonth, startOfWeek } from './dates';
import { forecastGoal, rentGoalOffer, type GoalForecast, type RentGoalOffer } from './goals';
import { inferIncome, type IncomeProfile } from './income';
import { recommend, type Recommendation } from './recommendations';
import { safeToSpend, type AccountBalance, type Instalment, type SafeToSpend } from './safeToSpend';

/**
 * Shared `getSummary(profileId, asOf)`: one deterministic snapshot that Home, Plan,
 * Chat, recommendations and notifications all read. Recompute after imports, edits
 * and plan changes; nothing here is cached or written.
 */
export interface SourceFreshness { kind: string; name: string; enabled: boolean; lastSyncAt: string | null; stale: boolean }

export interface SpendiSummary {
  profileId: string;
  asOf: string;
  currency: string;
  period: { kind: 'week' | 'month'; from: string; to: string };
  current: PeriodSummary;
  previous: PeriodSummary;
  otherCurrencies: PeriodSummary[];
  habits: Habit[];
  coverage: Coverage;
  income: IncomeProfile;
  safeToSpend: SafeToSpend;
  goals: GoalForecast[];
  rentGoalOffer: RentGoalOffer | null;
  reviews: { open: number; deferred: number };
  recommendations: Recommendation[];
  freshness: { sources: SourceFreshness[]; balances: AccountBalance[] };
}

export const PLAN_PREF = { dismissedRentOffers: 'plan.dismissed_rent_offers' } as const;
const SOURCE_STALE_DAYS = 2;

export class SummaryService {
  private prefs: Preferences;
  constructor(private db: LedgerDatabase, private ledger: Ledger, private plan: PlanStore) { this.prefs = new Preferences(db); }

  async getSummary(profileId: string, asOf: string, options: { period?: 'week' | 'month'; currency?: string } = {}): Promise<SpendiSummary> {
    const kind = options.period ?? 'month';
    const currency = options.currency ?? 'NGN';
    const [rows, links, goals, contributions, bills, balances, sources, dismissed, suggestions, reviews] = await Promise.all([
      this.ledger.listTransactions(profileId),
      this.ledger.listLinks(profileId),
      this.plan.listGoals(profileId),
      this.plan.listContributions(profileId),
      this.plan.listBills(profileId),
      this.db.getAllAsync<AccountBalance>('SELECT id,name,currency,balance_kobo AS balanceKobo,balance_as_of AS balanceAsOf FROM accounts WHERE profile_id = ? ORDER BY name', profileId),
      this.db.getAllAsync<{ kind: string; name: string; enabled: number; last_sync_at: string | null }>("SELECT kind,name,enabled,last_sync_at FROM sources WHERE profile_id = ? AND kind = 'gmail'", profileId),
      this.prefs.get<string[]>(profileId, PLAN_PREF.dismissedRentOffers, []),
      this.plan.savingsSuggestions(profileId),
      this.db.getAllAsync<{ deferred: number }>(`SELECT (t.deferred_until IS NOT NULL AND t.deferred_until > ?) AS deferred FROM transactions t
        WHERE t.profile_id = ? AND EXISTS(SELECT 1 FROM reviews r WHERE r.profile_id=t.profile_id AND r.transaction_id=t.id AND r.resolved_at IS NULL)`, asOf, profileId),
    ]);

    const from = kind === 'week' ? startOfWeek(asOf) : startOfMonth(asOf);
    // Equivalent period: same weekdays last week, or the same days of last month.
    const previousFrom = kind === 'week' ? addDays(from, -7) : addMonths(from, -1);
    const previousTo = kind === 'week' ? addDays(asOf, -7) : addMonths(asOf, -1);
    const current = summarizePeriod(rows, links, currency, from, asOf);
    const previous = summarizePeriod(rows, links, currency, previousFrom, previousTo);
    const others = [...new Set(rows.map(row => row.currency))].filter(code => code !== currency).sort()
      .map(code => summarizePeriod(rows, links, code, from, asOf));

    const freshness: SourceFreshness[] = sources.map(source => {
      const lastDay = source.last_sync_at ? source.last_sync_at.slice(0, 10) : null;
      return { kind: source.kind, name: source.name, enabled: !!source.enabled, lastSyncAt: source.last_sync_at,
        stale: !!source.enabled && (!lastDay || daysBetween(lastDay, asOf) > SOURCE_STALE_DAYS) };
    });

    const income = inferIncome(rows, currency, asOf);
    const active = goals.filter(goal => goal.status === 'active' && goal.currency === currency);
    const affordableMonthly = income.monthlyIncomeKobo > 0
      ? Math.max(0, income.monthlyIncomeKobo - income.monthlyEssentialKobo - income.bufferKobo) : null;
    const incomplete = active.filter(goal => contributions.filter(item => item.goalId === goal.id).reduce((sum, item) => sum + item.amountKobo, 0) < goal.targetKobo);
    const share = affordableMonthly === null ? null : Math.floor(affordableMonthly / Math.max(1, incomplete.length));
    const forecasts = active.map(goal => forecastGoal(goal, contributions, asOf, share));

    const instalments: Instalment[] = [];
    for (const goal of active) {
      const forecast = forecasts.find(item => item.goalId === goal.id)!;
      if (forecast.status === 'complete') continue;
      for (const date of goal.schedule.filter(day => day >= asOf && day < income.nextPayday)) {
        instalments.push({ goalId: goal.id, name: goal.name, amountKobo: forecast.nextRequiredKobo, date });
      }
    }
    const safe = safeToSpend({
      asOf, currency, accounts: balances, rows, bills, instalments, nextPayday: income.nextPayday,
      bufferKobo: income.bufferKobo, typicalDailySpendKobo: income.typicalDailySpendKobo,
    });
    const habits = detectHabits(rows, current, previous);
    const open = reviews.filter(item => !item.deferred).length;
    const paydayDay = income.cadence === 'monthly' && income.lastPayday ? Number(income.lastPayday.slice(8, 10)) : null;

    return {
      profileId, asOf, currency, period: { kind, from, to: asOf }, current, previous, otherCurrencies: others, habits,
      coverage: coverage(rows, currency, from, asOf, freshness.filter(source => source.stale).map(source => source.kind)),
      income, safeToSpend: safe, goals: forecasts,
      rentGoalOffer: rentGoalOffer(rows.filter(row => row.currency === currency), goals, dismissed, paydayDay),
      reviews: { open, deferred: reviews.length - open },
      recommendations: recommend({ period: current, habits, goals: forecasts, income, safe, reviewCount: open,
        unlinkedSavings: suggestions.filter(item => item.currency === currency).length }),
      freshness: { sources: freshness, balances },
    };
  }

  async dismissRentOffer(profileId: string, transactionId: string): Promise<void> {
    const dismissed = await this.prefs.get<string[]>(profileId, PLAN_PREF.dismissedRentOffers, []);
    if (!dismissed.includes(transactionId)) await this.prefs.set(profileId, PLAN_PREF.dismissedRentOffers, [...dismissed, transactionId].slice(-50));
  }
}
