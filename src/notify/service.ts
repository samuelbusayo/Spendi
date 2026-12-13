import type { SQLConnection } from '../db/connection';
import type { Ledger } from '../db/ledger';
import type { SummaryService } from '../engine/summary';
import { PREF, Preferences } from '../settings/preferences';
import { NotificationInbox, type InboxItem } from './inbox';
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

  async run(profileId: string, asOf: string, newMissingNarrationIds: readonly string[] = [], gmailRows:readonly import('../domain/types').TransactionRecord[]=[]): Promise<{ added: InboxItem[]; delivered: string[] }> {
    const summary = await this.summaries.getSummary(profileId, asOf);
    const rows = (await Promise.all(newMissingNarrationIds.map(id => this.ledger.getTransaction(profileId, id)))).filter(row => row !== null);
    const state = await this.prefs.get<NotifyState>(profileId, STATE_KEY, EMPTY_STATE);
    const plan = planNotices({ summary, newMissingNarration: rows, state });
    const added = await this.inbox.add(profileId, [...classificationNotices(gmailRows,asOf),...plan.notices]);
    await this.prefs.set(profileId, STATE_KEY, plan.state);
    let delivered: string[] = [];
    if (this.deliver && added.length) {
      // Default: hide amounts on the lock screen unless the user opted in.
      const hide = await this.prefs.get<boolean>(profileId, PREF.hideNotificationAmounts, true);
      delivered = await this.deliver(added, hide).catch(() => []);
      await this.inbox.markDelivered(profileId, delivered);
    }
    return { added, delivered };
  }
}
