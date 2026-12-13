import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { zlibSync } from 'fflate';
import { fixture } from './ledgerFixture';
import { classify, merchantKey } from '../src/engine/classify';
import { addMonths } from '../src/engine/dates';
import { forecastGoal, monthlySchedule, type GoalPlan } from '../src/engine/goals';
import { inferIncome } from '../src/engine/income';
import { safeToSpend } from '../src/engine/safeToSpend';
import { summarizePeriod } from '../src/engine/analytics';
import { formatMoney } from '../src/engine/format';
import { PlanStore } from '../src/db/plan';
import { SummaryService } from '../src/engine/summary';
import { answer, amountInQuestion } from '../src/engine/chat';
import { buildAiPayload, explain } from '../src/engine/ai';
import { NotificationService } from '../src/notify/service';
import { parseCsv } from '../src/import/csv';
import { parseStatementLines } from '../src/import/statement';
import { extractPdfLines } from '../src/import/pdfText';
import { StatementImporter } from '../src/import/importer';
import { ImportError } from '../src/import/types';
import type { TransactionRecord } from '../src/domain/types';

const row = (over: Partial<TransactionRecord>): TransactionRecord => ({
  id: randomUUID(), accountId: null, accountName: null, date: '2026-11-01', direction: 'debit', amountKobo: 100_00, currency: 'NGN',
  status: 'posted', reference: null, narration: 'x', purpose: 'expense', category: 'Other', needsReview: 0, userEdited: 0, deferredUntil: null, classifiedBy: 'default', ...over,
});

test('classification: user rules, merchant keywords, direction defaults, no guessing without narration', () => {
  assert.equal(merchantKey('POS PURCHASE CHOWDECK 0391 LAGOS NG'), 'chowdeck');
  assert.deepEqual(classify({ narration: 'POS CHOWDECK 0391', direction: 'debit', purpose: null, category: null }), { purpose: 'expense', category: 'Food', by: 'system_rule' });
  assert.equal(classify({ narration: 'NOV SALARY ACME', direction: 'credit', purpose: null, category: null }).category, 'Salary');
  assert.equal(classify({ narration: 'PiggyVest top up', direction: 'debit', purpose: null, category: null }).purpose, 'savings');
  assert.equal(classify({ narration: 'TRF TO JOHN', direction: 'debit', purpose: null, category: null }).by, 'default');
  assert.equal(classify({ narration: null, direction: 'debit', purpose: null, category: null }).purpose, null);
  const user = classify({ narration: 'POS CHOWDECK', direction: 'debit', purpose: null, category: null }, [{ pattern: 'chowdeck', direction: 'debit', purpose: 'expense', category: 'Eating out' }]);
  assert.equal(user.category, 'Eating out');
  // A credit never becomes an expense, even if the user rule says so for debits.
  assert.equal(classify({ narration: 'CHOWDECK REFUND', direction: 'credit', purpose: 'refund', category: null }).purpose, 'refund');
});

test('B2: distinct source records never overwrite one another by reference', async t => {
  const f = await fixture(t);
  const sms = f.candidate({ reference: 'NIP000123456789', narration: null, purpose: null, category: null });
  const first = await f.ledger.saveBatch(f.profileId, [sms]);
  assert.equal(first.added, 1);
  const gmailSource = await f.ledger.ensureSource(f.profileId, 'csv', 'Other channel');
  const mail = f.candidate({ sourceId: gmailSource, reference: 'NIP000123456789', narration: 'POS BOLT RIDE', purpose: null, category: null, date: '2026-11-02' });
  const second = await f.ledger.saveBatch(f.profileId, [mail]);
  assert.equal(second.added, 1);
  const original = await f.ledger.getTransaction(f.profileId, first.transactionIds[0]!);
  assert.equal(original?.narration, null);
  assert.equal(original?.needsReview, 1);
  assert.equal((await f.ledger.saveBatch(f.profileId, [mail])).matched, 1);
  assert.equal((await f.ledger.listTransactions(f.profileId)).length, 2);
  // Same reference but a different amount is a different movement.
  assert.equal((await f.ledger.saveBatch(f.profileId, [f.candidate({ reference: 'NIP000123456789', amountKobo: 999 })])).added, 1);
  // Short references never merge; identical purchases stay separate.
  const a = await f.ledger.saveBatch(f.profileId, [f.candidate({ reference: '123' }), f.candidate({ reference: '123' })]);
  assert.equal(a.added, 2);
});

