import type { SQLConnection } from '../db/connection';
import type { Ledger } from '../db/ledger';
import type { SummaryService } from '../engine/summary';
import { PREF, Preferences } from '../settings/preferences';
import type { Budget } from '../engine/budget';
import type { TransactionRecord } from '../domain/types';
import { NotificationInbox, type InboxItem } from './inbox';
import { budgetNotices, planNudges, quietHours } from './nudges';
import { classificationNotices, EMPTY_STATE, planNotices, type NotifyState } from './planner';

/** Sends stored notices to the OS. Returns the ids actually shown; [] when permission is denied. */
export type Deliver = (items: readonly InboxItem[], hideAmounts: boolean) => Promise<string[]>;

const STATE_KEY = 'notify.state';

/**
 * C5 orchestration: summary → plan → inbox → optional OS delivery.
 * Run after each sync (with that run's missing-narration ids), on app open and daily.
 */
export class NotificationService {
  private prefs: Preferences;
  readonly inbox: NotificationInbox;
  constructor(db: SQLConnection, private ledger: Ledger, private summaries: SummaryService, newId: () => string, private deliver: Deliver | null) {
    this.prefs = new Preferences(db);
    this.inbox = new NotificationInbox(db, newId);
  }

  /**
   * `allRows` is the profile's full ledger. Budget alerts come from it and the active plan.
   * In the foreground the on-screen banner shows budget alerts, so they go to the inbox only.
   * In the background they reach Android, but wait out Lagos quiet hours (21:00–07:00).
   * `overlay` may show a Home Screen card first; whatever it showed is not repeated as an Android notification.
   */
  async run(profileId: string, asOf: string, newMissingNarrationIds: readonly string[] = [], allRows: readonly TransactionRecord[] = [], options: { background?: boolean; now?: Date; overlay?: () => Promise<string | null> } = {}): Promise<{ added: InboxItem[]; delivered: string[] }> {
    const summary = await this.summaries.getSummary(profileId, asOf);
    const rows = (await Promise.all(newMissingNarrationIds.map(id => this.ledger.getTransaction(profileId, id)))).filter(row => row !== null);
    const state = await this.prefs.get<NotifyState>(profileId, STATE_KEY, EMPTY_STATE);
    const plan = planNotices({ summary, newMissingNarration: rows, state });
    const budgets = options.background && quietHours(options.now) ? [] : await this.budgetNotices(profileId, asOf, allRows);
    const added = await this.inbox.add(profileId, [...classificationNotices(allRows,asOf),...plan.notices,...budgets]);
    await this.prefs.set(profileId, STATE_KEY, plan.state);
    let delivered: string[] = [];
    const onScreen = await options.overlay?.().catch(() => null) ?? null;
    const deliverable = added.filter(item => item.dedupeKey !== onScreen
      && (options.background || item.kind !== 'budget_alert')
      && !(onScreen?.startsWith('review:') && item.kind.startsWith('missing_narration')));
    if (this.deliver && deliverable.length) {
      // Default: hide amounts on the lock screen unless the user opted in.
      const hide = await this.prefs.get<boolean>(profileId, PREF.hideNotificationAmounts, true);
      delivered = await this.deliver(deliverable, hide).catch(() => []);
      await this.inbox.markDelivered(profileId, delivered);
    }
    return { added, delivered };
  }

  private async budgetNotices(profileId: string, asOf: string, rows: readonly TransactionRecord[]) {
    if (!rows.length) return [];
    const journey = await this.prefs.get<{ plans?: Budget[] }>(profileId, 'journey', {});
    if (!journey.plans?.length) return [];
    const links = await this.ledger.listLinks(profileId);
    return budgetNotices(planNudges({ rows, links, plans: journey.plans, today: asOf }));
  }
}
