import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './ledgerFixture';
import {Ledger} from '../src/db/ledger';
import {rankRecipient,suggestions,recentAlert,AUTO_AFTER} from '../src/engine/gmailRanking';
import {classificationNotices} from '../src/notify/planner';
import {NotificationInbox} from '../src/notify/inbox';
import {alertInstant} from '../src/capture/dates';
import {aiRanker} from '../src/insights/classifyClient';

const now=Date.parse('2026-12-12T14:00:00Z');
const hour=3600000;
const ago=(hours:number)=>new Date(now-hours*hour).toISOString();

test('recipient ranking is conservative with names and conflicting user labels',()=>{
  assert.equal(rankRecipient('To John Okafor',[]).score,0);
  assert.equal(rankRecipient('To Ojo Provision Store',[]).category,'Groceries');
  const history=['Food','Transport','Food','Transport','Food'].map(category=>({category,counterparty:'To Alex Doe'}));
  assert.equal(rankRecipient('Alex Doe',history).score,0.6);
  assert.equal(rankRecipient('Alex Doe',history.slice(0,4)).score,0.5);
  assert.equal(rankRecipient('Alex Doe',history).category,'Food');
});

test('time window uses transaction time, Lagos offset and receipt fallback',()=>{
  assert.equal(alertInstant('Time: 02:00 pm','2026-12-12',ago(0)),ago(1));
  assert.equal(alertInstant('2026-12-12T12:00:00Z','2026-12-12',ago(0)),ago(2));
  assert.equal(alertInstant('No time','2026-12-12',ago(0)),ago(0));
  assert.equal(recentAlert(ago(15),now),true);
  assert.equal(recentAlert(ago(15),now+1),false);
  assert.equal(recentAlert(ago(-1),now),false);
});

test('Gmail auto-sorting waits past 72h, preserves edits and leaves unknown names for review',async t=>{
  const f=await fixture(t);
  let clock=now;
  const ledger=new Ledger(f.db,randomUUID,()=>new Date(clock).toISOString());
  const id=f.profileId;
  const sourceId=randomUUID();
  await f.db.runAsync("INSERT INTO sources(id,profile_id,kind,name) VALUES (?,?,'gmail','Gmail')",sourceId,id);
  const recipient='To Ayo Provision Store';
  const sample=(age:number,party=recipient)=>f.candidate({sourceId,date:ago(age),gmailAt:ago(age),counterparty:party,narration:null,purpose:null,category:null});
  const imported=[sample(72),sample(73),sample(80,'To Ayo'),sample(15),sample(2)];
  const {transactionIds:ids}=await ledger.saveBatch(id,imported);
  const row=async(index:number)=>(await ledger.getTransaction(id,ids[index]!))!;
  assert.equal((await row(0)).category,null);
  assert.equal((await row(1)).category,'Groceries');
  assert.equal((await row(1)).needsReview,0);
  assert.equal((await row(2)).category,null);
  assert.equal((await row(2)).needsReview,1);
  const inbox=new NotificationInbox(f.db,randomUUID);
  const notices=classificationNotices(await ledger.listTransactions(id),'2026-12-12',now);
  assert.equal(notices.length,3);
  assert.deepEqual(notices.filter(n=>n.transactionId).map(n=>n.transactionId).sort(),ids.slice(3).sort());
  assert.ok(notices.every(n=>!n.publicBody.includes('Ayo')));
  assert.equal((await inbox.add(id,notices)).length,3);
  assert.equal((await inbox.add(id,notices)).length,0);
  clock++;
  await ledger.classifyOlderGmail(id);
  assert.equal((await row(0)).category,'Groceries');
  await ledger.updateTransaction(id,ids[3]!,{purpose:'expense',category:'Food',narration:'Family lunch'});
  assert.deepEqual(suggestions(await row(4),await ledger.listTransactions(id),clock),['Food']);
  clock+=AUTO_AFTER;
  await ledger.classifyOlderGmail(id);
  assert.equal((await row(3)).narration,'Family lunch');
  assert.equal((await row(4)).category,'Food');
  assert.equal((await row(2)).category,null);
  assert.equal((await ledger.saveBatch(id,imported)).added,0);
});

test('AI ranker: only cleaned recipients leave the device and the higher score wins over 72h',async t=>{
  const f=await fixture(t);
  let clock=now;
  const ledger=new Ledger(f.db,randomUUID,()=>new Date(clock).toISOString());
  const id=f.profileId;
  const sourceId=randomUUID();
  await f.db.runAsync("INSERT INTO sources(id,profile_id,kind,name) VALUES (?,?,'gmail','Gmail')",sourceId,id);
  const sample=(age:number,party:string)=>f.candidate({sourceId,date:ago(age),gmailAt:ago(age),counterparty:party,narration:null,purpose:null,category:null});
  const {transactionIds:ids}=await ledger.saveBatch(id,[sample(80,'To Mama Nkechi Foods 0123456789 a@b.co'),sample(90,'To Tunde Bello'),sample(100,'To Kola Chemist'),sample(5,'To Iya Basira')]);
  const sent:unknown[]=[];
  const fetchImpl=(async(_url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));sent.push(body);
    const results=body.items.map((item:{id:string;recipient:string})=>item.recipient.startsWith('Mama')?{id:item.id,category:'Food',confidence:0.82}
      :item.recipient.startsWith('Kola')?{id:item.id,category:'Health',confidence:0.55}:{id:item.id,category:'Unclassified',confidence:0.9});
    return new Response(JSON.stringify({results}),{status:200});
  }) as typeof fetch;
  const ranker=aiRanker({endpoint:'https://ai.example.test',appKey:null,fetchImpl})!;
  const resolved=await ledger.classifyOlderGmail(id,ranker);
  assert.equal(sent.length,1);
  const request=sent[0] as {items:{id:string;recipient:string}[];categories:string[]};
  assert.deepEqual(request.items.map(i=>i.recipient).sort(),['Kola Chemist','Mama Nkechi Foods','Tunde Bello']);
  assert.ok(request.items.every(i=>/^\d+$/.test(i.id)));
  assert.ok(request.categories.includes('Groceries')&&request.categories.includes('Food'));
  assert.ok(!JSON.stringify(request).includes(ids[0]!));
  const row=async(index:number)=>(await ledger.getTransaction(id,ids[index]!))!;
  assert.equal((await row(0)).category,'Food');
  assert.equal((await row(0)).classifiedBy,'ai_model');
  assert.deepEqual([...resolved],[ids[0]]);
  assert.equal((await row(1)).category,null);
  assert.equal((await row(2)).category,null); // 55% stays unclassified
  assert.equal((await row(3)).category,null); // inside 72h is never auto-sorted
  await ledger.classifyOlderGmail(id,ranker);
  assert.equal(sent.length,1); // each row is sent once
  const failing=aiRanker({endpoint:'https://ai.example.test',appKey:null,fetchImpl:(async()=>new Response('{}',{status:502})) as typeof fetch})!;
  clock+=AUTO_AFTER;
  await ledger.classifyOlderGmail(id,failing);
  assert.equal((await row(3)).category,null);
  assert.equal(aiRanker({endpoint:null,appKey:null}),null);
});
