import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectAlert } from '../src/capture/detect';
import { sourceKeyFor, toCandidate } from '../src/capture/candidate';
import { DEFAULT_SENDER_RULES } from '../src/capture/senders';
import type { RawAlert } from '../src/capture/types';
import { validateCandidate } from '../src/domain/validation';

const options = { senderRules: DEFAULT_SENDER_RULES, defaultCurrency: 'NGN', allowUnverifiedSenders: false };
const base: RawAlert = {
  channel: 'gmail', messageId: 'simulated', sender: 'Notifications <alerts@notify.gtbank.com>',
  subject: null, body: '', receivedAt: '2026-11-30T23:35:00Z',
};
function parse(body: string, fields: Partial<RawAlert> = {}) {
  const alert = { ...base, body, ...fields };
  const detection = detectAlert(alert, options);
  assert.equal(detection.kind, 'transaction', JSON.stringify(detection));
  assert.equal(validateCandidate(toCandidate(alert, detection, 'source', null)), null);
  return detection;
}

test('B3/B4 synthetic subjectless alert extracts exact money, mask, reference, memo and Lagos date', () => {
  const d = parse('You sent ₦8,416.07 to Kemi. Acct: 0123456789. Date: 27/11/2026. Ref: PAY-605. Narration: Market shop. Fee: ₦18.50. Avail Bal: ₦20,000.19. Never share your OTP.');
  assert.deepEqual([d.direction, d.status, d.currency, d.amountKobo, d.accountMask, d.institution,
    d.reference, d.narration, d.balanceKobo, d.date, d.flags],
    ['debit', 'posted', 'NGN', 841607, '6789', 'GTBank', 'PAY-605', 'Market shop', 2000019, '2026-11-27', []]);
  assert.equal(d.purpose, null);
});

test('B4 neutral subjects, blank subjects, body-only direction, currency and receipt rollover', () => {
  for (const subject of [null, '  ', 'Account activity', 'Payment notification']) {
    const d = parse('You have received USD 23.09 from Amina. Reference: T-88', { subject });
    assert.deepEqual([d.amountKobo, d.currency, d.direction, d.narration, d.counterparty, d.date],
      [2309, 'USD', 'credit', null, 'From Amina', '2026-12-01']);
    assert.ok(d.flags.includes('date_from_receipt'));
  }
  assert.equal(parse('Received NGN 50.01 from Obi').direction, 'credit');
  assert.equal(parse('Your account was debited N340.20 on 2026-11-28T23:30:00Z.').date, '2026-11-29');
  assert.equal(parse('Payment of NGN 87.33 to Fine Foods successful').direction, 'debit');
});

test('B3 structured SMS, ambiguous movements, empty and generic descriptions', () => {
  const sms = { channel: 'sms' as const, sender: 'OPay' };
  for (const memo of ['', 'N/A', 'Transfer', '12345', '---']) {
    const d = parse('Acct: **5678; Type: DR; Amt: 34,200.1; Desc: ' + memo + '; Ref: F345; Bal: NGN 140.00', sms);
    assert.deepEqual([d.status, d.amountKobo, d.direction, d.narration], ['posted', 3420010, 'debit', null]);
    assert.ok(d.flags.includes('missing_narration'));
  }
  const uncertain = parse('Transaction completed. Amount: NGN 87.00. Ref: ABC123', sms);
  assert.equal(uncertain.direction, null);
  assert.ok(uncertain.flags.includes('uncertain_direction'));
  assert.equal(parse('Type: CR. Amount: 0.01 NGN', sms).amountKobo, 1);
  assert.equal(parse('Account was debited a maintenance fee of ₦18.12', sms).purpose, 'fee');
});

test('B3/B4 reject OTPs, offers, future or negated movements, balances, malformed money and unrelated mail', () => {
  for (const body of [
    'OTP 247110 for payment of ₦4,000 on card ending 1234. Never share it.',
    'Your verification code is 778878. You sent NGN 900 to Ade.',
    'Get ₦800 cashback when you make a successful payment. Apply now!',
    'Promo! You have received a credit offer of ₦2,500. Acct **4455.',
    'Your account will be debited NGN 689 tomorrow.',
    'You received a payment request for £99.99 from Ola.',
    'Your account has not been debited ₦200.',
    'Account **7890. Credit limit: NGN 50,000.00',
    'Your transfer limit is NGN 50000. Avail Bal: NGN 10000',
    'Balance: ₦30,009.50', 'Your debit card is ready. Fee: ₦100',
    'Login successful. Available balance NGN 400.',
    'Your loan application for NGN 5000 was approved.',
    'Monthly statement. Total spent ₦3,000.', 'Welcome to our bank!',
    'Debited NGN 3,00.00', 'Payment posted: ₦0', 'Debited NGN 1.234',
    'Transaction successful. Amount: 19.333', 'Transaction posted. Amount: 50%',
    'You paid NGN 999999999999999999999', 'Debit alert',
  ]) assert.equal(detectAlert({ ...base, body }, options).kind, 'rejected', body);
});

test('B3/B4 reject personal numbers, lookalike domains and display-name impersonation', () => {
  const body = 'Account **9654 credited NGN 31.55. Ref: OK454';
  for (const sender of ['bank@gtbank.com.example', 'gtbank.com <fake@other.test>', 'user@badgtbank.com', 'alerts@gtbank.com <a@other.test>', '']) {
    assert.equal(detectAlert({ ...base, body, sender }, options).kind, 'rejected');
  }
  assert.equal(detectAlert({ ...base, body, channel: 'sms', sender: '+2348012345678' }, options).kind, 'rejected');
  const sms = { ...base, body, sender: 'GTBank', channel: 'sms' as const };
  assert.match(sourceKeyFor(sms), /^sms:v1:[a-f0-9]{64}$/);
  assert.equal(sourceKeyFor(sms), sourceKeyFor({ ...sms, messageId: 'restored' }));
  assert.notEqual(sourceKeyFor(sms), sourceKeyFor({ ...sms, receivedAt: '2026-12-01T10:00:00Z' }));
});

test('synthetic Appendix raw messages parse without relying on fixture IDs, dates or amounts', () => {
  for (const channel of ['sms', 'gmail'] as const) {
    const file = channel === 'sms' ? 'sms' : 'email';
    const fixtures: { body: string; subject?: string }[] = JSON.parse(readFileSync('Appendices/' + file + '.json', 'utf8'));
    for (const fixture of fixtures) {
      const match = /\b(posted|failed) (credit|debit) NGN (\d+)\.00 .*?ref (\S+) at (\S+) memo (.*)/.exec(fixture.body);
      if (!match) continue;
      const d = parse(fixture.body, { channel, subject: fixture.subject ?? null, sender: channel === 'sms' ? 'GTBank' : base.sender });
      assert.deepEqual([d.status, d.direction, d.amountKobo, d.reference, d.date, d.narration],
        [match[1], match[2], Number(match[3]) * 100, match[4], match[5]!.slice(0, 10), match[6] || null]);
    }
  }
});

test('Gmail keeps recipient separate from a missing or generic description',()=>{
  const alert=parse('You sent NGN 123.45 to Ayo Provision Store. Ref: ABC123. Narration: Transfer');
  assert.equal(alert.counterparty,'To Ayo Provision Store');
  assert.equal(alert.narration,null);
  assert.ok(alert.flags.includes('missing_narration'));
});
