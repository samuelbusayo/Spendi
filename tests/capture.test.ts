import {bankLabel,checkNumber,registeredScope,registerBanks,searchBanks} from '../src/capture/registeredBanks';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './ledgerFixture';
import { MemorySecretStore } from '../src/accounts/secretStore';
import { ledgerAccountResolver } from '../src/capture/candidate';
import { ConsentRequiredError, TransientError } from '../src/capture/errors';
import { GmailClient, type FetchLike } from '../src/capture/gmail/gmailClient';
import { GmailReader } from '../src/capture/gmail/gmailReader';
import { GmailTokenManager, type GoogleAuthorization } from '../src/capture/gmail/tokens';
import { DEFAULT_SENDER_RULES, gmailSenderQuery } from '../src/capture/senders';
import { SmsReader, type SmsRow } from '../src/capture/sms/smsReader';
import { CaptureSourceStore } from '../src/capture/sourceStore';
import { runCaptureSync, runCaptureSyncOnce, type CaptureReader } from '../src/capture/sync';
import { activityByCurrency } from '../src/domain/display';

const now = () => Date.parse('2026-12-01T10:00:00Z');
const options = { lookbackDays: 30, pageSize: 2, now };
const detector = { senderRules: DEFAULT_SENDER_RULES, defaultCurrency: 'NGN', allowUnverifiedSenders: false };
const senderQuery = gmailSenderQuery(detector.senderRules);

async function setup(t: test.TestContext, reader: CaptureReader) {
  const f = await fixture(t);
  const { db, ledger, profileId } = f;
  const store = new CaptureSourceStore(db, randomUUID);
  const sourceId = await store.ensure(profileId, reader.channel, 'Simulated ' + reader.channel);
  await store.setEnabled(profileId, sourceId, true);
  const deps = { profileId, ledger, store, sourceId, reader, detector, resolveAccount: ledgerAccountResolver(ledger, profileId) };
  return { f, deps, cursor: async () => (await store.get(profileId, sourceId))?.cursor };
}

const row = (id: number, body: string): SmsRow => ({ id, body, date: now() - 1000 + id, address: 'GTBank' });
const debit = 'Your account **1876 was debited ₦307.22. Ref: A737F. Private footer text.';

test('B3 simulated inbox scans recent rows, resumes on restart, preserves genuine repeats and flags missing details', async t => {
  const rows = [
    { ...row(1, debit), date: now() - 31 * 86400000 },
    row(2, debit), row(3, 'OTP 229988 to pay NGN 789'), row(4, 'Payment of NGN 99 to Mark failed'),
    row(5, 'Transfer pending: NGN 200 to Ali'), row(6, 'Transaction completed. Amount: ₦900'),
  ];
  const positions: number[] = [];
  let granted = true;
  const reader = new SmsReader({
    async hasReadPermission() { return granted; },
    async readInbox(after, since, limit) {
      positions.push(after);
      return rows.filter(item => item.id > after && item.date >= since).slice(0, limit);
    },
  }, options);
  const { f, deps } = await setup(t, reader);
  const first = await runCaptureSync(deps);
  assert.deepEqual(positions, [0, 3, 5]);
  assert.deepEqual([first.added, first.ignored.otp, first.missingNarrationIds.length], [4, 1, 2]);
  assert.deepEqual(activityByCurrency(await f.ledger.listTransactions(f.profileId)), [{ currency: 'NGN', credit: 0n, debit: 30722n }]);
  const reviews = f.db.native.prepare('SELECT reason FROM reviews').all().map(r => r.reason);
  assert.ok(reviews.includes('missing_narration') && reviews.includes('unknown_direction'));
  for (const table of ['accounts', 'transactions', 'transaction_sources', 'preferences', 'sources']) {
    assert.doesNotMatch(JSON.stringify(f.db.native.prepare('SELECT * FROM ' + table).all()), /229988|Private footer text|was debited/);
  }
  await f.reopen();
  const resumed = { ...deps, ledger: f.ledger, store: new CaptureSourceStore(f.db, randomUUID), resolveAccount: ledgerAccountResolver(f.ledger, f.profileId) };
  rows.push(row(7, debit));
  const a = runCaptureSyncOnce(resumed);
  assert.equal(a, runCaptureSyncOnce(resumed));
  assert.equal((await a).added, 1);
  assert.equal(positions.at(-1), 6);
  await resumed.store.resetCursor(f.profileId, deps.sourceId);
  const replay = await runCaptureSync(resumed);
  assert.deepEqual([replay.added, replay.matched, replay.newTransactionIds], [0, 5, []]);
  granted = false;
  const calls = positions.length;
  assert.equal((await runCaptureSync(resumed)).state, 'permission_denied');
  assert.equal(positions.length, calls);
});