test('A4: saved correction persists, learns a rule, and survives later imports', async t => {
  const f = await fixture(t);
  const saved = await f.ledger.saveBatch(f.profileId, [
    f.candidate({ narration: 'TRF TO MAMA NKECHI', purpose: null, category: null, reference: 'REF0000000001' }),
    f.candidate({ narration: 'TRF TO MAMA NKECHI 2', purpose: null, category: null }),
    f.candidate({ narration: null, purpose: null, category: null }),
  ]);
  const [first, second, blank] = saved.transactionIds as [string, string, string];
  const result = await f.ledger.updateTransaction(f.profileId, first, { purpose: 'expense', category: 'Food' }, { remember: true });
  assert.equal(result.relabelled, 1);
  assert.equal((await f.ledger.getTransaction(f.profileId, second))!.category, 'Food');
  // New imports use the learned rule.
  const later = await f.ledger.saveBatch(f.profileId, [f.candidate({ narration: 'TRF TO MAMA NKECHI', purpose: null, category: null })]);
  assert.equal((await f.ledger.getTransaction(f.profileId, later.transactionIds[0]!))!.classifiedBy, 'user_rule');
  // Another channel reporting the edited row cannot overwrite the user's choice.
  const other = await f.ledger.ensureSource(f.profileId, 'pdf', 'Statement');
  await f.ledger.saveBatch(f.profileId, [f.candidate({ sourceId: other, reference: 'REF0000000001', narration: 'SOMETHING ELSE', purpose: null, category: null })]);
  assert.equal((await f.ledger.getTransaction(f.profileId, first))!.category, 'Food');
  // Missing narration: defer hides it, describing resolves it.
  await f.ledger.deferReview(f.profileId, blank, '2026-12-20');
  assert.ok(!(await f.ledger.listReviews(f.profileId, '2026-12-12')).some(item => item.transaction.id === blank));
  assert.ok((await f.ledger.listReviews(f.profileId, '2026-12-20')).some(item => item.transaction.id === blank));
  await assert.rejects(f.ledger.updateTransaction(f.profileId, blank, { narration: 'Lunch', purpose: 'expense' }), /category/);
  await assert.rejects(f.ledger.updateTransaction(f.profileId, blank, { purpose: 'income' }), /direction/);
  await f.ledger.updateTransaction(f.profileId, blank, { narration: 'Lunch', purpose: 'expense', category: 'Food' });
  assert.equal((await f.ledger.getTransaction(f.profileId, blank))!.needsReview, 0);
});

test('review saves an unknown direction with the description and category', async t => {
  const f = await fixture(t);
  const result = await f.ledger.saveBatch(f.profileId, [f.candidate({
    direction: null, purpose: null, category: null, narration: null,
  })]);
  const id = result.transactionIds[0]!;
  const before = await f.ledger.getTransaction(f.profileId, id);
  assert.equal(before?.direction, null);
  assert.equal(before?.needsReview, 1);
  await f.ledger.updateTransaction(f.profileId, id, {
    direction: 'credit', narration: 'Consulting', purpose: 'income', category: 'Freelance',
  });
  const saved = await f.ledger.getTransaction(f.profileId, id);
  assert.equal(saved?.direction, 'credit');
  assert.equal(saved?.category, 'Freelance');
  assert.equal(saved?.needsReview, 0);
});

