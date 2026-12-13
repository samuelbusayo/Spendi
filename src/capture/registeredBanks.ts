import {DEFAULT_SENDER_RULES, compact} from './senders';
import type {AccountHint} from './candidate';
import type {LedgerDatabase} from '../db/connection';
import {Preferences} from '../settings/preferences';

// Search aliases only. See JOURNEY.md for directory sources.
const codes:Record<string,string>={
 'Access Bank':'044 000014','Ecobank':'050 000010','Fidelity Bank':'070 000007','First Bank':'011 000016',
 FCMB:'214 000003',GTBank:'058 000013','Keystone Bank':'082 000002','Polaris Bank':'076 000008',
 'Providus Bank':'101 000023','Stanbic IBTC':'221 000012','Sterling Bank':'232 000001','Union Bank':'032 000018',
 UBA:'033 000004','Wema Bank':'035 000017','Zenith Bank':'057 000015',Kuda:'090267',Moniepoint:'090405',
 OPay:'100004',PalmPay:'100033'
};
export const banks=DEFAULT_SENDER_RULES.filter(r=>r.emailDomains.length).map(r=>({
 name:r.institution, label:r.institution==='Wema Bank'?'ALAT by Wema Bank':r.institution,
 aliases:[r.institution,...r.smsSenders,...(codes[r.institution]??'').split(' ')].map(compact)
})).sort((a,b)=>a.label.localeCompare(b.label));
export function searchBanks(query:string){
 const q=compact(query);
 return banks.filter(b=>compact(b.label).includes(q)||b.aliases.some(a=>a.includes(q)));
}
export type BankEntry={bank:string;ending:string};
export type Registration=BankEntry & {id:string};
export const bankKey='capture.gmail.accounts.v1';
export const bankLabel=(entry:BankEntry)=>entry.bank+' ••'+entry.ending;
export function validBank(entry:BankEntry){
 return banks.some(b=>b.name===entry.bank)&&/^\d{4}$/.test(entry.ending);
}
export function registeredScope(entries:Registration[]){
 const rules=DEFAULT_SENDER_RULES.filter(rule=>entries.some(e=>validBank(e)&&e.bank===rule.institution));
 const resolve=({institution,accountMask,currency}:AccountHint)=>{
   if(currency!=='NGN')return null;
   // Banks alert only their own customers: an alert with no account number belongs to the
   // user's single registered account at that bank. Two or more stay unassigned for review.
   const atBank=entries.filter(e=>e.bank===institution);
   if(!accountMask)return atBank.length===1?atBank[0]!.id:null;
   if(accountMask.length!==4)return null;
   const matches=atBank.filter(e=>e.ending===accountMask);
   return matches.length===1?matches[0]!.id:null;
 };
 return {rules,resolve};
}
export async function registerBanks(db:LedgerDatabase,profileId:string,entries:Registration[]){
 if(!entries.length||entries.some(e=>!validBank(e))||new Set(entries.map(bankLabel)).size!==entries.length)
   throw new Error('Choose distinct accounts from supported banks.');
 await db.transactionAsync(async tx=>{
   for(const entry of entries){
     if(!await tx.getFirstAsync("SELECT id FROM accounts WHERE profile_id=? AND id=? AND currency='NGN' AND name=?",profileId,entry.id,bankLabel(entry)))
       throw new Error('Could not match this account to your profile.');
   }
   const prefs=new Preferences(tx);
   const previous=await prefs.get<Registration[]>(profileId,bankKey,[]);
   if(JSON.stringify(previous)!==JSON.stringify(entries)){
     await prefs.set(profileId,bankKey,entries);
     await tx.runAsync("UPDATE sources SET sync_cursor=NULL WHERE profile_id=? AND kind='gmail'",profileId);
   }
 });
}

// CBN revised NUBAN standard. NIP routing codes are not CBN institution codes.
export function checkNumber(bank:string,number:string){
 if(!/^\d{10}$/.test(number)||/^0+$/.test(number)||!codes[bank])return 'invalid';
 const institution=codes[bank]!.split(' ')[0]!;
 if(institution.length!==3)return 'format';
 const digits='000'+institution+number.slice(0,9);
 const sum=[...digits].reduce((n,d,i)=>n+Number(d)*[3,7,3][i%3]!,0);
 return (10-sum%10)%10===Number(number[9])?'checksum':'invalid';
}