test('B3 disabled, aborted, rolled-back or rejected pages keep the cursor. Commit followed by cursor failure replays safely', async t => {
  const reader = new SmsReader({ hasReadPermission: async () => true, readInbox: async () => [row(1, debit)] }, options);
  const { deps, cursor } = await setup(t, reader);
  const { profileId, sourceId, store } = deps;
  await store.setEnabled(profileId, sourceId, false);
  assert.equal((await runCaptureSync(deps)).state, 'disabled');
  await store.setEnabled(profileId, sourceId, true);
  const abort = new AbortController();
  const stopped = await runCaptureSync({ ...deps, signal: abort.signal, reader: { channel: 'sms',
    async readPage(c) { const page = await reader.readPage(c); abort.abort(); return page; } } });
  assert.equal(stopped.state, 'disabled');
  assert.equal(await cursor(), null);
  const failure = await runCaptureSync({ ...deps, ledger: { async saveBatch() { throw new Error(debit); } } });
  assert.equal(failure.state, 'error');
  assert.doesNotMatch(failure.detail!, /Private footer/);
  assert.equal(await cursor(), null);
  const rejected = await runCaptureSync({ ...deps, resolveAccount: async () => 'invalid-account' });
  assert.equal(rejected.ledgerRejected, 1);
  assert.equal(await cursor(), null);
  const advance = store.advance.bind(store);
  store.advance = async () => { throw new Error('disk error'); };
  assert.equal((await runCaptureSync(deps)).added, 1);
  assert.equal(await cursor(), null);
  store.advance = advance;
  const replay = await runCaptureSync(deps);
  assert.deepEqual([replay.added, replay.matched, replay.missingNarrationIds], [0, 1, []]);
  assert.ok(await cursor());
});

const response = (status: number, body: unknown = {}) => ({ status, json: async () => body });
const encode = (text: string) => Buffer.from(text).toString('base64url');
const fakeToken = { getAccessToken: async () => 'test-token' };

test('B4 simulated read-only Gmail query pages through HTML and plain text with no subject filter, retries expired consent from checkpoint', async t => {
  const queries: string[] = [];
  let expired = true;
  const fetch: FetchLike = async (url, init) => {
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.Authorization, 'Bearer test-token');
    const u = new URL(url);
    assert.equal(u.hostname, 'gmail.googleapis.com');
    if (u.pathname.endsWith('/messages')) {
      const query = u.searchParams.get('q')!;
      assert.match(query, /from:gtbank\.com/);
      assert.doesNotMatch(query, /subject|credit|debit/i);
      assert.equal(u.searchParams.get('includeSpamTrash'), 'false');
      queries.push(query);
      if (!u.searchParams.has('pageToken')) return response(200, { messages: [{ id: 'new' }], nextPageToken: 'A+B/=' });
      assert.equal(u.searchParams.get('pageToken'), 'A+B/=');
      return response(200, { messages: [{ id: 'old' }, { id: 'spoof' }] });
    }
    const id = u.pathname.split('/').pop();
    if (id === 'old' && expired) return response(401);
    assert.equal(u.searchParams.get('format'), 'full');
    const headers = [{ name: 'From', value: id === 'spoof' ? 'alerts@gtbank.com.fake' : 'bank@gtbank.com' }];
    if (id === 'new') return response(200, { id, internalDate: String(now() - 5000), payload: {
      headers, mimeType: 'multipart/alternative', parts: [
        { mimeType: 'text/plain', body: { data: encode('View online 2026') } },
        { mimeType: 'text/plain', filename: 'receipt.txt', body: { data: encode('Debited NGN 59000') } },
        { mimeType: 'text/html', body: { data: encode('<style>OTP 98764</style><p>Incoming transfer successful</p><table><tr><td>Amount:</td><td>&#8358;470.65</td></tr><tr><td>Narration</td><td>Books &amp; pens</td></tr></table>') } },
      ] } });
    return response(200, { id, internalDate: String(now() - 999999), payload: {
      headers: [...headers, { name: 'Subject', value: 'Activity' }], mimeType: 'text/plain', body: { data: encode(debit) },
    } });
  };
  const reader = new GmailReader(new GmailClient(fakeToken, fetch), { ...options, senderQuery, mailboxKey: 'fake-mailbox' });
  const { f, deps, cursor } = await setup(t, reader);
  const partial = await runCaptureSync(deps);
  assert.deepEqual([partial.state, partial.added], ['needs_reconnect', 1]);
  assert.equal(JSON.parse((await cursor())!).pageToken, 'A+B/=');
  expired = false;
  const rest = await runCaptureSync(deps);
  assert.deepEqual([rest.state, rest.added, rest.ignored.untrusted_sender], ['ok', 1, 1]);
  assert.equal(new Set(queries).size, 1);
  assert.equal(JSON.parse((await cursor())!).boundary, now() / 1000 - 605);
  const records = await f.ledger.listTransactions(f.profileId);
  assert.equal(records.find(r => r.direction === 'credit')?.narration, 'Books & pens');
  assert.deepEqual(activityByCurrency(records), [{ currency: 'NGN', credit: 47065n, debit: 30722n }]);
  assert.equal((await runCaptureSync(deps)).matched, 2);
});