test('refund link: suggested, confirmed, applied once and capped at the original', async t => {
  const f = await fixture(t);
  const buy = await f.ledger.saveBatch(f.profileId, [f.candidate({ amountKobo: 10_000_00, narration: 'JUMIA ORDER', purpose: null, category: null, date: '2026-11-03' })]);
  const refund = await f.ledger.saveBatch(f.profileId, [f.candidate({ direction: 'credit', amountKobo: 4_000_00, narration: 'JUMIA REFUND', purpose: 'refund', category: null, date: '2026-11-05' })]);
  const reviews = await f.ledger.listReviews(f.profileId, '2026-11-30');
  const item = reviews.find(entry => entry.transaction.id === refund.transactionIds[0])!;
  assert.ok(item.reasons.includes('link_refund'));
  assert.equal(item.links[0]!.targetId, buy.transactionIds[0]);
  let rows = await f.ledger.listTransactions(f.profileId);
  let links = await f.ledger.listLinks(f.profileId);
  assert.equal(summarizePeriod(rows, links, 'NGN', '2026-11-01', '2026-11-30').spentKobo, 10_000_00);
  await f.ledger.resolveLink(f.profileId, item.links[0]!.id, true);
  rows = await f.ledger.listTransactions(f.profileId);
  links = await f.ledger.listLinks(f.profileId);
  const summary = summarizePeriod(rows, links, 'NGN', '2026-11-01', '2026-11-30');
  assert.equal(summary.spentKobo, 6_000_00);
  assert.equal(summary.categories.find(entry => entry.category === 'Shopping')!.spentKobo, 6_000_00);
  assert.equal(summary.earnedKobo, 0);
});

test('own-account transfer pair is suggested, and confirmed transfers leave spending and income', async t => {
  const f = await fixture(t);
  const savingsAccount = await f.ledger.createAccount(f.profileId, 'Kuda ••9999', 'NGN');
  await f.ledger.saveBatch(f.profileId, [f.candidate({ amountKobo: 50_000_00, narration: 'TRF', purpose: null, category: null })]);
  const credit = await f.ledger.saveBatch(f.profileId, [f.candidate({ accountId: savingsAccount, direction: 'credit', amountKobo: 50_000_00, narration: 'TRF FROM GTB', purpose: null, category: null })]);
  const review = (await f.ledger.listReviews(f.profileId, '2026-11-30')).find(entry => entry.transaction.id === credit.transactionIds[0])!;
  assert.ok(review.reasons.includes('possible_own_transfer'));
  await f.ledger.resolveLink(f.profileId, review.links[0]!.id, true);
  const s = summarizePeriod(await f.ledger.listTransactions(f.profileId), await f.ledger.listLinks(f.profileId), 'NGN', '2026-11-01', '2026-11-30');
  assert.equal(s.spentKobo, 0);
  assert.equal(s.earnedKobo, 0);
  assert.equal(s.ownTransfers.outKobo, 50_000_00);
});

test('analytics excludes pending/failed rows and keeps unresolved rows outside categories', () => {
  const rows = [
    row({ amountKobo: 500_00, category: 'Food' }),
    row({ amountKobo: 700_00, status: 'pending' }),
    row({ amountKobo: 900_00, status: 'failed' }),
    row({ amountKobo: 300_00, narration: null, purpose: null, category: null }),
    row({ direction: 'credit', purpose: 'income', category: 'Salary', amountKobo: 1_000_00 }),
    row({ direction: 'debit', purpose: 'savings', category: 'Savings', amountKobo: 200_00 }),
    row({ currency: 'USD', amountKobo: 50_00 }),
  ];
  const s = summarizePeriod(rows, [], 'NGN', '2026-11-01', '2026-11-30');
  assert.equal(s.spentKobo, 500_00);
  assert.equal(s.earnedKobo, 1_000_00);
  assert.equal(s.unresolved.debitKobo, 300_00);
  assert.equal(s.savings.outKobo, 200_00);
  assert.deepEqual(s.excluded, { pending: 1, failed: 1, reversed: 0, unknownStatus: 0 });
  assert.equal(formatMoney(1_250_000), '₦12,500');
  assert.equal(formatMoney(1_250_050), '₦12,500.50');
});

