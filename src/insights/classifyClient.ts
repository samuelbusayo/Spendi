import { post, usableEndpoint, type AiConfig } from './client';
import { cleanRecipient, groundResults, MAX_CLASSIFY_ITEMS, UNCLASSIFIED, type ClassifyRequest, type ClassifyResult } from './classifyTypes';

export interface RankInput { id: string; recipient: string | null }
export interface AiRank { category: string | null; score: number }
/** Resolves a score per transaction id, or null when the service could not be used. */
export type AiRanker = (rows: readonly RankInput[], categories: readonly string[]) => Promise<Map<string, AiRank> | null>;

/**
 * Builds a ranker that asks the Spendi server (OpenAI behind it) to sort older
 * Gmail debits. Sends only cleaned recipient names and the category list.
 * Returns null when no endpoint is configured.
 */
export function aiRanker(config: AiConfig): AiRanker | null {
  if (!usableEndpoint(config.endpoint)) return null;
  return async (rows, categories) => {
    const allowed = [...new Set(categories.map(category => category.trim()).filter(Boolean))].filter(category => category !== UNCLASSIFIED).slice(0, 40);
    if (!allowed.length) return null;
    const ranks = new Map<string, AiRank>();
    const items: { id: string; recipient: string; rowId: string }[] = [];
    for (const row of rows) {
      const recipient = cleanRecipient(row.recipient);
      // Nothing usable to send: treat as checked and unclassified.
      if (!recipient) ranks.set(row.id, { category: null, score: 0 });
      else if (items.length < MAX_CLASSIFY_ITEMS) items.push({ id: String(items.length), recipient, rowId: row.id });
    }
    if (!items.length) return ranks;
    const request: ClassifyRequest = { version: 1, categories: allowed, items: items.map(({ id, recipient }) => ({ id, recipient })) };
    const result = await post<{ results?: unknown }>({ ...config, timeoutMs: config.timeoutMs ?? 60_000 }, '/v1/classify', request);
    if (!result.ok) return ranks.size ? ranks : null;
    const answers = new Map<string, ClassifyResult>(groundResults(result.data, request).map(answer => [answer.id, answer]));
    for (const item of items) {
      const answer = answers.get(item.id);
      if (!answer) continue; // unanswered rows are retried next time
      ranks.set(item.rowId, answer.category === UNCLASSIFIED ? { category: null, score: 0 } : { category: answer.category, score: answer.confidence });
    }
    return ranks;
  };
}
