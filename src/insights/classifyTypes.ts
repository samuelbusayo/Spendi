/**
 * Contract for AI sorting of older Gmail debits. Shared by the app and the
 * Spendi server. Only a cleaned recipient name leaves the device: no amounts,
 * dates, references, account numbers, email addresses or transaction IDs.
 * Item ids are short per-request indexes mapped back on the device.
 */
export const UNCLASSIFIED = 'Unclassified';
export const MAX_CLASSIFY_ITEMS = 40;
export const MAX_CATEGORIES = 40;
const CATEGORY = /^[\p{L}\p{N} '&,./()-]{1,40}$/u;

export interface ClassifyItem { id: string; recipient: string }
export interface ClassifyRequest { version: 1; categories: string[]; items: ClassifyItem[] }
export interface ClassifyResult { id: string; category: string; confidence: number }

/** Strips direction words, digits, emails and links, and caps the length. */
export function cleanRecipient(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/\S+@\S+/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\d+/g, ' ')
    .replace(/^\s*(to|from|trf to|transfer to|nip to|pos)\b[\s:/-]*/i, '')
    .replace(/[^\p{L}\s'&.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

export function validCategories(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= MAX_CATEGORIES
    && value.every(item => typeof item === 'string' && CATEGORY.test(item) && item !== UNCLASSIFIED)
    && new Set(value).size === value.length;
}

export function validClassifyRequest(value: unknown): value is ClassifyRequest {
  const request = value as ClassifyRequest;
  return !!request && request.version === 1 && validCategories(request.categories)
    && Array.isArray(request.items) && request.items.length > 0 && request.items.length <= MAX_CLASSIFY_ITEMS
    && request.items.every(item => typeof item?.id === 'string' && /^\d{1,3}$/.test(item.id)
      && typeof item.recipient === 'string' && item.recipient.length > 0 && item.recipient.length <= 60)
    && new Set(request.items.map(item => item.id)).size === request.items.length;
}

/** Keeps only answers for requested ids and allowed categories, with confidence in [0, 1]. */
export function groundResults(value: unknown, request: ClassifyRequest): ClassifyResult[] {
  const results = (value as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const ids = new Set(request.items.map(item => item.id));
  const allowed = new Set([...request.categories, UNCLASSIFIED]);
  const seen = new Set<string>();
  const out: ClassifyResult[] = [];
  for (const entry of results as Partial<ClassifyResult>[]) {
    const id = String(entry?.id ?? '');
    const confidence = Number(entry?.confidence);
    if (!ids.has(id) || seen.has(id) || typeof entry?.category !== 'string' || !allowed.has(entry.category) || !Number.isFinite(confidence)) continue;
    seen.add(id);
    out.push({ id, category: entry.category, confidence: Math.min(1, Math.max(0, confidence)) });
  }
  return out;
}