test('payday inference finds a monthly salary and a volatility buffer', () => {
  const rows = ['2026-08-25', '2026-09-25', '2026-10-24', '2026-11-25'].map(date => row({ date, direction: 'credit', purpose: 'income', category: 'Salary', amountKobo: 300_000_00 }));
  rows.push(row({ date: '2026-11-03', direction: 'credit', purpose: 'income', category: 'Other income', amountKobo: 5_000_00 }));
  for (const date of ['2026-09-10', '2026-10-10', '2026-11-10', '2026-12-05']) rows.push(row({ date, amountKobo: 40_000_00, category: 'Food' }));
  const profile = inferIncome(rows, 'NGN', '2026-12-12');
  assert.equal(profile.cadence, 'monthly');
  assert.equal(profile.nextPayday, '2026-12-25');
  assert.equal(profile.confidence, 'high');
  assert.equal(profile.expectedAmountKobo, 300_000_00);
  assert.ok(profile.bufferKobo > 0);
  const none = inferIncome([], 'NGN', '2026-12-12');
  assert.equal(none.confidence, 'none');
  assert.equal(none.nextPayday, '2026-12-31');
});

test('goal schedule clamps month ends and forecasts behind, shortfall and missed deadline', () => {
  assert.deepEqual(monthlySchedule('2026-12-31', '2027-03-31', 31), ['2027-01-31', '2027-02-28', '2027-03-31']);
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  const goal: GoalPlan = { id: 'g', name: 'Rent', kind: 'rent', targetKobo: 1_200_000_00, currency: 'NGN', deadline: '2027-12-01',
    schedule: monthlySchedule('2026-12-01', '2027-11-30', 1), recurrence: 'yearly', status: 'active' };
  const contributions = [{ id: 'c1', goalId: 'g', amountKobo: 50_000_00, date: '2027-01-01', transactionId: null }];
  const f = forecastGoal(goal, contributions, '2027-02-15', 60_000_00);
  assert.equal(f.status, 'behind');
  assert.equal(f.expectedByNowKobo, Math.round(1_200_000_00 * 2 / 11));
  assert.equal(f.remainingDates, 9);
  assert.equal(f.nextRequiredKobo, Math.ceil((1_200_000_00 - 50_000_00) / 9));
  assert.ok(f.shortfallKobo > 0);
  assert.equal(f.missedDates.length, 2);
  assert.equal(forecastGoal(goal, contributions, '2027-12-05', null).status, 'missed_deadline');
  assert.equal(forecastGoal(goal, [{ ...contributions[0]!, amountKobo: 1_200_000_00 }], '2027-02-15', null).status, 'complete');
});

test('safe-to-spend protects bills, instalments and buffer once; asks for balance', () => {
  const accounts = [{ id: 'a', name: 'GTB', currency: 'NGN', balanceKobo: 100_000_00, balanceAsOf: '2026-12-11T10:00:00Z' }];
  const rows = [row({ accountId: 'a', date: '2026-12-12', amountKobo: 2_000_00 })];
  const result = safeToSpend({
    asOf: '2026-12-12', currency: 'NGN', accounts, rows, nextPayday: '2026-12-22', bufferKobo: 10_000_00, typicalDailySpendKobo: 3_000_00,
    bills: [{ id: 'b', name: 'DSTV', amountKobo: 15_000_00, currency: 'NGN', dueDate: '2026-12-15', recurrence: 'monthly', paidTransactionId: null }],
    instalments: [{ goalId: 'g', name: 'Rent', amountKobo: 20_000_00, date: '2026-12-20' }],
  });
  // liquid 100k - 2k today = 98k; +2k today's spend back; - 15k - 20k - 10k = 55k over 10 days.
  assert.equal(result.liquidKobo, 98_000_00);
  assert.equal(result.dailyKobo, 5_500_00);
  assert.equal(result.remainingTodayKobo, 3_500_00);
  assert.equal(result.status, 'ok');
  const none = safeToSpend({ asOf: '2026-12-12', currency: 'NGN', accounts: [], rows, bills: [], instalments: [], nextPayday: '2026-12-22', bufferKobo: 0, typicalDailySpendKobo: 0 });
  assert.equal(none.status, 'needs_balance');
  const over = safeToSpend({ asOf: '2026-12-12', currency: 'NGN', accounts, rows: [], bills: [], instalments: [{ goalId: 'g', name: 'Rent', amountKobo: 200_000_00, date: '2026-12-13' }], nextPayday: '2026-12-22', bufferKobo: 0, typicalDailySpendKobo: 0 });
  assert.equal(over.status, 'overcommitted');
  assert.equal(over.shortfallKobo, 100_000_00);
});

