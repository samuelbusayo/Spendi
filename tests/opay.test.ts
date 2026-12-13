import test from 'node:test';
import assert from 'node:assert/strict';
import { detectAlert } from '../src/capture/detect';
import { DEFAULT_SENDER_RULES, gmailSenderQuery } from '../src/capture/senders';
import { htmlToText } from '../src/capture/text';
import { registeredScope } from '../src/capture/registeredBanks';

// Synthetic fixture in the layout of an OPay "Transfer Successful" email. All values are invented.
const html = `<table><tr><td>Dear TEST CUSTOMER,</td></tr>
<tr><td>Your transfer of &#8358;1,500.00 is successful. Your available balance is &#8358;10.50.</td></tr>
<tr><td><b>Transfer Details:</b></td></tr><tr><td>Name:</td><td>Example Stores Ltd</td></tr>
<tr><td>Bank:</td><td>OPay</td></tr><tr><td>Account Number:</td><td>8000000001</td></tr>
<tr><td>Amount:</td><td>&#8358;1,500.00</td></tr><tr><td>Transaction No.:</td><td>990000000000000000001</td></tr></table>`;
const options = { senderRules: DEFAULT_SENDER_RULES, defaultCurrency: 'NGN', allowUnverifiedSenders: false };

test('OPay alerts come from opay-nigeria.com and are searched for', () => {
  const opay = DEFAULT_SENDER_RULES.filter(rule => rule.institution === 'OPay');
  assert.match(gmailSenderQuery(opay), /from:opay-nigeria\.com/);
});

test('OPay "your transfer of … is successful" is a posted debit to the named party', () => {
  const d = detectAlert({ channel: 'gmail', messageId: 'm1', sender: 'OPay <no-reply@opay-nigeria.com>', subject: 'Transfer Successful',
    body: htmlToText(html), receivedAt: '2026-12-12T18:04:00.000Z' }, options);
  assert.equal(d.kind, 'transaction');
  if (d.kind !== 'transaction') return;
  assert.equal(d.direction, 'debit');
  assert.equal(d.status, 'posted');
  assert.equal(d.amountKobo, 150000);
  assert.equal(d.balanceKobo, 1050);
  assert.equal(d.institution, 'OPay');
  assert.equal(d.accountMask, null, 'the recipient account number is not the user\'s account');
  assert.equal(d.counterparty, 'To Example Stores Ltd');
  assert.equal(d.narration, null, '"Transfer Details:" is a heading, not a narration');
});

test('alert without an account number goes to the single registered account at that bank', () => {
  const { resolve } = registeredScope([{ id: 'acct-1', bank: 'OPay', ending: '1234' }]);
  assert.equal(resolve({ institution: 'OPay', accountMask: null, currency: 'NGN' } as never), 'acct-1');
  assert.equal(resolve({ institution: 'OPay', accountMask: '9999', currency: 'NGN' } as never), null);
  const two = registeredScope([{ id: 'a', bank: 'OPay', ending: '1111' }, { id: 'b', bank: 'OPay', ending: '2222' }]);
  assert.equal(two.resolve({ institution: 'OPay', accountMask: null, currency: 'NGN' } as never), null);
});

test('a receipt with a marketing footer stays a transaction; offers still reject', () => {
  const footer = ' Download our app today. Click here to learn more. Unsubscribe.';
  const d = detectAlert({ channel: 'gmail', messageId: 'm2', sender: 'OPay <no-reply@opay-nigeria.com>', subject: 'Transfer Successful',
    body: htmlToText(html) + footer, receivedAt: '2026-12-12T18:04:00.000Z' }, options);
  assert.equal(d.kind, 'transaction');
  const promo = detectAlert({ channel: 'gmail', messageId: 'm3', sender: 'OPay <no-reply@opay-nigeria.com>', subject: null,
    body: 'Get ₦800 cashback when you transfer. Download our app. Click here. Unsubscribe.', receivedAt: '2026-12-12T18:04:00.000Z' }, options);
  assert.equal(promo.kind, 'rejected');
});

test('a strong "your transfer of" beats a stray "deposit" in the footer', () => {
  const d = detectAlert({ channel: 'gmail', messageId: 'm4', sender: 'OPay <no-reply@opay-nigeria.com>', subject: 'Transfer Successful',
    body: htmlToText(html) + ' Deposit cash at any agent near you.', receivedAt: '2026-12-12T18:04:00.000Z' }, options);
  assert.equal(d.kind === 'transaction' && d.direction, 'debit');
});
