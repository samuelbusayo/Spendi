import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './ledgerFixture';
import { buildFacts, knownMerchant, scopeRange } from '../src/insights/facts';
import { allowedValues, groundReply, groundStory, sentenceIsGrounded } from '../src/insights/guard';
import { offlineReply, offlineStory } from '../src/insights/narrator';
import { digests, makeBrief, MemoryBriefStore, previousOf, SqlBriefStore, MAX_BRIEFS } from '../src/insights/store';
import { fetchReply, fetchStory, usableEndpoint } from '../src/insights/client';
import { createHandler, parseJsonObject, type ServerConfig } from '../server/handler';
import type { TransactionRecord } from '../src/domain/types';
import type { LifestyleFacts, Story } from '../src/insights/types';

const row = (over: Partial<TransactionRecord>): TransactionRecord => ({
  id: randomUUID(), accountId: 'a1', accountName: 'GTBank ••1234', date: '2026-12-01', direction: 'debit', amountKobo: 100_00, currency: 'NGN',
  status: 'posted', reference: 'REF-SECRET-991', narration: 'x', purpose: 'expense', category: 'Other', needsReview: 0, userEdited: 0, deferredUntil: null, classifiedBy: 'system_rule', ...over,
});

const ASOF = '2026-12-13';
function ledger(): TransactionRecord[] {
  return [
    row({ date: '2026-12-01', direction: 'credit', purpose: 'income', category: 'Salary', narration: 'DEC SALARY ACME', amountKobo: 400_000_00 }),
    row({ date: '2026-12-02', narration: 'POS CHICKEN REPUBLIC IKEJA', category: 'Food', amountKobo: 6_500_00 }),
    row({ date: '2026-12-05', narration: 'CHOWDECK ORDER', category: 'Food', amountKobo: 12_000_00 }),
    row({ date: '2026-12-06', narration: 'CHOWDECK ORDER', category: 'Food', amountKobo: 9_500_50 }),
    row({ date: '2026-12-07', narration: 'BOLT RIDE', category: 'Transport', amountKobo: 4_800_00 }),
    row({ date: '2026-12-08', narration: 'TRF TO ADAEZE OKONKWO', category: 'Other', amountKobo: 20_000_00 }),
    row({ date: '2026-12-09', narration: 'PIGGYVEST', purpose: 'savings', category: 'Savings', amountKobo: 50_000_00 }),
    row({ date: '2026-12-10', narration: null, purpose: null, category: null, amountKobo: 3_000_00 }),
    // November, same days and later
    row({ date: '2026-11-03', narration: 'CHOWDECK', category: 'Food', amountKobo: 10_000_00 }),
    row({ date: '2026-11-05', direction: 'credit', purpose: 'income', category: 'Salary', narration: 'NOV SALARY', amountKobo: 400_000_00 }),
    row({ date: '2026-11-20', narration: 'UBER', category: 'Transport', amountKobo: 30_000_00 }),
    // October
    row({ date: '2026-10-15', narration: 'SHOPRITE', category: 'Shopping', amountKobo: 25_000_00 }),
    // Another currency never mixes in
    row({ date: '2026-12-03', currency: 'USD', narration: 'NETFLIX', category: 'Bills', amountKobo: 15_00 }),
  ];
}

test('facts: totals, comparisons and series come from the ledger with naira formatting', () => {
  const facts = buildFacts({ rows: ledger(), scope: 'month', asOf: ASOF });
  assert.deepEqual(facts.period, { from: '2026-12-01', to: ASOF, days: 13, label: 'this month' });
  assert.equal(facts.totals.earned.text, '₦400,000');
  assert.equal(facts.totals.spent.text, '₦52,800.50');
  assert.equal(facts.totals.saved.text, '₦50,000');
  assert.equal(facts.totals.savingsRate, 13);
  assert.equal(facts.totals.previousSpent.text, '₦10,000'); // 1–13 Nov only
  assert.equal(facts.categories[0]!.name, 'Food');
  assert.equal(facts.categories[0]!.spent.text, '₦28,000.50');
  assert.equal(facts.categories[0]!.change, 180);
  assert.equal(facts.coverage.unresolvedCount, 1);
  assert.equal(facts.coverage.unresolved.text, '₦3,000');
  assert.deepEqual(facts.months.map(point => point.month), ['2026-10', '2026-11', '2026-12']);
  assert.equal(facts.months[1]!.spent.text, '₦40,000');
  assert.ok(facts.beats.includes('trend') && facts.beats.includes('categories') && facts.beats.includes('rhythm'));
  assert.ok(!facts.beats.includes('goals'));
});

