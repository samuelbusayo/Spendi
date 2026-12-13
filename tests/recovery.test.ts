import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { fixture } from './ledgerFixture';
import { AuthService } from '../src/accounts/auth';
import { MemorySecretStore, SECRET_KEYS, type SecretStore } from '../src/accounts/secretStore';
import { generateRecoveryCode, normalizeRecoveryCode } from '../src/accounts/recovery';

const email = 'reset@example.org';
const password = 'Original42';

async function setup(t: test.TestContext, secrets: SecretStore = new MemorySecretStore()) {
  const f = await fixture(t);
  let clock = 0;
  const auth = new AuthService({ db: f.db, ledger: f.ledger, secrets, randomBytes, newId: randomUUID, iterations: 30, now: () => new Date(clock) });
  const account = await auth.register(email, password);
  return { f, auth, account, secrets, advance: (ms: number) => { clock += ms; } };
}

test('recovery codes are 100-bit, grouped and tolerant of how they are typed', () => {
  const code = generateRecoveryCode(randomBytes);
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/);
  assert.equal(normalizeRecoveryCode(` ${code.toLowerCase().replace(/-/g, ' ')} `), code.replace(/-/g, ''));
  assert.equal(normalizeRecoveryCode('OOOOO-IIIII-LLLLL-00000'), '00000111111111100000');
  assert.equal(normalizeRecoveryCode('short'), null);
  assert.equal(normalizeRecoveryCode('UUUUU-UUUUU-UUUUU-UUUUU'), null);
  assert.notEqual(generateRecoveryCode(randomBytes), generateRecoveryCode(randomBytes));
});

test('recovery code resets a forgotten password once and is rotated', async t => {
  const { auth, account, secrets } = await setup(t);
  assert.equal(await auth.hasRecoveryCode(account.profileId), false);
  await assert.rejects(auth.createRecoveryCode(account.profileId, 'Wrong4242'), { code: 'bad_credentials' });
  const code = await auth.createRecoveryCode(account.profileId, password);
  assert.equal(await auth.hasRecoveryCode(account.profileId), true);
  const stored = (secrets as MemorySecretStore).values.get(SECRET_KEYS.recovery(account.profileId))!;
  assert.ok(!stored.includes(code) && !stored.includes(code.replace(/-/g, '')), 'plaintext code is never stored');

  await auth.signOut();
  await assert.rejects(auth.resetPassword(email, code, 'short'), { code: 'weak_password' });
  const { account: restored, recoveryCode: next } = await auth.resetPassword(email.toUpperCase(), code.toLowerCase(), 'Replaced42');
  assert.deepEqual(restored, account);
  assert.ok(next && next !== code);

  await assert.rejects(auth.signIn(email, password), { code: 'bad_credentials' });
  assert.deepEqual(await auth.signIn(email, 'Replaced42'), account);
  await assert.rejects(auth.resetPassword(email, code, 'Another42'), { code: 'bad_recovery' }, 'used code stops working');
  assert.equal((await auth.resetPassword(email, next!, 'Another42')).account.profileId, account.profileId);
});

test('regenerating replaces the previous code', async t => {
  const { auth, account } = await setup(t);
  const first = await auth.createRecoveryCode(account.profileId, password);
  const second = await auth.createRecoveryCode(account.profileId, password);
  await assert.rejects(auth.resetPassword(email, first, 'Replaced42'), { code: 'bad_recovery' });
  await auth.resetPassword(email, second, 'Replaced42');
});

test('reset gives one answer for unknown emails, missing codes and wrong codes, then locks', async t => {
  const { auth, account, advance } = await setup(t);
  const wrong = generateRecoveryCode(randomBytes);
  await assert.rejects(auth.resetPassword('nobody@example.org', wrong, 'Replaced42'), { code: 'bad_recovery' });
  await assert.rejects(auth.resetPassword(email, wrong, 'Replaced42'), { code: 'bad_recovery' }, 'no code saved yet');
  const code = await auth.createRecoveryCode(account.profileId, password);
  for (let i = 0; i < 4; i++) await assert.rejects(auth.resetPassword(email, wrong, 'Replaced42'), { code: 'bad_recovery' });
  await assert.rejects(auth.resetPassword(email, code, 'Replaced42'), { code: 'locked' }, 'locked even with the right code');
  advance(30_000);
  await auth.resetPassword(email, code, 'Replaced42');
});

test('a successful reset clears a sign-in lockout', async t => {
  const { auth, account } = await setup(t);
  const code = await auth.createRecoveryCode(account.profileId, password);
  for (let i = 0; i < 5; i++) await assert.rejects(auth.signIn(email, 'Wrong4242'));
  await assert.rejects(auth.signIn(email, password), { code: 'locked' });
  await auth.resetPassword(email, code, 'Replaced42');
  assert.equal((await auth.signIn(email, 'Replaced42')).profileId, account.profileId);
});

test('change password checks the current one and keeps the recovery code', async t => {
  const { auth, account, f } = await setup(t);
  const code = await auth.createRecoveryCode(account.profileId, password);
  await assert.rejects(auth.changePassword(account.profileId, 'Wrong4242', 'Replaced42'), { code: 'bad_credentials' });
  await assert.rejects(auth.changePassword(account.profileId, password, 'letters'), { code: 'weak_password' });
  await assert.rejects(auth.changePassword(account.profileId, password, password), { code: 'same_password' });
  await auth.changePassword(account.profileId, password, 'Replaced42');
  await assert.rejects(auth.signIn(email, password), { code: 'bad_credentials' });
  await auth.signIn(email, 'Replaced42');
  await auth.resetPassword(email, code, 'Another42');
  await assert.rejects(auth.changePassword(f.profileId, 'x', 'Replaced42'), { code: 'not_email_account' });
  await assert.rejects(auth.createRecoveryCode(f.profileId, 'x'), { code: 'not_email_account' });
});

test('storage failure keeps the old recovery code valid', async t => {
  let refuseRecovery = false;
  const inner = new MemorySecretStore();
  const secrets: SecretStore = {
    getItem: key => inner.getItem(key),
    deleteItem: key => inner.deleteItem(key),
    setItem: async (key, value) => {
      if (refuseRecovery && key.startsWith('spendi.recovery.')) throw new Error('refused');
      return inner.setItem(key, value);
    },
  };
  const { auth, account } = await setup(t, secrets);
  const code = await auth.createRecoveryCode(account.profileId, password);
  refuseRecovery = true;
  await assert.rejects(auth.createRecoveryCode(account.profileId, password), { code: 'storage' });
  const result = await auth.resetPassword(email, code, 'Replaced42');
  assert.equal(result.recoveryCode, null);
  refuseRecovery = false;
  assert.equal((await auth.resetPassword(email, code, 'Another42')).account.profileId, account.profileId);
});
