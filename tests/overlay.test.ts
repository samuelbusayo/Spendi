import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './ledgerFixture';
import { PlanStore } from '../src/db/plan';
import { SummaryService } from '../src/engine/summary';
import { lagosDate } from '../src/domain/validation';
import { NotificationService } from '../src/notify/service';
import { Preferences } from '../src/settings/preferences';
import type { TransactionRecord } from '../src/domain/types';
import type { Budget } from '../src/engine/budget';
import type { InboxItem } from '../src/notify/inbox';
import { planNudges, SNOOZE_MS } from '../src/notify/nudges';
import { applyEvents, chooseCard, dailyCard, OVERLAY_DEFAULTS, pendingOpen, showBefore, type OverlayEvent, type OverlayInput } from '../src/notify/overlay';

let n = 0;
const row = (patch: Partial<TransactionRecord>): TransactionRecord => ({
  id: 'o' + ++n, accountId: 'a', accountName: 'Bank', date: '2026-12-21', direction: 'debit', amountKobo: 100_000, currency: 'NGN',
  status: 'posted', reference: null, narration: 'Lunch', purpose: 'expense', category: 'Food', needsReview: 0, userEdited: 0,
  deferredUntil: null, classifiedBy: null, ...patch,
});
const plan: Budget = { cycle: 'Monthly', start: '2026-12-01', end: '2026-12-01', repeat: true, income: '100000', lines: [{ name: 'Food', value: '20000', target: false }] };
const today = '2026-12-21';
const at = (time: string) => Date.parse(`${today}T${time}:00+01:00`);
const input = (rows: TransactionRecord[], patch: Partial<OverlayInput> = {}): OverlayInput => ({
  settings: { ...OVERLAY_DEFAULTS, on: true, amounts: true }, state: {}, memory: {}, inbox: [], links: [], rows,
  nudges: planNudges({ rows, plans: [plan], today }), today, now: at('12:00'), ...patch,
});
const over = [row({ amountKobo: 2_200_000 })];
const unlabelled = [row({ narration: null, amountKobo: 250_000 })];

test('home cards are off until the user turns them on, and rest at night', () => {
  assert.equal(chooseCard(input(over, { settings: OVERLAY_DEFAULTS })), null);
  assert.equal(chooseCard(input(over, { now: at('21:30') })), null);
  assert.equal(chooseCard(input(over, { now: at('06:30') })), null);
  assert.equal(chooseCard(input(over))?.title, '₦2,000 over on Food');
});

test('hidden amounts never reach the card, whichever kind it is', () => {
  const hidden = { ...OVERLAY_DEFAULTS, on: true };
  const bill = { id: 'b', kind: 'bill_due', dedupeKey: 'bill:1', title: 'Rent due tomorrow', body: 'Rent: ₦50,000', publicBody: 'Rent is due soon.', createdAt: new Date(at('11:00')).toISOString(), deliveredAt: null, readAt: null } as InboxItem;
  const cards = [
    chooseCard(input(over, { settings: hidden })),
    chooseCard(input([row({ amountKobo: 1_700_000 })], { settings: hidden })),
    chooseCard(input(unlabelled, { settings: hidden })),
    chooseCard(input([...unlabelled, ...unlabelled.map(r => ({ ...r, id: 'x' }))], { settings: hidden })),
    chooseCard(input([], { settings: hidden, inbox: [bill] })),
    chooseCard(input([row({})], { settings: hidden, now: at('19:00') })),
  ];
  for (const card of cards) { assert.ok(card); assert.doesNotMatch(card.title + card.body, /₦/); }
});

test('budget alerts come first and each topic can be switched off', () => {
  const rows = [...over, ...unlabelled];
  assert.equal(chooseCard(input(rows))?.label, 'Budget alert');
  const review = chooseCard(input(rows, { settings: { ...OVERLAY_DEFAULTS, on: true, budget: false } }));
  assert.equal(review?.target, 'review');
  assert.equal(review?.transactionId, unlabelled[0]!.id);
  assert.equal(chooseCard(input(rows, { settings: { ...OVERLAY_DEFAULTS, on: true, budget: false, review: false } })), null);
});

