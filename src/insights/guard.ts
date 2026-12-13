import type { BeatId, BriefDigest, ChatTurn, LifestyleFacts, Mood, Story, StoryBeat, StoryTip } from './types';

/**
 * Keeps narration honest. Every naira amount and percentage in a story or chat
 * reply must already appear in the facts (or in the user's own question). Any
 * sentence quoting another figure is dropped, so a model can colour the story
 * but cannot invent results.
 */
const AMOUNT = /-?(?:₦|NGN\s?|\bN(?=\s?\d))\s?\d+(?:,\d{3})*(?:\.\d{1,2})?(?:\s?(?:k|m|bn|million|thousand|billion)\b)?/gi;
const PERCENT = /(\d+(?:\.\d+)?)\s?(?:%|percent\b)/gi;
const MOODS: Mood[] = ['celebrate', 'steady', 'warning', 'alarm'];
const BEAT_TITLES: Record<BeatId, string> = {
  cashflow: 'Money in, money out', categories: 'Where the money waka go', trend: 'How the months dey move',
  rhythm: 'Your spending rhythm', merchants: 'Your regular spots', goals: 'Your plan check',
};
export const beatTitle = (id: BeatId) => BEAT_TITLES[id];

export function normalizeAmount(value: string): string | null {
  const text = value.replace(/\s+/g, '').replace(/^-/, '').replace(/^NGN/i, '₦').replace(/^N(?=\d)/, '₦');
  if (/(k|m|bn|million|thousand|billion)$/i.test(text)) return null; // shorthand is never verbatim
  return text.replace(/\.00$/, '').replace(/(\.\d)$/, '$10');
}

export interface Allowed { amounts: Set<string>; percents: Set<number> }

export function allowedValues(facts: LifestyleFacts, history: readonly BriefDigest[] = [], turns: readonly ChatTurn[] = []): Allowed {
  const amounts = new Set<string>();
  const percents = new Set<number>();
  const addPercent = (value: unknown) => { if (typeof value === 'number' && Number.isFinite(value)) { percents.add(Math.abs(value)); } };
  const walk = (value: unknown, key = '') => {
    if (Array.isArray(value)) { value.forEach(item => walk(item, key)); return; }
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      if (typeof record.kobo === 'number' && typeof record.text === 'string') { const text = normalizeAmount(record.text); if (text) amounts.add(text); return; }
      for (const [name, item] of Object.entries(record)) walk(item, name);
      return;
    }
    if (/share|change|rate|percent/i.test(key)) addPercent(value);
    if (typeof value === 'string') for (const match of value.matchAll(PERCENT)) addPercent(Number(match[1]));
  };
  walk(facts);
  for (const digest of history) {
    for (const text of [digest.earned, digest.spent, digest.saved, digest.spentDifference, ...digest.topCategories.map(item => item.spent)]) {
      const amount = normalizeAmount(text); if (amount) amounts.add(amount);
    }
    addPercent(digest.savingsRate);
  }
  for (const turn of turns) {
    if (turn.role !== 'user') continue;
    for (const match of turn.text.matchAll(AMOUNT)) { const amount = normalizeAmount(match[0]); if (amount) amounts.add(amount); }
    for (const match of turn.text.matchAll(PERCENT)) addPercent(Number(match[1]));
  }
  amounts.add('₦0');
  percents.add(0); percents.add(100);
  return { amounts, percents };
}

export function sentenceIsGrounded(sentence: string, allowed: Allowed): boolean {
  for (const match of sentence.matchAll(AMOUNT)) {
    const amount = normalizeAmount(match[0]);
    if (!amount || !allowed.amounts.has(amount)) return false;
  }
  for (const match of sentence.matchAll(PERCENT)) if (!allowed.percents.has(Number(match[1]))) return false;
  return true;
}

/** Splits on sentence ends while keeping decimals such as ₦12,500.50 intact. */
export function sentences(text: string): string[] {
  return text.split(/(?<=[.!?…])\s+(?=\S)/u).map(part => part.trim()).filter(Boolean);
}

export function groundText(text: string, allowed: Allowed, max = 600): { text: string; dropped: number } {
  const parts = sentences(clean(text, max * 2));
  const kept = parts.filter(part => sentenceIsGrounded(part, allowed));
  return { text: clip(kept.join(' '), max), dropped: parts.length - kept.length };
}

function clean(value: unknown, max: number): string {
  // Plain text only: strip markup a model might add.
  return typeof value === 'string' ? value.replace(/<[^>]*>/g, '').replace(/[*#`]+|(?<!\w)_|_(?!\w)/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}
function clip(text: string, max: number) { return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`; }

/**
 * Validates an untrusted story object (from a model) against the facts. Returns
 * null when nothing usable survives, so callers fall back to the offline gist.
 */
export function groundStory(raw: unknown, facts: LifestyleFacts, history: readonly BriefDigest[] = []): { story: Story; dropped: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const input = raw as Record<string, unknown>;
  const allowed = allowedValues(facts, history);
  let dropped = 0;
  const ground = (value: unknown, max: number) => { const result = groundText(clean(value, max * 2), allowed, max); dropped += result.dropped; return result.text; };

  const headline = ground(input.headline, 120);
  const paragraphs = (Array.isArray(input.paragraphs) ? input.paragraphs : []).slice(0, 4).map(item => ground(item, 420)).filter(Boolean);
  const seen = new Set<BeatId>();
  const beats: StoryBeat[] = [];
  for (const item of Array.isArray(input.beats) ? input.beats.slice(0, 6) : []) {
    const beat = item as Record<string, unknown>;
    const id = beat?.id as BeatId;
    if (!facts.beats.includes(id) || seen.has(id)) continue;
    const caption = ground(beat.caption, 260);
    if (!caption) continue;
    seen.add(id);
    beats.push({ id, title: clean(beat.title, 48) && sentenceIsGrounded(clean(beat.title, 48), allowed) ? clean(beat.title, 48) : beatTitle(id), caption });
  }
  const tips: StoryTip[] = (Array.isArray(input.tips) ? input.tips : []).slice(0, 3).map(item => {
    const tip = item as Record<string, unknown>;
    return { title: ground(tip?.title, 70), body: ground(tip?.body, 260) };
  }).filter(tip => tip.title && tip.body);
  const mood = MOODS.includes(input.mood as Mood) ? input.mood as Mood : 'steady';
  if (!headline || !paragraphs.length) return null;
  return { story: { headline, mood, paragraphs, beats, tips }, dropped };
}

export function groundReply(raw: unknown, facts: LifestyleFacts, history: readonly BriefDigest[], turns: readonly ChatTurn[]): string | null {
  const allowed = allowedValues(facts, history, turns);
  const paragraphs = (typeof raw === 'string' ? raw.slice(0, 4000) : '').split(/\n\s*\n|\n(?=\s*[-•\d])/);
  const kept = paragraphs.map(part => groundText(clean(part.replace(/^\s*[-•]\s*/, '• '), 1400), allowed, 700).text).filter(Boolean);
  return kept.length ? kept.join('\n\n').slice(0, 1600) : null;
}
