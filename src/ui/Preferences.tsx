import {useState} from 'react';
import {Share,Text,View} from 'react-native';
import {useLedgerData} from './LedgerContext';
import {Bar,cash,Chips,Field,useJourney} from './Journey';
import {Button,Toggle} from './kit';
import {useStyles} from './theme';
import {daysBetween} from '../engine/dates';

const questions=[
 ['What is your monthly income range?',['Below ₦50,000','₦50,000 – ₦150,000','₦150,000 – ₦300,000','₦300,000 – ₦500,000','₦500,000 – ₦1,000,000','Above ₦1,000,000']],
 ['How often do you plan?',['Weekly','2 weeks','Monthly','Custom']],
 ['What do you want to focus on?',['Everyday spending','Saving','Investing']],
 ['What would you like to see first?',['Today','This week','This month']],
 ['How often should a new plan repeat?',['Every cycle','Just once']]
] as const;
export function FinancialPreferences(){
 const s=useStyles();
 const {profile,save,close}=useJourney();
 const [index,move]=useState(0),[answers,set]=useState(profile.answers);
 const [label,options]=questions[index]!;
 return <>
 <Bar part={index+1} total={5}/><Text style={s.body}>{index+1} of 5</Text>
 <Text style={s.heading}>{label}</Text>
 <Chips values={options} value={answers[index]??''} pick={v=>{const next=answers.slice();next[index]=v;set(next)}}/>
 <Button label={index===4?'Save preferences':'Next'} disabled={!answers[index]} onPress={async()=>{if(index<4)move(index+1);else if(await save({answers}))close()}}/>
 {index>0&&<Button label="Previous" variant="ghost" onPress={()=>move(index-1)}/>}</>
}
export function Categories(){
 const s=useStyles();
 const {profile,save,close}=useJourney();
 const [list,set]=useState(profile.categories),[custom,toggle]=useState(profile.customOnly),[transfer,rename]=useState(profile.transfer),[name,type]=useState(''),[aiSort,setAiSort]=useState(profile.aiSort);
 return <>
 <Text style={s.heading}>My categories</Text>
 {list.map(x=><Button key={x} variant="secondary" label={x+' · Remove'} onPress={()=>set(list.filter(v=>v!==x))}/>)}
 <Field label="New category" value={name} onChange={type}/>
 <Button variant="secondary" label="Add category" disabled={!name.trim()||name.length>100||list.some(x=>x.toLowerCase()===name.trim().toLowerCase())} onPress={()=>{set([...list,name.trim()]);type('')}}/>
 <Toggle label="Only my categories" detail="Use your list for new expense categories and review suggestions. Existing entries stay unchanged." value={custom} onChange={toggle}/>
 <Toggle label="Sort older payments with AI" detail="For Gmail debits over 3 days old with no description, Spendi sends only the recipient name and your category list to its AI service. This sorting request excludes amounts, dates and account numbers. Matches below 60% stay unclassified." value={aiSort} onChange={setAiSort}/>
 <Field label="Transfers between my accounts" value={transfer} onChange={rename}/>
 <Text style={s.body}>These transfers are excluded from spending and income.</Text>
 <Button label="Save rules" disabled={!transfer.trim()||custom&&!list.length} onPress={async()=>{if(await save({categories:list,customOnly:custom,transfer:transfer.trim(),aiSort}))close()}}/>
 </>
}
export function Recurring(){
 const s=useStyles();
 const {rows}=useLedgerData();
 const groups=new Map<string,typeof rows>();
 for(const r of rows){
   if(r.currency!=='NGN'||r.status!=='posted'||r.direction!=='debit'||r.purpose!=='expense'||!r.narration)continue;
   const key=JSON.stringify([r.accountId,r.narration.toLowerCase().trim(),r.amountKobo]);
   const group=groups.get(key)??[];group.push(r);groups.set(key,group);
 }
 const charges=[...groups.values()].filter(g=>g.length>=2&&[7,14,30,365].some(n=>g.slice(1).every((r,i)=>Math.abs(daysBetween(r.date,g[i]!.date)-n)<=(n===30?3:1))));
 return <><Text style={s.body}>Possible repeat charges with the same description, account and amount at regular intervals. Confirm with your bank.</Text>
 {charges.map(g=><View key={g[0]!.id} style={s.card}><Text style={s.heading}>{g[0]!.narration}</Text><Text style={s.body}>{cash(g[0]!.amountKobo)} · {g.length} payments · latest {g[0]!.date}</Text></View>)}
 {!charges.length&&<Text style={s.heading}>No recurring charges found yet.</Text>}</>
}
export function Invite(){
 const s=useStyles();
 const [error,set]=useState('');
 return <><Text style={s.body}>Invite a friend to try Spendi. Paid plans, referral rewards and tracking aren’t available.</Text>
 <Button label="Share invite" onPress={()=>{void Share.share({message:'Try Spendi to track spending, review bank alerts and plan your month on your phone.'}).catch(()=>set('Sharing is unavailable on this device.'))}}/>
 {!!error&&<Text style={s.error}>{error}</Text>}</>
}