test('CSV import: preamble, day-first dates, debit/credit, balance check, idempotent re-import', async t => {
  const csv = '﻿Account Name,Tobi\r\nAccount No,0123\r\n\r\nTrans Date,Reference,Narration,Debit,Credit,Balance\r\n'
    + '01/11/2026,,Opening Balance,,,"10,000.00"\r\n'
    + '02/11/2026,NIP998877665544,"POS BOLT, LAGOS","1,500.00",,"8,500.00"\r\n'
    + '03/11/2026,,TRF FROM ADE,,"20,000.00","28,500.00"\r\n'
    + '03/11/2026,,POS BOLT,"1,500.00",,"27,000.00"\r\n'
    + '03/11/2026,,POS BOLT,"1,500.00",,"25,500.00"\r\n'
    + 'bad,,X,1.00,,\r\n';
  const preview = parseCsv(csv);
  assert.equal(preview.rows.length, 4);
  assert.equal(preview.errors.length, 1);
  assert.equal(preview.rows[0]!.narration, 'POS BOLT, LAGOS');
  assert.deepEqual(preview.balanceMismatches, []);
  assert.equal(preview.repeatedRows, 0); // balances differ, so they are different rows
  assert.ok(preview.rows.every(item => item.balanceVerified));
  assert.equal(preview.closingBalanceKobo, 25_500_00);
  const signed = parseCsv('Date,Description,Amount\n2026-11-02,Bolt,-1500\n2026-11-03,Salary,200000\n2026-11-03,Bolt,-1500\n2026-11-03,Bolt,-1500\n');
  assert.deepEqual(signed.rows.map(item => item.direction), ['debit', 'credit', 'debit', 'debit']);
  assert.equal(signed.repeatedRows, 1);
  assert.throws(() => parseCsv('a,b\n1,2'), ImportError);

  const f = await fixture(t);
  const importer = new StatementImporter(f.ledger);
  const first = await importer.commit(f.profileId, await importer.preview(f.profileId, { kind: 'csv', text: csv }), { accountId: f.accountId });
  assert.equal(first.added, 4);
  const again = await importer.preview(f.profileId, { kind: 'csv', text: csv });
  assert.deepEqual(again.rows, preview.rows);
  assert.equal((await importer.commit(f.profileId, again, { accountId: f.accountId })).matched, 4);
  const signedResult = await importer.commit(f.profileId, signed, { accountId: f.accountId });
  assert.equal(signedResult.added, 4); // repeated identical purchases kept
  const balance = await f.db.getFirstAsync<{ balance_kobo: number }>('SELECT balance_kobo FROM accounts WHERE id = ?', f.accountId);
  assert.equal(balance?.balance_kobo, 25_500_00);
});

test('statement text: amount+balance direction from running balance, newest-first order, wrapped lines', () => {
  const preview = parseStatementLines([
    'Date        Description                 Amount       Balance',
    '05-Nov-2026  POS CHOWDECK LAGOS          2,000.00     46,000.00',
    '             FOOD ORDER',
    '04-Nov-2026  SALARY NOV ACME             40,000.00    48,000.00',
    '03-Nov-2026  SMS ALERT CHARGES           100.00       8,000.00',
    'Opening Balance                                       8,100.00',
  ]);
  assert.equal(preview.rows.length, 3);
  assert.deepEqual(preview.rows.map(item => item.direction), ['debit', 'credit', 'debit']);
  assert.equal(preview.rows[0]!.narration, 'POS CHOWDECK LAGOS FOOD ORDER');
  assert.deepEqual(preview.balanceMismatches, []);
  const three = parseStatementLines(['Trans Date  Value Date  Narration  Debit  Credit  Balance', '01/11/2026 01/11/2026 ATM WDL 5,000.00 0.00 95,000.00']);
  assert.equal(three.rows[0]!.direction, 'debit');
});

