import type { SQLConnection } from '../db/connection';

/** Profile-scoped JSON preferences stored in the shared `preferences` table. */
export class Preferences {
  constructor(private db: SQLConnection) {}

  async get<T>(profileId: string, key: string, fallback: T): Promise<T> {
    const row = await this.db.getFirstAsync<{ value_json: string }>(
      'SELECT value_json FROM preferences WHERE profile_id = ? AND key = ?', profileId, key);
    if (!row) return fallback;
    try { return JSON.parse(row.value_json) as T; } catch { return fallback; }
  }

  async set(profileId: string, key: string, value: unknown): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO preferences(profile_id,key,value_json) VALUES (?,?,?)
       ON CONFLICT(profile_id,key) DO UPDATE SET value_json = excluded.value_json`,
      profileId, key, JSON.stringify(value));
  }

  async remove(profileId: string, key: string): Promise<void> {
    await this.db.runAsync('DELETE FROM preferences WHERE profile_id = ? AND key = ?', profileId, key);
  }
}

export const PREF = {
  /** Read by C5 notifications: never show amounts on the lock screen unless the user opts in. */
  hideNotificationAmounts: 'privacy.hide_notification_amounts',
  /** Sources the user chose to skip during onboarding, so we don't nag. */
  onboardingSkippedSources: 'onboarding.skipped_sources',
} as const;