test('facts: no narrations, references, account names or personal names leave in the fact sheet', () => {
  const json = JSON.stringify(buildFacts({ rows: ledger(), scope: 'quarter', asOf: ASOF }));
  for (const secret of ['ADAEZE', 'Adaeze', 'OKONKWO', 'REF-SECRET', 'GTBank', '1234', 'IKEJA', 'ACME']) assert.ok(!json.includes(secret), secret);
  const facts = buildFacts({ rows: ledger(), scope: 'month', asOf: ASOF });
  assert.deepEqual(facts.merchants.map(item => item.name), ['Chowdeck', 'Chicken Republic', 'Bolt']);
  assert.equal(facts.merchants[0]!.count, 2);
  assert.equal(knownMerchant('TRF TO JOHN'), null);
  assert.deepEqual(knownMerchant('POS PURCHASE CHICKEN REPUBLIC 0391'), { name: 'Chicken Republic', category: 'Food' });
});

test('facts: scopes, plans, personas and empty ledgers', () => {
  assert.deepEqual(scopeRange('week', ASOF).from, '2026-12-07');
  assert.equal(scopeRange('quarter', ASOF).from, '2026-10-01');
  assert.equal(scopeRange('year', ASOF).prevFrom, '2025-01-01');
  const plan = { cycle: 'Monthly' as const, start: '2026-12-01', end: '2026-12-01', repeat: true, income: '400000', lines: [{ name: 'Food', value: '100000', target: false }] };
  const facts = buildFacts({ rows: ledger(), scope: 'month', asOf: ASOF, plans: [plan] });
  assert.equal(facts.plan?.budget.text, '₦100,000');
  assert.equal(facts.plan?.usedShare, 53);
  assert.equal(facts.plan?.daysLeft, 19);
  assert.ok(facts.beats.includes('goals'));
  assert.ok(facts.personas.some(persona => persona.id === 'foodie'));
  const empty = buildFacts({ rows: [], scope: 'month', asOf: ASOF });
  assert.equal(empty.totals.spent.text, '₦0');
  assert.deepEqual(empty.beats, []);
  assert.deepEqual(empty.personas, []);
  assert.equal(empty.coverage.historyDays, 0);
});

test('guard: keeps verbatim figures, drops invented amounts, shorthand and percentages', () => {
  const facts = buildFacts({ rows: ledger(), scope: 'month', asOf: ASOF });
  const allowed = allowedValues(facts);
  assert.ok(sentenceIsGrounded('Oga! You don chop ₦28,000.50 for food.', allowed));
  assert.ok(sentenceIsGrounded('Food na 53% of your spending.', allowed));
  assert.ok(sentenceIsGrounded('Na ₦ 28,000.50 be that.', allowed));
  assert.ok(!sentenceIsGrounded('You spent ₦30,000 on food.', allowed));
  assert.ok(!sentenceIsGrounded('You spent ₦28k on food.', allowed));
  assert.ok(!sentenceIsGrounded('That is 47% of everything.', allowed));
  const result = groundStory({
    headline: 'Oga, food don chop your money', mood: 'warning',
    paragraphs: ['You spend ₦52,800.50 this month. You also spend ₦99,999 on vibes. Chop life!', 'Fake paragraph ₦1.'],
    beats: [{ id: 'categories', title: 'Where e go', caption: 'Food carry 53%.' }, { id: 'goals', caption: 'No plan.' }, { id: 'categories', caption: 'dupe' }],
    tips: [{ title: 'Cook', body: 'Cook at home <b>more</b>.' }],
  }, facts);
  assert.ok(result);
  assert.equal(result.story.paragraphs.length, 1);
  assert.equal(result.story.paragraphs[0], 'You spend ₦52,800.50 this month. Chop life!');
  assert.deepEqual(result.story.beats.map(beat => beat.id), ['categories']); // goals isn't charted, duplicates dropped
  assert.equal(result.story.tips[0]!.body, 'Cook at home more.');
  assert.equal(result.dropped, 2);
  assert.equal(groundStory({ headline: 'You spent ₦1,000,000!', paragraphs: ['ok.'] }, facts), null);
  assert.equal(groundStory('nonsense', facts), null);
  assert.equal(groundReply('You asked about ₦15,000. Food na ₦28,000.50.\n\nYou go spend ₦77,777 next week.', facts, [], [{ role: 'user', text: 'Can I spend ₦15,000?' }]),
    'You asked about ₦15,000. Food na ₦28,000.50.');
});