function makePdf(lines: string[]): Uint8Array {
  const content = `BT /F1 10 Tf ${lines.map((line, index) => `1 0 0 1 40 ${700 - index * 14} Tm (${line.replace(/[()\\]/g, '\\$&')}) Tj`).join(' ')} ET`;
  const compressed = zlibSync(new TextEncoder().encode(content));
  const parts: (string | Uint8Array)[] = [
    '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n',
    `4 0 obj << /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`, compressed, '\nendstream\nendobj\n',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF',
  ];
  const chunks = parts.map(part => typeof part === 'string' ? new TextEncoder().encode(part) : part);
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}

test('PDF: extracts text lines from a Flate statement and refuses locked or non-PDF files', () => {
  const lines = extractPdfLines(makePdf(['Date Description Debit Credit Balance', '02/11/2026 POS BOLT 1,500.00 0.00 8,500.00']));
  assert.ok(lines.some(line => line.includes('POS BOLT')));
  const preview = parseStatementLines(lines);
  assert.equal(preview.rows[0]!.amountKobo, 1_500_00);
  assert.throws(() => extractPdfLines(new TextEncoder().encode('hello')), (error: ImportError) => error.code === 'not_pdf');
  assert.throws(() => extractPdfLines(new TextEncoder().encode('%PDF-1.4\ntrailer << /Encrypt 9 0 R >>')), (error: ImportError) => error.code === 'encrypted');
});

