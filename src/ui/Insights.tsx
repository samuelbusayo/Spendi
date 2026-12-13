import {liquidFunds} from '../engine/safeToSpend';
import {useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {useNavigation,type NavigationProp} from '@react-navigation/native';
import {addDays,daysBetween,endOfMonth,startOfMonth,startOfWeek} from '../engine/dates';
import {previousPeriod,type PeriodSummary} from '../engine/analytics';
import {day,period,totals} from '../engine/budget';
import {useLedgerData} from './LedgerContext';
import {Bar,cash,Chips,Field,Hero,Page,useJourney,useStats} from './Journey';
import {Button} from './kit';
import {colors as c,useStyles} from './theme';

const percent=(part:number,total:number)=>total>0?Math.round(100*part/total):0;
function Categories({data,prior,scale}:{data:PeriodSummary;prior?:PeriodSummary;scale?:number}){
 const s=useStyles();
 const {rows}=useLedgerData();
 const [selected,set]=useState('');
 return <View style={s.card}><Text style={s.heading}>Where it went</Text>
 <Text style={s.body}>{data.from} – {data.to} · {data.transactionIds.length} posted · {data.unresolved.count} unresolved</Text>
 {!data.categories.length&&<Text style={s.body}>No recorded spending here yet.</Text>}
 {data.categories.map(item=>{
   const before=prior?.categories.find(x=>x.category===item.category)?.spentKobo;
   const change=before?Math.round(100*(item.spentKobo-before)/before):null;
   return <View key={item.category}><Pressable accessibilityRole="button" accessibilityState={{expanded:selected===item.category}} style={{gap:8,paddingVertical:8}} onPress={()=>set(selected===item.category?'':item.category)}>
   <Text style={s.label}>{item.category}   ·   {cash(item.spentKobo)}   ›</Text>
   <Bar part={item.spentKobo} total={data.spentKobo}/>
   <Text style={s.body}>{percent(item.spentKobo,data.spentKobo)}% · {item.count} {item.count===1?'payment':'payments'}{change!==null?' · '+(change>0?'+':'')+change+'% vs previous period':''}{scale?' · projected '+cash(Math.round(item.spentKobo*scale)):''}</Text>
   </Pressable>{selected===item.category&&rows.filter(r=>item.transactionIds.includes(r.id)).map(r=><Text style={s.body} key={r.id}>{r.date} · {r.narration||item.category} · {cash(r.amountKobo)}</Text>)}</View>
 })}</View>
}
function Compare({labels,values}:{labels:[string,string];values:[number,number]}){
 const s=useStyles();
 return <View style={s.card}>{labels.map((name,i)=><View key={name} style={{gap:8}}><Text style={s.label}>{name}   {cash(values[i]!)}</Text><Bar part={values[i]!} total={Math.max(...values)}/></View>)}</View>
}
export function Trends(){
 const s=useStyles();
 const {close}=useJourney();
 const {accounts}=useLedgerData();
 const {range,today}=useStats();
 const [id,select]=useState('');
 const [mode,choose]=useState('This month');
 const [start,setStart]=useState(startOfMonth(today)),[end,setEnd]=useState(today);
 const to=mode==='Custom'?end:mode==='Last month'?addDays(startOfMonth(today),-1):today;
 const from=mode==='Custom'?start:startOfMonth(to);
 const data=day(from)&&day(to)&&from<=to?range(from,to,id):null;
 const prior=data?previousPeriod(from,to):null;
 return <Page title="Spending trends" back={close}>
 <Chips values={['All accounts',...accounts.filter(a=>a.currency==='NGN').map(a=>a.name)]} value={accounts.find(a=>a.id===id)?.name??'All accounts'} pick={v=>select(accounts.find(a=>a.name===v&&a.currency==='NGN')?.id??'')}/>
 <Chips values={['This month','Last month','Custom']} value={mode} pick={choose}/>
 {mode==='Custom'&&<><Field label="From · YYYY-MM-DD" value={start} onChange={setStart}/><Field label="To · YYYY-MM-DD" value={end} onChange={setEnd}/></>}
 {data&&prior?<><Hero title="Spent" value={cash(data.spentKobo)} detail={'Net '+cash(data.earnedKobo-data.spentKobo)+' · '+data.transactionIds.length+' transactions'}/>
 <Compare labels={['Income','Spending']} values={[data.earnedKobo,data.spentKobo]}/>
 <Text style={s.body}>Compared with {prior.from} – {prior.to}</Text>
 <Categories data={data} prior={range(prior.from,prior.to,id)}/></>:<Text style={s.error}>Enter valid dates in chronological order.</Text>}</Page>
}
type Routes={Plan:undefined;Insights:undefined};
/** Story-led Insights tab. See src/ui/insights/. */
export {InsightsScreen as Insights} from './insights/InsightsScreen';
export function HomeExtras(){
 const s=useStyles();
 const {range,today,days}=useStats();
 const {open,profile}=useJourney();
 const nav=useNavigation<NavigationProp<Routes>>();
 const {accounts,balances=[],rows}=useLedgerData();
 const [hidden,hide]=useState(true);
 const funds=liquidFunds(balances,rows,'NGN',today);
 const start=startOfWeek(today);
 const week=range(start,today),prior=range(addDays(start,-7),addDays(today,-7));
 const plan=profile.plans.find(p=>{const d=period(p,today);return d&&d.from<=today&&d.to>=today});
 const dates=plan&&period(plan,today);
 const daily=plan&&dates?Math.max(0,Math.floor((totals(plan).budget-range(dates.from,today).spentKobo)/(daysBetween(today,dates.to)+1))):null;
 return <>
 <View style={s.card}><Text style={s.heading}>Your coverage</Text>
 <Text style={s.body}>Posted naira activity · {days?days+(days===1?' day since your first entry':' days since your first entry'):'No history yet'}. Gaps may affect totals.</Text>
 <Bar part={days} total={30}/>
 {funds.liquid!==null&&<><Text style={s.heading}>Estimated balance · {hidden?'••••':cash(funds.liquid)}</Text>
 <Text style={s.body}>Based on recorded naira balances. {funds.missing.length} missing · {funds.stale.length} may be outdated.</Text>
 <Button variant="secondary" label={hidden?'Show balance':'Hide balance'} onPress={()=>hide(!hidden)}/></>}
 <Button variant="ghost" label={accounts.length+(accounts.length===1?' account  ›':' accounts  ›')} onPress={()=>open('Accounts')}/></View>
 <Button label={daily===null?'Plan your daily spending':'Daily budget left · '+cash(daily)} onPress={()=>nav.navigate('Plan')}/>
 <Text style={s.heading}>Spending pattern</Text>
 <Compare labels={['Last week to this day','This week']} values={[prior.spentKobo,week.spentKobo]}/>
 {week.categories[0]&&<Text style={s.body}>Mostly {week.categories[0].category} · {cash(week.categories[0].spentKobo)}</Text>}
 <Button label="See trends" variant="secondary" onPress={()=>open('Spending trends')}/>
 </>
}
