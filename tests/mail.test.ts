import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bankPage} from '../server/bankMail';
import worker from '../server/worker';
import {sha256Hex} from '../src/capture/hash';

test('bank page allows selected transaction alerts only, even when client supplies a query or id',async()=>{
  const calls:string[]=[];
  const read=async<T>(path:string):Promise<T>=>{
    calls.push(path);
    if(path.startsWith('messages?'))return {messages:['aa','bb','cc','dd'].map(id=>({id}))} as T;
    const id=path.split('?')[0]!.split('/')[1]!;
    const sender=id==='bb'?'alerts@gtbank.com.example.org':'alerts@gtbank.com';
    const subject=id==='cc'?'OTP for transaction':'';
    const text=id==='dd'?'Your loan offer is ready':'Debit Alert. Your account was debited NGN 1,200.00. Ref: TEST123456';
    return {id,internalDate:String(Date.now()-10000),payload:{mimeType:'text/plain',
      headers:[{name:'From',value:sender},{name:'Subject',value:subject}],
      body:{data:Buffer.from(text).toString('base64url')}}} as T;
  };
  const page=await bankPage({banks:['GTBank'],query:'in:anywhere',id:'evil'},read,'mail');
  assert.deepEqual(page.alerts.map(a=>a.messageId),['mail:aa']);
  const q=decodeURIComponent(calls[0]!);
  assert.match(q,/from:gtbank.com/);
  assert.doesNotMatch(q,/anywhere|evil|opay/);
  assert.deepEqual(calls.filter(p=>p.includes('format=full')),['messages/aa?format=full','messages/dd?format=full']);
  await assert.rejects(bankPage({banks:['GTBank OR in:anywhere']},read,'mail'));
  assert.equal(calls.length,7);
});

test('Worker binds the Gmail GET proxy to a verified session and server connection',async t=>{
  const env={GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'secret',COMPOSIO_API_KEY:'private',GMAIL_AUTH_CONFIG:'config',
    MAIL_DB:{prepare(sql:string){return {bind(){return this},async run(){},async first<T>(){
      return (sql.includes('sessions')?{owner:'owner'}:{connection:'ca_server'}) as T;
    }}}}};
  const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    assert.match(url,/tools\/execute\/proxy$/);
    const body=JSON.parse(String(init.body));
    assert.equal(body.method,'GET');
    assert.equal(body.connected_account_id,'ca_server');
    assert.equal(body.user_id,'owner');
    calls.push(body.endpoint);
    return Response.json({status:200,data:calls.length===1?{emailAddress:'a@example.test'}:{resultSizeEstimate:0}});
  });
  const send=(path:string,binding:string,auth=true)=>worker.fetch(new Request('https://example.test/mail/'+path,{
    method:'POST',headers:auth?{authorization:'Bearer '+'a'.repeat(72)}:{},
    body:JSON.stringify({binding,banks:['OPay'],method:'DELETE',endpoint:'/trash',connection:'ca_other'})
  }),env);
  assert.equal((await send('page','',false)).status,401);
  assert.equal((await send('page','bad')).status,403);
  const stale=(path:string)=>worker.fetch(new Request('https://example.test/mail/'+path,{
    method:'POST',headers:{authorization:'Bearer '+'a'.repeat(72)},body:JSON.stringify({attempt:'old'})
  }),env);
  assert.equal((await stale('status')).status,403);
  assert.equal((await stale('disconnect')).status,200);
  assert.equal((await send('send','bad')).status,404);
  assert.equal(calls.length,0);
  assert.equal((await send('page',sha256Hex('ca_server'))).status,200);
  assert.equal(calls.length,2);
  assert.match(calls[1]!,/gmail\.googleapis\.com\/gmail\/v1\/users\/me\/messages\?/);
  assert.doesNotMatch(calls[1]!,/trash|ca_other/);
});

test('policy is public without AI or mailbox keys and explains broader grants',async()=>{
  const response=await worker.fetch(new Request('https://example.test/privacy'),{});
  assert.match(await response.text(),/full Gmail access/);
});
