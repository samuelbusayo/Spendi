import test from 'node:test';
import assert from 'node:assert/strict';
import type { TransactionRecord } from '../src/domain/types';
import type { Budget } from '../src/engine/budget';
import { budgetNotices, endOfLagosDay, hideNudge, planNudges, quietHours, SNOOZE_MS, visibleNudges } from '../src/notify/nudges';

let n = 0;
function row(patch: Partial<TransactionRecord>): TransactionRecord {
  n++;
  return {
    id: 'tx' + n, accountId: 'a', accountName: 'Bank', date: '2026-12-10', direction: 'debit', amountKobo: 100_000, currency: 'NGN',
    status: 'posted', reference: null, narration: 'Lunch', purpose: 'expense', category: 'Food', needsReview: 0, userEdited: 0,
    deferredUntil: null, classifiedBy: null, ...patch,
  };
}
// 1–31 Dec, ₦20,000 for Food and ₦10,000 for Transport.
const plan: Budget = { cycle: 'Monthly', start: '2026-12-01', end: '2026-12-01', repeat: true, income: '100000', lines: [
  { name: 'Food', value: '20000', target: false }, { name: 'Transport', value: '10000', target: false }, { name: 'Savings', value: '5000', target: true },
] };

test('no plan and a clean ledger means no nudges', () => {
  assert.deepEqual(planNudges({ rows: [row({})], plans: [], today: '2026-12-15' }), []);
});

test('a category over its limit raises an alert with the overspend', () => {
  const rows = [row({ amountKobo: 1_500_000 }), row({ amountKobo: 700_000, category: 'food ' })];
  const [first] = planNudges({ rows, plans: [plan], today: '2026-12-20' });
  assert.equal(first?.kind, 'budget_over');
  assert.deepEqual(first?.budget?.ids, rows.map(r=>r.id));
  assert.equal(first?.tone, 'alert');
  assert.equal(first?.title, 'Food budget exceeded');
  assert.match(first!.body, /₦22,000 of your ₦20,000 limit, ₦2,000 over with 11 days left/);
  assert.equal(first?.until, '2026-12-31');
  assert.doesNotMatch(first!.publicBody, /₦/);
});

test('80% used warns with a daily allowance', () => {
  const nudges = planNudges({ rows: [row({ amountKobo: 1_700_000 })], plans: [plan], today: '2026-12-21' });
  const near = nudges.find(x => x.kind === 'budget_near');
  assert.equal(near?.title, '85% of Food used');
  // ₦3,000 left over 11 days including today.
  assert.match(near!.body, /₦3,000 left of ₦20,000, 10 days left in this plan\. About ₦272 a day/);
});

test('pace projects overspend only once enough of the period has passed', () => {
  const rows = [row({ category: 'Transport', amountKobo: 400_000, date: '2026-12-03' })];
  assert.equal(planNudges({ rows, plans: [plan], today: '2026-12-05' }).length, 0, 'too early to judge');
  const [pace] = planNudges({ rows, plans: [plan], today: '2026-12-09' });
  assert.equal(pace?.kind, 'budget_pace');
  assert.match(pace!.body, /about ₦13,778 by 31 Dec 2026, ₦3,778 over your ₦10,000 limit/);
  assert.equal(planNudges({ rows, plans: [plan], today: '2026-12-20' }).length, 0, 'on pace later in the month');
});

test('targets, other currencies, pending rows and other periods never count', () => {
  const rows = [
    row({ category: 'Savings', amountKobo: 9_000_000 }), row({ currency: 'USD', amountKobo: 9_000_000 }),
    row({ status: 'pending', amountKobo: 9_000_000 }), row({ date: '2026-11-30', amountKobo: 9_000_000 }),
  ];
  assert.deepEqual(planNudges({ rows, plans: [plan], today: '2026-12-20' }), []);
});

