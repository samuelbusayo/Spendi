import {normalizeNarration,SYSTEM_RULES} from './classify';
import type {TransactionRecord} from '../domain/types';

const HOUR=3600000;
export const AUTO_AFTER=72*HOUR;
export const THRESHOLD=0.60;
export function recentAlert(at:string|null|undefined,now=Date.now()){
  const age=now-Date.parse(at??'');
  return age>=0 && age<=15*HOUR;
}

type Example={counterparty:string|null;category:string};
const tokens=(value:string)=>new Set(normalizeNarration(value).split(' ').filter(w=>w.length>1&&!/\d/.test(w)&&!['to','from','limited','ltd','plc','transfer','nip','trf','payment','pos'].includes(w)));
const merchants=[
  ...SYSTEM_RULES.filter(r=>r.purpose==='expense'&&r.category&&r.pattern!=='market'&&r.pattern!=='supermarket')
    .map(r=>({counterparty:r.pattern,category:r.category!})),
  ...['provision store','provisions store','provision shop','provisions','groceries','grocery','supermarket'].map(counterparty=>({counterparty,category:'Groceries'}))
];

/** On-device nearest-neighbour classifier. Score = evidence strength × share of votes.
 * A score is a ranking signal, not a calibrated probability. Only user labels train it. */
export function rankRecipient(name:string|null,history:readonly Example[]){
  const query=tokens(name??'');
  if(!query.size)return {category:null,score:0};
  const neighbours=history.flatMap(({counterparty,category})=>{
    const sample=tokens(counterparty??'');
    const common=[...sample].filter(w=>query.has(w)).length;
    const similarity=common/(sample.size+query.size-common);
    return similarity>=0.6?[{category,weight:similarity}]:[];
  }).sort((a,b)=>b.weight-a.weight).slice(0,10);
  if(!neighbours.length){
    for(const merchant of merchants){
      const words=tokens(merchant.counterparty);
      if(words.size&&[...words].every(w=>query.has(w)))neighbours.push({category:merchant.category,weight:words.size/(words.size+0.5)});
    }
  }
  const votes=new Map<string,number>();
  let total=0,strongest=0;
  for(const {category,weight} of neighbours){
    votes.set(category,(votes.get(category)??0)+weight);
    total+=weight;strongest=Math.max(strongest,weight);
  }
  const best=[...votes].sort((a,b)=>b[1]-a[1])[0];
  return best?{category:best[0],score:strongest*(best[1]/total)}:{category:null,score:0};
}

/** Recent user choices only, with a boost for the same recipient. */
export function suggestions(row:TransactionRecord,rows:readonly TransactionRecord[],now=Date.now()){
  const votes=new Map<string,number>();
  for(const r of rows){
    if(!r.userEdited||r.id===row.id||r.status!=='posted'||r.purpose!=='expense'||!r.category)continue;
    const age=now-Date.parse(r.editedAt??r.date);
    if(!(age>=0&&age<=30*24*HOUR))continue;
    const boost=row.counterparty&&r.counterparty&&normalizeNarration(row.counterparty)===normalizeNarration(r.counterparty)?4:1;
    votes.set(r.category,(votes.get(r.category)??0)+boost/(1+age/(7*24*HOUR)));
  }
  return [...votes].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([category])=>category);
}

/** Expense categories offered to the AI sorter: built-in ones plus the person's own, or only theirs. */
export function sortCategories(prefs:{customOnly?:boolean;categories?:string[]}){
  const own=(prefs.categories??[]).map(c=>c.trim()).filter(Boolean);
  if(prefs.customOnly)return [...new Set(own)];
  const builtIn=SYSTEM_RULES.filter(r=>r.purpose==='expense'&&r.category).map(r=>r.category!);
  return [...new Set([...builtIn,'Groceries',...own])];
}
