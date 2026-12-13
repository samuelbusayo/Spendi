import {test} from 'node:test';
import assert from 'node:assert/strict';
import {period,totals,type Budget} from '../src/engine/budget';
import {CONNECTABLE_SOURCES} from '../src/sources/registry';

const plan:Budget={start:'2026-01-31',end:'2026-02-02',repeat:true,cycle:'Monthly',income:'5000',lines:[
 {name:'Travel',target:false,value:'2600.05'},{name:'Emergency fund',target:true,value:'1500'}
]};
test('Gmail is the only automatic channel',()=>assert.deepEqual(CONNECTABLE_SOURCES,['gmail']));
test('a monthly plan restores the original anniversary after February',()=>{
 assert.deepEqual(period(plan,'2026-02-28'),{from:'2026-02-28',to:'2026-03-30',next:'2026-03-31'});
 assert.equal(period({...plan,repeat:false},'2026-04-01')?.to,'2026-02-27');
});
test('custom cycles repeat inclusive date ranges and reject invalid input',()=>{
 assert.equal(period({...plan,cycle:'Custom'},'2026-02-03')?.to,'2026-02-05');
 assert.equal(period({...plan,cycle:'Custom',end:'2026-01-30'},plan.start),null);
 assert.equal(period({...plan,start:'2026-02-29'},plan.start),null);
 assert.equal(period({...plan,cycle:'2 weeks'},plan.start)?.to,'2026-02-13');
 assert.equal(period({...plan,cycle:'Weekly'},plan.start)?.to,'2026-02-06');
});
test('budgets use exact kobo and keep targets apart from spending',()=>{
 assert.deepEqual(totals(plan),{budget:260005,targets:150000,left:89995,income:500000,valid:true});
 assert.equal(totals({...plan,income:'4000'}).valid,false);
 assert.equal(totals({...plan,lines:[...plan.lines,{...plan.lines[0]!,name:' travel '}]}).valid,false);
 assert.equal(totals({...plan,income:'99999999999999999999999'}).valid,false);
})