test('unlabelled transactions ask for review, one at a time or as a backlog', () => {
  const one = row({ narration: null, amountKobo: 250_050 });
  const [single] = planNudges({ rows: [one], plans: [], today: '2026-12-10' });
  assert.equal(single?.title, 'What was this payment for?');
  assert.equal(single?.action.transactionId, one.id);
  assert.match(single!.body, /₦2,500\.50 out on 10 Dec 2026/);

  const backlog = [row({ category: null, date: '2026-12-01' }), row({ purpose: null }), row({ narration: null, direction: 'credit' }),
    row({ narration: null, deferredUntil: '2026-12-20' }), row({ narration: null, direction: null })];
  const debits=backlog.slice(0,2);
  assert.equal(planNudges({rows:debits,plans:[],today:'2026-12-10'})[0]?.title,'Where did ₦2,000 go?');
  const mixed=planNudges({rows:[...debits,row({currency:'USD',category:null})],plans:[],today:'2026-12-10'})[0]!;
  assert.doesNotMatch(mixed.title+mixed.body,/₦/);
  const [many] = planNudges({ rows: backlog, plans: [], today: '2026-12-10' });
  assert.equal(many?.title, 'Recognise these 3 transactions?');
  assert.equal(many?.action.transactionId, undefined);
  assert.equal(many?.tone, 'warning', 'oldest is over a week old');
  assert.match(many!.body, /₦2,000 out and ₦1,000 in. Add a label to each\. The oldest is from 1 Dec 2026/);
});

test('budget alerts outrank review and mention unlabelled spending', () => {
  const rows = [row({ amountKobo: 1_700_000 }), row({ narration: null, amountKobo: 50_000 })];
  const nudges = planNudges({ rows, plans: [plan], today: '2026-12-21' });
  assert.deepEqual(nudges.map(x => x.kind), ['budget_near', 'review']);
  assert.match(nudges[0]!.body, /₦500 of spending is still unlabelled/);
});

test('a growing backlog asks again the same day; a worse threshold shows despite dismissal', () => {
  const now = Date.parse('2026-12-21T10:00:00+01:00');
  const [near] = planNudges({ rows: [row({ amountKobo: 1_700_000 })], plans: [plan], today: '2026-12-21' });
  let memory = hideNudge({}, near!, 'dismiss', now);
  assert.equal(memory[near!.key], endOfLagosDay('2026-12-31'));
  const over = planNudges({ rows: [row({ amountKobo: 2_100_000 })], plans: [plan], today: '2026-12-21' });
  assert.equal(visibleNudges(over, memory, now)[0]?.kind, 'budget_over');

  const small = planNudges({ rows: [row({ narration: null })], plans: [], today: '2026-12-21' });
  memory = hideNudge(memory, small[0]!, 'dismiss', now);
  assert.equal(visibleNudges(small, memory, now).length, 0);
  const grown = planNudges({ rows: [1, 2, 3].map(() => row({ narration: null })), plans: [], today: '2026-12-21' });
  assert.equal(visibleNudges(grown, memory, now).length, 1);
  assert.equal(visibleNudges(small, memory, endOfLagosDay('2026-12-21')).length, 1, 'tomorrow the key has expired');
});

test('snooze hides for a few hours and expired entries are pruned', () => {
  const now = Date.parse('2026-12-21T10:00:00+01:00');
  const [review] = planNudges({ rows: [row({ narration: null })], plans: [], today: '2026-12-21' });
  const memory = hideNudge({ stale: now - 1 }, review!, 'snooze', now);
  assert.deepEqual(Object.keys(memory), [review!.key]);
  assert.equal(memory[review!.key], now + SNOOZE_MS);
  assert.equal(visibleNudges([review!], memory, now + SNOOZE_MS).length, 1);
});

test('only over and near budget nudges become inbox notices, without amounts in public text', () => {
  const rows = [row({ amountKobo: 2_100_000 }), row({ category: 'Transport', amountKobo: 900_000 }), row({ narration: null })];
  const notices = budgetNotices(planNudges({ rows, plans: [plan], today: '2026-12-21' }));
  assert.deepEqual(notices.map(x => x.title), ['Food budget exceeded', '90% of Transport used']);
  assert.ok(notices.every(x => x.kind === 'budget_alert' && !x.publicBody.includes('₦')));
});

test('quiet hours follow Lagos time', () => {
  assert.equal(quietHours(new Date('2026-12-21T20:30:00Z')), true, '21:30 Lagos');
  assert.equal(quietHours(new Date('2026-12-21T05:59:00Z')), true, '06:59 Lagos');
  assert.equal(quietHours(new Date('2026-12-21T06:00:00Z')), false, '07:00 Lagos');
});

test('an exact limit is reached, with no private transaction details in notices', () => {
  const nudges = planNudges({rows:[row({amountKobo:2_000_000})],plans:[plan],today:'2026-12-31'});
  const [notice] = budgetNotices(nudges);
  assert.equal(notice?.title, 'Food limit reached');
  assert.doesNotMatch(notice!.publicBody, /over/);
  assert.ok(!('budget' in notice!));
});