test('narrator: offline gists in Pidgin and English quote only grounded figures', () => {
  for (const scope of ['week', 'month', 'quarter', 'year'] as const) {
    const facts = buildFacts({ rows: ledger(), scope, asOf: ASOF });
    for (const tone of ['pidgin', 'english'] as const) {
      const story = offlineStory(facts, tone);
      const checked = groundStory(story, facts);
      assert.ok(checked, `${scope}/${tone}`);
      assert.equal(checked.dropped, 0, `${scope}/${tone}: ${JSON.stringify(story)}`);
      assert.ok(story.paragraphs.length >= 1);
    }
  }
  const facts = buildFacts({ rows: ledger(), scope: 'month', asOf: ASOF });
  assert.match(offlineStory(facts, 'pidgin').paragraphs.join(' '), /chop food/);
  assert.match(offlineReply('how much I spend on food?', facts, 'pidgin'), /Food: ₦28,000\.50/);
  assert.match(offlineReply('where is my money going', facts, 'english'), /Top three/);
  const empty = offlineStory(buildFacts({ rows: [], scope: 'month', asOf: ASOF }), 'pidgin');
  assert.match(empty.headline, /quiet/);
});

const sampleStory = (headline: string): Story => ({ headline, mood: 'steady', paragraphs: ['p'], beats: [], tips: [] });

test('store: SQLite history keeps metadata, newest first, capped, with comparisons', async t => {
  const f = await fixture(t);
  const store = new SqlBriefStore(f.db);
  const facts = buildFacts({ rows: ledger(), scope: 'month', asOf: ASOF });
  const older = makeBrief({ id: 'b1', createdAt: '2026-12-04T09:00:00.000Z', facts: { ...facts, period: { ...facts.period, to: '2026-12-04' }, totals: { ...facts.totals, spent: { kobo: 40_000_00, text: '₦40,000' } } }, story: sampleStory('Earlier'), tone: 'pidgin', source: 'ai', model: 'm' });
  const newer = makeBrief({ id: 'b2', createdAt: '2026-12-13T09:00:00.000Z', facts, story: sampleStory('Now'), tone: 'pidgin', source: 'offline', model: null });
  await store.save(f.profileId, older);
  await store.save(f.profileId, newer);
  const list = await store.list(f.profileId);
  assert.deepEqual(list.map(brief => brief.id), ['b2', 'b1']);
  assert.equal(list[1]!.metrics.spentKobo, 40_000_00);
  assert.equal(list[1]!.model, 'm');
  assert.equal(previousOf(list, 'month', list[0])?.id, 'b1');
  const history = digests(list, facts);
  assert.equal(history.length, 1); // the current window itself is skipped
  assert.equal(history[0]!.spent, '₦40,000');
  assert.equal(history[0]!.spentDifference, '₦12,800.50');
  assert.equal(history[0]!.spentDirection, 'up');
  // Offline gist can quote the comparison and stays grounded
  const story = offlineStory(facts, 'pidgin', history);
  assert.match(story.paragraphs.join(' '), /₦12,800\.50/);
  assert.equal(groundStory(story, facts, history)?.dropped, 0);
  for (let i = 0; i < MAX_BRIEFS + 5; i++) await store.save(f.profileId, { ...newer, id: `x${i}`, createdAt: `2027-01-01T00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z` });
  assert.equal((await store.list(f.profileId, 500)).length, MAX_BRIEFS);
  await store.clear(f.profileId);
  assert.equal((await store.list(f.profileId)).length, 0);
  const memory = new MemoryBriefStore();
  await memory.save('p', older); await memory.save('p', newer);
  assert.deepEqual((await memory.list('p')).map(brief => brief.id), ['b2', 'b1']);
});