test('at most three cards a day, two hours apart, and never the same one twice', () => {
  const key = chooseCard(input(over))!.key;
  assert.equal(chooseCard(input(over, { state: { other: at('11:00') } })), null, 'too soon');
  assert.ok(chooseCard(input(over, { state: { other: at('09:00') } })));
  assert.equal(chooseCard(input(over, { state: { [key]: at('08:00') } })), null, 'already shown');
  assert.equal(chooseCard(input(over, { state: { a: at('07:10'), b: at('08:00'), c: at('09:00') } })), null, 'daily cap');
});

test('the daily update waits for evening and says nothing when nothing is recorded', () => {
  const rows = [row({ amountKobo: 650_000 }), row({ category: 'Transport', amountKobo: 200_000 }), row({ narration: null })];
  assert.equal(dailyCard(rows, [], today, true)?.title, '₦8,500 spent today');
  assert.equal(dailyCard(rows, [], today, true)?.body, 'Mostly Food. 1 more still needs a label.');
  assert.equal(dailyCard([row({ date: '2026-12-20' })], [], today, true), null);
  const settings = { ...OVERLAY_DEFAULTS, on: true, review: false };
  assert.equal(chooseCard(input(rows, { settings, now: at('12:00') })), null);
  assert.equal(chooseCard(input(rows, { settings, now: at('18:30') }))?.key, `day:${today}`);
});

test('taps on the card carry over to the app', () => {
  const now = at('12:05');
  const event = (type: OverlayEvent['type'], key: string, patch: Partial<OverlayEvent> = {}): OverlayEvent =>
    ({ type, key, until: today, profileId: 'p', target: 'review', at: at('12:00'), ...patch });
  const next = applyEvents([event('shown', 'k'), event('later', 'k'), event('dismiss', 'd')], {}, { old: now - 25 * 3_600_000 }, now);
  assert.deepEqual(next.state, { k: at('12:00') });
  assert.equal(next.memory.k, at('12:00') + SNOOZE_MS);
  assert.ok(next.memory.d! > at('23:59'));
  assert.equal(pendingOpen([event('open', 'k')], 'p', now)?.key, 'k');
  assert.equal(pendingOpen([event('open', 'k')], 'someone-else', now), null);
  assert.equal(pendingOpen([event('open', 'k', { at: at('11:00') })], 'p', now), null, 'stale tap');
});

test('a card waiting for unlock expires in two hours or at quiet time', () => {
  assert.equal(showBefore(at('12:00'), today), at('14:00'));
  assert.equal(showBefore(at('20:30'), today), at('21:00'));
});

test('a budget alert shown on the Home Screen is not repeated as an Android notification', async t => {
  const f = await fixture(t);
  const day = lagosDate();
  await f.ledger.saveBatch(f.profileId, [f.candidate({ date: day, amountKobo: 2_200_000 })]);
  await new Preferences(f.db).set(f.profileId, 'journey', { plans: [{ ...plan, start: day, end: day }] });
  const rows = await f.ledger.listTransactions(f.profileId);
  const sent: string[][] = [];
  const service = () => new NotificationService(f.db, f.ledger, new SummaryService(f.db, f.ledger, new PlanStore(f.db, randomUUID)), randomUUID,
    async items => { sent.push(items.map(i => i.kind)); return items.map(i => i.id); });
  const noon = new Date(`${day}T12:00:00+01:00`);
  const key = planNudges({ rows, plans: [{ ...plan, start: day, end: day }], today: day })[0]!.key;
  const { added } = await service().run(f.profileId, day, [], rows, { background: true, now: noon, overlay: async () => key });
  assert.ok(added.some(item => item.dedupeKey === key), 'still kept in the inbox');
  assert.ok(!sent.flat().includes('budget_alert'));
  await f.db.runAsync('DELETE FROM notifications');
  await service().run(f.profileId, day, [], rows, { background: true, now: noon, overlay: async () => { throw new Error('no window'); } });
  assert.ok(sent.flat().includes('budget_alert'), 'falls back to a notification');
});
