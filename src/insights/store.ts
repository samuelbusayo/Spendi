import type { SQLConnection } from '../db/connection';
import { formatMoney } from '../engine/format';
import type { BriefDigest, BriefMetrics, GistTone, InsightBrief, InsightScope, LifestyleFacts, Story } from './types';

/**
 * History of gists. Each brief keeps the story and a compact metrics snapshot
 * so later gists can say what changed since the last check-in. Stored on the
 * device only; nothing here syncs.
 */
export interface BriefStore {
  list(profileId: string, limit?: number): Promise<InsightBrief[]>;
  save(profileId: string, brief: InsightBrief): Promise<void>;
  clear(profileId: string): Promise<void>;
}

export const MAX_BRIEFS = 120;

export function metricsOf(facts: LifestyleFacts): BriefMetrics {
  return {
    earnedKobo: facts.totals.earned.kobo, spentKobo: facts.totals.spent.kobo, savedKobo: facts.totals.saved.kobo,
    savingsRate: facts.totals.savingsRate, topCategories: facts.categories.slice(0, 4).map(entry => ({ name: entry.name, kobo: entry.spent.kobo })),
    personas: facts.personas.map(entry => entry.title),
  };
}

export function makeBrief(input: { id: string; createdAt: string; facts: LifestyleFacts; story: Story; tone: GistTone; source: 'ai' | 'offline'; model: string | null }): InsightBrief {
  return { id: input.id, createdAt: input.createdAt, scope: input.facts.scope, from: input.facts.period.from, to: input.facts.period.to,
    tone: input.tone, source: input.source, model: input.model, story: input.story, metrics: metricsOf(input.facts) };
}

/**
 * Up to `limit` earlier briefs, newest first, one per period and scope, each
 * with its gap to the current spending precomputed so narration can quote it.
 */
export function digests(briefs: readonly InsightBrief[], facts: LifestyleFacts, limit = 6): BriefDigest[] {
  const seen = new Set<string>();
  const out: BriefDigest[] = [];
  const now = facts.totals.spent.kobo;
  for (const brief of [...briefs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const key = `${brief.scope}:${brief.from}:${brief.to}`;
    // The same window as now says nothing new; skip it and duplicates.
    if (seen.has(key) || (brief.scope === facts.scope && brief.from === facts.period.from && brief.to === facts.period.to)) continue;
    seen.add(key);
    const gap = now - brief.metrics.spentKobo;
    out.push({
      createdAt: brief.createdAt, scope: brief.scope, from: brief.from, to: brief.to, headline: brief.story.headline,
      earned: formatMoney(brief.metrics.earnedKobo), spent: formatMoney(brief.metrics.spentKobo), saved: formatMoney(brief.metrics.savedKobo),
      savingsRate: brief.metrics.savingsRate, topCategories: brief.metrics.topCategories.map(item => ({ name: item.name, spent: formatMoney(item.kobo) })),
      spentDifference: formatMoney(Math.abs(gap)), spentDirection: gap > 0 ? 'up' : gap < 0 ? 'down' : 'same',
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** The most recent earlier brief of the same scope, for the "since last gist" card. */
export function previousOf(briefs: readonly InsightBrief[], scope: InsightScope, current?: InsightBrief | null): InsightBrief | null {
  return [...briefs].filter(brief => brief.scope === scope && brief.id !== current?.id && (!current || brief.createdAt < current.createdAt))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export class MemoryBriefStore implements BriefStore {
  private items = new Map<string, InsightBrief[]>();
  async list(profileId: string, limit = MAX_BRIEFS) { return [...(this.items.get(profileId) ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit); }
  async save(profileId: string, brief: InsightBrief) {
    const list = (this.items.get(profileId) ?? []).filter(item => item.id !== brief.id);
    this.items.set(profileId, [brief, ...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_BRIEFS));
  }
  async clear(profileId: string) { this.items.delete(profileId); }
}

interface BriefRow { id: string; created_at: string; scope: InsightScope; period_from: string; period_to: string; tone: GistTone; source: 'ai' | 'offline'; model: string | null; story_json: string; metrics_json: string }

export class SqlBriefStore implements BriefStore {
  constructor(private db: SQLConnection) {}
  async list(profileId: string, limit = MAX_BRIEFS): Promise<InsightBrief[]> {
    const rows = await this.db.getAllAsync<BriefRow>(
      'SELECT id,created_at,scope,period_from,period_to,tone,source,model,story_json,metrics_json FROM insight_briefs WHERE profile_id = ? ORDER BY created_at DESC LIMIT ?', profileId, limit);
    const out: InsightBrief[] = [];
    for (const row of rows) {
      try {
        out.push({ id: row.id, createdAt: row.created_at, scope: row.scope, from: row.period_from, to: row.period_to, tone: row.tone, source: row.source,
          model: row.model, story: JSON.parse(row.story_json) as Story, metrics: JSON.parse(row.metrics_json) as BriefMetrics });
      } catch { /* A damaged row is skipped, never shown half-parsed. */ }
    }
    return out;
  }
  async save(profileId: string, brief: InsightBrief): Promise<void> {
    await this.db.runAsync(
      `INSERT OR REPLACE INTO insight_briefs(id,profile_id,created_at,scope,period_from,period_to,tone,source,model,story_json,metrics_json) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      brief.id, profileId, brief.createdAt, brief.scope, brief.from, brief.to, brief.tone, brief.source, brief.model, JSON.stringify(brief.story), JSON.stringify(brief.metrics));
    await this.db.runAsync(
      `DELETE FROM insight_briefs WHERE profile_id = ? AND id NOT IN (SELECT id FROM insight_briefs WHERE profile_id = ? ORDER BY created_at DESC LIMIT ?)`,
      profileId, profileId, MAX_BRIEFS);
  }
  async clear(profileId: string): Promise<void> { await this.db.runAsync('DELETE FROM insight_briefs WHERE profile_id = ?', profileId); }
}