const response = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('client: offline fallback when AI is off, unset, unreachable or ungrounded', async () => {
  const facts = buildFacts({ rows: ledger(), scope: 'month', asOf: ASOF });
  assert.equal(usableEndpoint('http://evil.example.com'), null);
  assert.equal(usableEndpoint('http://10.0.2.2:8787/'), 'http://10.0.2.2:8787');
  assert.equal(usableEndpoint('https://ai.spendi.app'), 'https://ai.spendi.app');
  const off = await fetchStory(facts, 'pidgin', [], { endpoint: 'https://x.test', appKey: null }, false);
  assert.equal(off.source, 'offline');
  const unset = await fetchStory(facts, 'pidgin', [], { endpoint: null, appKey: null }, true);
  assert.deepEqual([unset.source, unset.source === 'offline' && unset.reason], ['offline', 'not_configured']);
  const down = await fetchStory(facts, 'pidgin', [], { endpoint: 'https://x.test', appKey: null, fetchImpl: async () => { throw new Error('offline'); } }, true);
  assert.deepEqual([down.source, down.source === 'offline' && down.reason], ['offline', 'network']);
  const sent: { url: string; body: string; headers: Record<string, string> }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: String(init.body), headers: init.headers as Record<string, string> });
    return response(200, { story: { headline: 'Chop life no be crime', mood: 'warning', paragraphs: ['Food na ₦28,000.50.', 'You lost ₦5.'] }, model: 'test/model' });
  }) as typeof fetch;
  const ai = await fetchStory(facts, 'pidgin', [], { endpoint: 'https://x.test/', appKey: 'k', fetchImpl }, true);
  assert.equal(ai.source, 'ai');
  assert.deepEqual(ai.story.paragraphs, ['Food na ₦28,000.50.']);
  assert.equal(sent[0]!.url, 'https://x.test/v1/insights/story');
  assert.equal(sent[0]!.headers['x-spendi-app-key'], 'k');
  assert.ok(!sent[0]!.body.includes('ADAEZE'));
  const reply = await fetchReply({ facts, story: ai.story, history: [], turns: [{ role: 'user', text: 'food?' }], tone: 'english' },
    { endpoint: 'https://x.test', appKey: null, fetchImpl: (async () => response(200, { text: 'Only ₦99 left.', model: 'm' })) as typeof fetch }, true);
  assert.equal(reply.source, 'offline'); // ungrounded reply replaced by the offline answer
  assert.match(reply.text, /Food: ₦28,000\.50/);
});

function server(replies: string[], over: Partial<ServerConfig> = {}) {
  const calls: { model: string; instructions: string; input: { role: string; content: string }[]; store: boolean; text?: unknown; reasoning?: unknown }[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push(body);
    const next = replies.shift();
    if (next === undefined) return response(500, {});
    if (next === '400') return response(400, {});
    return response(200, { status: 'completed', output: [{ type: 'reasoning', content: [] }, { type: 'message', content: [{ type: 'output_text', text: next }] }] });
  }) as typeof fetch;
  const handle = createHandler({ apiKey: 'sk-test', storyModel: 'story/model', chatModel: 'chat/model', reasoningEffort: 'low', appKey: null, allowedOrigins: ['http://localhost:8082'],
    rateLimit: { requests: 100, windowMs: 60_000 }, fetchImpl, ...over });
  return { handle, calls };
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}, ip = '1.1.1.1') => ({ method: 'POST', path, headers, body: JSON.stringify(body), ip });

test('server: story route grounds model output, retries once, and never leaks the key', async () => {
  const facts: LifestyleFacts = buildFacts({ rows: ledger(), scope: 'month', asOf: ASOF });
  const good = JSON.stringify({ headline: 'Oga, food don chop ₦28,000.50', mood: 'warning', paragraphs: ['You spend ₦52,800.50 this month.'], beats: [{ id: 'trend', caption: 'November na ₦40,000.' }], tips: [] });
  const bad = '```json\n{"headline":"Big spender","mood":"alarm","paragraphs":["You spent ₦1,000,000.", "Food na ₦28,000.50."]}\n```';
  const { handle, calls } = server([bad, good]);
  const result = await handle(post('/v1/insights/story', { version: 1, tone: 'pidgin', facts, history: [] }, { origin: 'http://localhost:8082' }));
  assert.equal(result.status, 200);
  assert.equal(result.headers['access-control-allow-origin'], 'http://localhost:8082');
  const body = JSON.parse(result.body);
  assert.equal(body.story.headline, 'Oga, food don chop ₦28,000.50');
  assert.equal(body.model, 'story/model');
  assert.equal(calls.length, 2); // first reply had an invented figure, so it asked again
  assert.match(calls[1]!.input.at(-1)!.content, /Rewrite/);
  assert.match(calls[0]!.instructions, /Pidgin/);
  assert.equal(calls[0]!.store, false);
  assert.deepEqual(calls[0]!.reasoning, { effort: 'low' });
  assert.equal((calls[0]!.text as { format: { type: string; strict: boolean } }).format.type, 'json_schema');
  assert.ok(!result.body.includes('sk-test'));
  assert.deepEqual(parseJsonObject(bad), { headline: 'Big spender', mood: 'alarm', paragraphs: ['You spent ₦1,000,000.', 'Food na ₦28,000.50.'] });

  // A model that rejects the schema or reasoning setting is retried without them.
  const fallback = server(['400', good]);
  assert.equal((await fallback.handle(post('/v1/insights/story', { version: 1, tone: 'english', facts, history: [] }))).status, 200);
  assert.ok(fallback.calls[0]!.text && !fallback.calls[1]!.text && !fallback.calls[1]!.reasoning);
});