test('B4 simulated OAuth uses explicit consent, mailbox-specific silent renewal, one refresh on 401 and local disconnect on revoke failure', async () => {
  const store = new MemorySecretStore();
  const prompts: boolean[] = [];
  const email = 'synthetic@example.test';
  let denied = false;
  let cleared = 0;
  const oauth: GoogleAuthorization = {
    async authorize(account, interactive) {
      prompts.push(interactive);
      assert.equal(account, interactive ? null : email);
      if (denied) throw { code: 'ERR_GMAIL_CONSENT' };
      return cleared ? 'fresh' : 'old';
    },
    async clearToken(token) { assert.equal(token, 'old'); cleared++; },
    async revoke(account) { assert.equal(account, email); throw new Error('offline'); },
  };
  const tokens = new GmailTokenManager(store, oauth, 'profile-a');
  await tokens.connect(token => new GmailClient({ getAccessToken: async () => token }, async () => response(200, { emailAddress: email })).profileEmail());
  await assert.rejects(new GmailTokenManager(store, oauth, 'profile-b').check(), ConsentRequiredError);
  await tokens.check();
  assert.deepEqual([...store.values.values()], [email]);
  assert.doesNotMatch(tokens.mailboxKey, /synthetic/);
  const client = new GmailClient(tokens, async (_, init) => response(init.headers.Authorization === 'Bearer fresh' ? 200 : 401));
  await client.listMessages(senderQuery, null, 10);
  assert.equal(cleared, 1);
  denied = true;
  await assert.rejects(tokens.check(), ConsentRequiredError);
  assert.deepEqual(prompts, [true, false, false, false]);
  await assert.rejects(tokens.revoke(), /offline/);
  assert.equal(store.values.size, 0);
  await assert.rejects(tokens.getAccessToken(), ConsentRequiredError);
});

test('B4 simulated stale page tokens restart the fixed search, throttling retries, revocation and abort stop reads', async () => {
  let calls = 0;
  const client = new GmailClient(fakeToken, async url => {
    calls++;
    if (url.includes('pageToken=')) return response(400);
    return response(calls === 2 ? 429 : 200);
  }, async () => {});
  const reader = new GmailReader(client, { ...options, senderQuery });
  // Use a current cursor so the stale token reaches Gmail instead of triggering a legacy rescan.
  const initial = new GmailReader(new GmailClient(fakeToken, async () => response(200, { nextPageToken: 'stale' })), { ...options, senderQuery });
  const cursor = (await initial.readPage(null)).nextCursor;
  const page = await reader.readPage(cursor);
  assert.equal(calls, 3);
  assert.equal(page.done, true);
  await assert.rejects(new GmailClient(fakeToken, async () => response(403)).getMessage('one'), ConsentRequiredError);
  const abort = new AbortController();
  let requests = 0;
  const aborted = new GmailClient(fakeToken, async () => {
    requests++;
    abort.abort();
    return response(200, { messages: [{ id: 'one' }, { id: 'two' }] });
  }, undefined, abort.signal);
  await assert.rejects(new GmailReader(aborted, { ...options, senderQuery }).readPage(null), TransientError);
  assert.equal(requests, 1);
});

