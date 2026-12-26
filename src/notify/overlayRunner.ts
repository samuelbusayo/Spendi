import type { LocalSession } from '../db/open';
import type { TransactionRecord } from '../domain/types';
import { lagosDate } from '../domain/validation';
import type { Budget } from '../engine/budget';
import { Preferences } from '../settings/preferences';
import { NUDGE_MEMORY_KEY, planNudges, type NudgeMemory } from './nudges';
import { applyEvents, chooseCard, OVERLAY_DEFAULTS, OVERLAY_SETTINGS_KEY, OVERLAY_STATE_KEY, pendingOpen, showBefore, type OverlayEvent, type OverlaySettings, type OverlayState } from './overlay';
import { hideOverlay, overlayAccess, showOverlay, takeOverlayEvents } from './overlayBridge';

type Store = Pick<LocalSession, 'db' | 'ledger' | 'notifications'>;

/** Saves taps made on Home Screen cards, for whichever profile each card belonged to. */
async function drain(local: Store, now: number): Promise<OverlayEvent[]> {
  const events = takeOverlayEvents().filter(event => event.key !== 'example');
  const prefs = new Preferences(local.db);
  for (const profileId of new Set(events.map(event => event.profileId))) {
    const own = events.filter(event => event.profileId === profileId);
    const next = applyEvents(own, await prefs.get<NudgeMemory>(profileId, NUDGE_MEMORY_KEY, {}), await prefs.get<OverlayState>(profileId, OVERLAY_STATE_KEY, {}), now);
    await prefs.set(profileId, NUDGE_MEMORY_KEY, next.memory);
    await prefs.set(profileId, OVERLAY_STATE_KEY, next.state);
    for (const event of own) if (event.type === 'open' || event.type === 'dismiss') await local.notifications.inbox.markReadByKey(profileId, event.key);
  }
  return events;
}

/** The app is open: take the card down, save what happened on it and say where a tap should lead. */
export async function resumeFromOverlay(local: Store, profileId: string): Promise<{ changed: boolean; open: OverlayEvent | null }> {
  await hideOverlay();
  const now = Date.now();
  const events = await drain(local, now);
  return { changed: events.length > 0, open: pendingOpen(events, profileId, now) };
}

/** Background check: show at most one card. Returns its key only when it is on screen now. */
export async function runOverlay(local: Store, profileId: string, rows: readonly TransactionRecord[]): Promise<string | null> {
  if (overlayAccess() !== 'granted') return null;
  const now = Date.now();
  await drain(local, now);
  const prefs = new Preferences(local.db);
  const settings = { ...OVERLAY_DEFAULTS, ...await prefs.get<Partial<OverlaySettings>>(profileId, OVERLAY_SETTINGS_KEY, {}) };
  if (!settings.on) return null;
  const today = lagosDate(new Date(now));
  const links = await local.ledger.listLinks(profileId);
  const journey = await prefs.get<{ plans?: Budget[] }>(profileId, 'journey', {});
  const card = chooseCard({
    settings, rows, links, today, now,
    state: await prefs.get<OverlayState>(profileId, OVERLAY_STATE_KEY, {}),
    memory: await prefs.get<NudgeMemory>(profileId, NUDGE_MEMORY_KEY, {}),
    nudges: planNudges({ rows, links, plans: journey.plans ?? [], today }),
    inbox: await local.notifications.inbox.list(profileId),
  });
  if (!card) return null;
  return await showOverlay(card, { profileId, before: showBefore(now, today) }) === 'shown' ? card.key : null;
}
