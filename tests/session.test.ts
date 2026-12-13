import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { fixture } from './ledgerFixture';
import { AuthService } from '../src/accounts/auth';
import { MemorySecretStore } from '../src/accounts/secretStore';
import { SourceRepository } from '../src/sources/repository';
import { SourceSyncController } from '../src/sources/controller';
import { captureAdapter } from '../src/sources/captureBridge';
import { DEFAULT_SENDER_RULES } from '../src/capture/senders';
import { ConsentRequiredError } from '../src/capture/errors';
import type { AccessState, ConnectableSourceKind } from '../src/sources/types';

test('offline guest, email profile, sign-out and restart isolate saved entries', async t => {
  const f = await fixture(t);
  const secrets = new MemorySecretStore();
  const create = () => new AuthService({ db: f.db, ledger: f.ledger, secrets, randomBytes, newId: randomUUID, iterations: 30 });
  let auth = create();
  assert.equal((await auth.restore()).profileId, f.profileId);
  await f.ledger.saveBatch(f.profileId, [f.candidate()]);
  const email = 'a@example.org';
  const password = 'Example42';
  const account = await auth.register(' A@example.org ', password);
  await assert.rejects(auth.register(email, password), { code: 'exists' });
  assert.equal((await f.ledger.listTransactions(account.profileId)).length, 0);
  await f.ledger.saveBatch(account.profileId, [f.candidate({ sourceId: account.manualSourceId, accountId: null, narration: 'Private' })]);
  await f.reopen();
  auth = create();
  assert.deepEqual(await auth.restore(), account);
  assert.equal((await auth.signOut()).profileId, f.profileId);
  assert.equal((await create().restore()).kind, 'guest');
  assert.deepEqual((await f.ledger.listTransactions(f.profileId)).map(r => r.narration), ['Lunch']);
  await assert.rejects(auth.signIn(email, 'invalid'), { code: 'bad_credentials' });
  assert.deepEqual(await auth.signIn(email, password), account);
  assert.deepEqual((await f.ledger.listTransactions(account.profileId)).map(r => r.narration), ['Private']);
});

async function setup(t: test.TestContext, channel: ConnectableSourceKind) {
  const f = await fixture(t);
  const repo = new SourceRepository(f.db, randomUUID);
  const state = { access: 'denied' as AccessState, reads: 0, fail: false, expired: false, revoked: false };
  const adapter = captureAdapter({
    channel, db: f.db, ledger: f.ledger, newId: randomUUID, simulated: true,
    detector: { senderRules: DEFAULT_SENDER_RULES, defaultCurrency: 'NGN', allowUnverifiedSenders: false },
    access: { unsupportedReason: () => null, request: async () => state.access, check: async () => state.access,
      revoke: async () => { state.revoked = true; } },
    reader: () => ({ channel, async readPage() {
      state.reads++;
      if (state.expired) throw new ConsentRequiredError();
      if (state.fail) throw new Error('private content');
      return { done: true, nextCursor: 'next', alerts: [{
        channel, messageId: 'demo', subject: null, sender: channel === 'sms' ? 'GTBank' : 'alerts@gtbank.com',
        body: 'Debit Alert. Your account was debited NGN 1,200.00. Ref: TEST123456',
        receivedAt: '2026-11-03T12:00:00Z',
      }] };
    } }),
  });
  const controller = new SourceSyncController({ profileId: f.profileId, repo, getAdapter: () => adapter });
  return { f, controller, state };
}

test('simulated SMS with real capture and SQLite handles denial, retry, rescan, revocation and disconnect', async t => {
  const { controller: c, state, f } = await setup(t, 'sms');
  assert.equal((await c.connect('sms')).status, 'denied');
  assert.equal(state.reads, 0);
  state.access = 'granted';
  state.fail = true;
  assert.equal((await c.retry('sms')).status, 'error');
  assert.doesNotMatch((await c.view('sms')).lastError!, /private content/);
  state.fail = false;
  assert.equal((await c.retry('sms')).ok, true);
  assert.ok((await c.view('sms')).lastSyncAt);
  await c.reset('sms');
  assert.equal((await f.ledger.listTransactions(f.profileId)).length, 1);
  state.access = 'denied';
  await c.refreshAccess();
  assert.equal((await c.view('sms')).status, 'revoked');
  const reads = state.reads;
  await c.sync('sms');
  assert.equal(state.reads, reads);
  await c.disconnect('sms');
  assert.equal(state.revoked, true);
  assert.equal((await f.ledger.listTransactions(f.profileId)).length, 1);
  assert.equal((await c.view('sms')).hasCursor, false);
});

test('simulated Gmail consent lost while reading disables sync until reconnect', async t => {
  const { controller: c, state } = await setup(t, 'gmail');
  state.access = 'granted';
  state.expired = true;
  assert.equal((await c.connect('gmail')).status, 'expired');
  await c.sync('gmail');
  assert.equal(state.reads, 1);
  state.expired = false;
  assert.equal((await c.connect('gmail')).ok, true);
  assert.equal((await c.disconnect('gmail', { removeRecords: true })).removed, 1);
});

test('sample reset only deletes sample-only records in the selected profile', async t => {
  const f = await fixture(t);
  const repo = new SourceRepository(f.db, randomUUID);
  const sourceId = await repo.createSampleSource(f.profileId);
  await f.ledger.saveBatch(f.profileId, [f.candidate(), f.candidate({ sourceId }), f.candidate({ sourceId })]);
  assert.equal(await repo.resetSamples('other'), 0);
  assert.equal(await repo.resetSamples(f.profileId), 2);
  assert.equal(await repo.resetSamples(f.profileId), 0);
  assert.equal((await f.ledger.listTransactions(f.profileId)).length, 1);
});

test('Google subject restores its own ledger independently of a matching password email', async t=>{
  const f=await fixture(t);
  const secrets=new MemorySecretStore();
  const email='ada@example.test';
  const identity={subject:'123456789',email,first:'Ada',last:'Okafor'};
  const create=()=>new AuthService({db:f.db,ledger:f.ledger,secrets,randomBytes,newId:randomUUID,iterations:30,googleIdentity:async()=>identity});
  const auth=create();
  const password=await auth.register(email,'Example42');
  const google=await auth.signInWithGoogle();
  assert.notEqual(google.account.profileId,password.profileId);
  assert.equal(google.account.google,true);
  assert.equal(google.first,'Ada');
  assert.deepEqual(await create().restore(),google.account);
  assert.deepEqual(await auth.signIn(email,'Example42'),password);
  identity.email='new@example.test';
  const returning=await auth.signInWithGoogle();
  assert.equal(returning.account.profileId,google.account.profileId);
  assert.equal(returning.account.email,identity.email);
  await assert.rejects(auth.signIn(identity.email,'Example42'),{code:'bad_credentials'});
});