test('getSummary, rent offer, chat, AI fallback and notifications work end to end', async t => {
  const f = await fixture(t);
  const plan = new PlanStore(f.db, randomUUID);
  const summaries = new SummaryService(f.db, f.ledger, plan);
  await f.ledger.saveBatch(f.profileId, [
    ...['2026-09-25', '2026-10-25', '2026-11-25'].map(date => f.candidate({ date, direction: 'credit', amountKobo: 300_000_00, narration: 'SALARY ACME', purpose: null, category: null })),
    f.candidate({ date: '2026-12-02', amountKobo: 900_000_00, narration: 'HOUSE RENT LANDLORD', purpose: null, category: null }),
    f.candidate({ date: '2026-12-05', amountKobo: 3_000_00, narration: 'POS CHOWDECK', purpose: null, category: null }),
    f.candidate({ date: '2026-12-06', amountKobo: 2_000_00, narration: null, purpose: null, category: null }),
    f.candidate({ date: '2026-12-07', amountKobo: 20_000_00, narration: 'PIGGYVEST SAVE', purpose: null, category: null }),
  ]);
  await f.ledger.recordBalance(f.profileId, f.accountId, 150_000_00, '2026-12-12T08:00:00+01:00');
  await plan.addBill(f.profileId, { name: 'DSTV', amountKobo: 10_000_00, currency: 'NGN', dueDate: '2026-12-14', recurrence: 'monthly' });

  let summary = await summaries.getSummary(f.profileId, '2026-12-12');
  assert.equal(summary.income.nextPayday, '2026-12-25');
  assert.equal(summary.current.unresolved.count, 1);
  assert.ok(summary.current.categories.some(entry => entry.category === 'Rent'));
  const offer = summary.rentGoalOffer!;
  assert.equal(offer.targetKobo, 900_000_00);
  assert.equal(offer.deadline, '2027-12-02');
  assert.equal(offer.schedule[0], '2026-12-25'); // contributions land on payday
  assert.ok(offer.schedule.every(date => date < offer.deadline));

  const goalId = await plan.createGoal(f.profileId, { name: offer.name, targetKobo: offer.targetKobo, currency: 'NGN', deadline: offer.deadline,
    schedule: offer.schedule, kind: 'rent', recurrence: 'yearly', sourceTransactionId: offer.transactionId }, '2026-12-12');
  const [suggestion] = await plan.savingsSuggestions(f.profileId);
  await plan.linkTransaction(f.profileId, goalId, suggestion!.id);
  await assert.rejects(plan.linkTransaction(f.profileId, goalId, suggestion!.id), /already/);
  summary = await summaries.getSummary(f.profileId, '2026-12-12');
  assert.equal(summary.rentGoalOffer, null);
  const goal = summary.goals[0]!;
  assert.equal(goal.savedKobo, 20_000_00);
  assert.equal(goal.status, 'on_track');
  // An instalment due on payday is paid from that pay, so it is not reserved from today's balance.
  assert.ok(!summary.safeToSpend.obligations.some(item => item.kind === 'goal'));
  assert.ok(summary.safeToSpend.obligations.some(item => item.name === 'DSTV'));
  assert.ok(summary.recommendations.some(item => item.kind === 'review_backlog'));

  assert.match(answer('how is my rent goal?', summary).text, /₦20,000 of ₦900,000/);
  assert.match(answer('how much can I spend today', summary).text, /a day until/);
  assert.match(answer('can I afford 5k', summary).text, /^(Yes|Possible|Not safely)/);
  assert.equal(amountInQuestion('₦15,000.50'), 1_500_050);
  assert.match(answer('how much did I spend on food', summary).text, /^Food: ₦3,000/);

  const payload = JSON.stringify(buildAiPayload('help', summary));
  assert.ok(!payload.includes('CHOWDECK') && !payload.includes(f.accountId));
  assert.equal((await explain('help', summary, { consent: false, getToken: async () => 't' })).source, 'offline');
  const viaAi = await explain('help', summary, { consent: true, endpoint: 'https://ai.example/explain', getToken: async () => 't',
    fetchImpl: (async () => new Response(JSON.stringify({ text: 'Keep going.' }), { status: 200 })) as typeof fetch });
  assert.equal(viaAi.text, 'Keep going.');
  const failing = await explain('help', summary, { consent: true, endpoint: 'https://ai.example/explain', getToken: async () => 't',
    fetchImpl: (async () => { throw new Error('offline'); }) as typeof fetch });
  assert.equal(failing.reason, 'network');

  const shown: { body: string }[] = [];
  const service = new NotificationService(f.db, f.ledger, summaries, randomUUID, async (items, hide) => {
    items.forEach(item => shown.push({ body: hide ? item.publicBody : item.body }));
    return items.map(item => item.id);
  });
  const blank = (await f.ledger.listTransactions(f.profileId)).find(item => !item.narration)!;
  const first = await service.run(f.profileId, '2026-12-12', [blank.id]);
  assert.ok(first.added.some(item => item.kind === 'missing_narration' && item.transactionId === blank.id));
  assert.ok(first.added.some(item => item.kind === 'goal_progress'));
  assert.ok(first.added.some(item => item.kind === 'bill_due'));
  assert.ok(shown.every(item => !/₦/.test(item.body)), 'lock-screen text hides amounts by default');
  const second = await service.run(f.profileId, '2026-12-12', [blank.id]);
  assert.equal(second.added.length, 0, 'each notice is sent once');
  // Permission denied: notices still reach the inbox.
  const denied = new NotificationService(f.db, f.ledger, summaries, randomUUID, async () => []);
  const next = await denied.run(f.profileId, '2027-01-02');
  assert.ok(next.added.length > 0 && next.delivered.length === 0);
  assert.ok((await service.inbox.unreadCount(f.profileId)) >= first.added.length);
});

test('custom category mode keeps an unfamiliar expense available for review', async t => {
  const f = await fixture(t);
  await f.db.runAsync('INSERT INTO preferences(profile_id,key,value_json) VALUES (?,?,?)',f.profileId,'journey',JSON.stringify({customOnly:true,categories:['Weekend']}));
  const result = await f.ledger.saveBatch(f.profileId,[f.candidate({narration:'POS BOLT RIDE',purpose:null,category:null})]);
  const row = await f.ledger.getTransaction(f.profileId,result.transactionIds[0]!);
  assert.equal(row?.purpose,'expense');
  assert.equal(row?.category,null);
});