test('bank search accepts names, aliases and codes and checks NUBAN without dropping leading zeros',()=>{
 assert.equal(searchBanks('044')[0]?.name,'Access Bank');
 assert.equal(searchBanks('alat')[0]?.name,'Wema Bank');
 assert.equal(searchBanks('100004')[0]?.name,'OPay');
 assert.equal(checkNumber('Access Bank','0123456784'),'checksum');
 assert.equal(checkNumber('Access Bank','0123456785'),'invalid');
 assert.equal(checkNumber('OPay','0123456789'),'format');
 assert.equal(checkNumber('OPay','123'),'invalid');
});

test('registered Gmail banks restrict both sender query and ledger attribution; a changed list rescans safely',async t=>{
 const reader:CaptureReader={channel:'gmail',readPage:async()=>({
   alerts:[debit,debit.replace('1876','4455'),debit.replace('1876','9999'),debit.replace('**1876',''),debit].map((body,i)=>({
     channel:'gmail' as const,body,messageId:'bank-'+i,sender:i===4?'alerts@zenithbank.com':'alerts@gtbank.com',
     subject:null,receivedAt:new Date(now()).toISOString()
   })),nextCursor:'done',done:true
 })};
 const {f,deps,cursor}=await setup(t,reader);
 async function add(ending:string){
   const entry={bank:'GTBank',ending};
   return {...entry,id:await f.ledger.createAccount(f.profileId,bankLabel(entry),'NGN')};
 }
 const one=await add('1876'),two=await add('4455');
 await assert.rejects(registerBanks(f.db,f.profileId,[one,one]));
 await assert.rejects(registerBanks(f.db,f.profileId,[{...one,id:f.accountId}]));
 const sync=async(entries:typeof one[])=>{
   const scope=registeredScope(entries);
   assert.equal(gmailSenderQuery(scope.rules),'{from:gtbank.com}');
   assert.equal(scope.resolve({institution:'GTBank',accountMask:'1876',currency:'USD'}),null);
   return runCaptureSync({...deps,detector:{...detector,senderRules:scope.rules},requireRegisteredAccount:true,resolveAccount:async hint=>scope.resolve(hint)});
 };
 await registerBanks(f.db,f.profileId,[one]);
 const first=await sync([one]);
 // The unmasked alert belongs to the only registered GTBank account.
 assert.equal(first.added,2);
 assert.equal(first.ignored.account_not_registered,2);
 assert.equal(await cursor(),'done');
 await registerBanks(f.db,f.profileId,[one]);
 assert.equal(await cursor(),'done');
 await registerBanks(f.db,f.profileId,[one,two]);
 assert.equal(await cursor(),null);
 const second=await sync([one,two]);
 assert.equal(second.added,1);
 assert.equal(second.matched,1);
 assert.deepEqual((await f.ledger.listTransactions(f.profileId)).map(x=>x.accountId).sort(),[one.id,one.id,two.id].sort());
});

test('first Gmail grant targets signed-in Google identity and rejects a different mailbox',async()=>{
  const store=new MemorySecretStore();
  const email='ada@example.test';
  const tokens=new GmailTokenManager(store,{
    async authorize(target,interactive){assert.equal(target,email);assert.equal(interactive,true);return 'access'},
    async clearToken(){},async revoke(){}
  },'mailbox',email);
  await assert.rejects(tokens.connect(async()=>'someone@example.test'),ConsentRequiredError);
  assert.equal(await store.getItem('mailbox'),null);
  await tokens.connect(async()=>email);
  assert.equal(await store.getItem('mailbox'),email);
});