test('server: chat, validation, app key, rate limits and upstream errors', async () => {
  const facts = buildFacts({ rows: ledger(), scope: 'month', asOf: ASOF });
  const chat = { version: 1, tone: 'english', facts, story: null, history: [], turns: [{ role: 'user', text: 'Why is food high?' }] };
  const ok = server(['Food took ₦28,000.50, up 180% on the same days last month.\n\nAlso ₦4 on gum.']);
  const reply = await ok.handle(post('/v1/insights/chat', chat));
  assert.equal(reply.status, 200);
  assert.equal(JSON.parse(reply.body).text, 'Food took ₦28,000.50, up 180% on the same days last month.');
  assert.equal(ok.calls[0]!.model, 'chat/model');
  assert.equal((await ok.handle(post('/v1/insights/chat', { ...chat, turns: [{ role: 'assistant', text: 'hi' }] }))).status, 400);
  assert.equal((await ok.handle(post('/v1/insights/story', { ...chat, facts: { version: 2 } }))).status, 400);
  assert.equal((await ok.handle({ method: 'POST', path: '/v1/insights/story', headers: {}, body: '{', ip: 'x' })).status, 400);
  assert.equal((await ok.handle({ method: 'GET', path: '/health', headers: {}, body: '', ip: 'x' })).status, 200);
  assert.equal((await ok.handle({ method: 'GET', path: '/nope', headers: {}, body: '', ip: 'x' })).status, 404);

  const keyed = server([], { appKey: 'secret' });
  assert.equal((await keyed.handle(post('/v1/insights/chat', chat))).status, 401);
  assert.equal(keyed.calls.length, 0);

  let clock = 0;
  const limited = server(['a', 'b', 'c'], { rateLimit: { requests: 2, windowMs: 1000 }, now: () => clock });
  assert.equal((await limited.handle(post('/v1/insights/chat', chat))).status, 200);
  assert.equal((await limited.handle(post('/v1/insights/chat', chat))).status, 200);
  assert.equal((await limited.handle(post('/v1/insights/chat', chat))).status, 429);
  clock = 1500;
  assert.equal((await limited.handle(post('/v1/insights/chat', chat))).status, 200);

  const failing = server([]);
  const upstream = await failing.handle(post('/v1/insights/chat', chat));
  assert.equal(upstream.status, 502);
  assert.equal(JSON.parse(upstream.body).error, 'openai_500');
});

test('server: classify route sends only recipients, enforces categories and grounds answers', async () => {
  const request = { version: 1, categories: ['Food', 'Groceries'], items: [{ id: '0', recipient: 'Ayo Provision Store' }, { id: '1', recipient: 'John Okafor' }] };
  const reply = JSON.stringify({ results: [
    { id: '0', category: 'Groceries', confidence: 0.91 }, { id: '1', category: 'Unclassified', confidence: 1.4 },
    { id: '7', category: 'Food', confidence: 0.9 }, { id: '0', category: 'Food', confidence: 0.99 },
  ] });
  const { handle, calls } = server([reply], { classifyModel: 'gpt-5-mini-2025-08-07' });
  const result = await handle(post('/v1/classify', request));
  assert.equal(result.status, 200);
  const body = JSON.parse(result.body);
  assert.equal(body.model, 'gpt-5-mini-2025-08-07');
  assert.deepEqual(body.results, [{ id: '0', category: 'Groceries', confidence: 0.91 }, { id: '1', category: 'Unclassified', confidence: 1 }]);
  assert.equal(calls[0]!.model, 'gpt-5-mini-2025-08-07');
  assert.equal(calls[0]!.store, false);
  assert.deepEqual((calls[0]!.text as { format: { schema: { properties: { results: { items: { properties: { category: { enum: string[] } } } } } } } }).format.schema.properties.results.items.properties.category.enum, ['Food', 'Groceries', 'Unclassified']);
  assert.equal((await handle(post('/v1/classify', { ...request, items: [{ id: 'abc', recipient: 'x' }] }))).status, 400);
  assert.equal((await handle(post('/v1/classify', { ...request, categories: ['Unclassified'] }))).status, 400);
  assert.equal((await handle(post('/v1/classify', { ...request, items: Array.from({ length: 41 }, (_, i) => ({ id: String(i), recipient: 'Shop' })) }))).status, 400);
});
