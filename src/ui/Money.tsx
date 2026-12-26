import {recentAlert,suggestions} from '../engine/gmailRanking';
import {needsLabel} from '../notify/nudges';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { money } from '../domain/display';
import { lagosDate } from '../domain/validation';
import type { TransactionRecord as Row, Purpose } from '../domain/types';
import { LedgerContext, useLedgerData } from './LedgerContext';
import { Amount } from './Visuals';
import { Banner, Button, Field, Pill } from './kit';
import { Landscape } from './Welcome';
import { colors as c, styles as s, Night } from './theme';

export function amount(value:number|bigint,currency:string){
  return money(value,currency).replace('NGN ','₦').replace(/\.00$/,'');
}
const Review = createContext<{count:number;open:(id?:string)=>void}>({count:0,open:()=>{}});
/** Review queue: `open()` starts every pending card, `open(id)` that transaction when it still needs a label. */
export const useReviewQueue=()=>useContext(Review);
const EditContext=createContext<(r:Row)=>Promise<boolean>>(async()=>false);
export const useReviewEdit=()=>useContext(EditContext);
export const eligible=needsLabel;
export function ReviewProvider({children,request}:{children:ReactNode;request?:{id:string|null;all?:boolean}|null}){
  const data=useLedgerData();
  const [edits,setEdits]=useState<Record<string,Row>>({});
  const rows=data.rows.map(r=>edits[r.id]??r);
  const [failure,fail]=useState('');
  async function applyEdit(updated:Row){
    if(!data.session){setEdits(old=>({...old,[updated.id]:updated}));return true}
    try{
      await data.session.ledger.updateTransaction(data.session.profileId,updated.id,{...(updated.direction && {direction:updated.direction}),narration:updated.narration,purpose:updated.purpose!,category:updated.category});
      await data.session.notifications.inbox.resolveTransaction(data.session.profileId,updated.id);
      await data.refresh();
      fail('');return true;
    }catch{fail('Could not confirm this change. Refresh and try again.');return false}
  }
  const pending=rows.filter(r=>eligible(r)&&(!r.deferredUntil||r.deferredUntil<=lagosDate()));
  const [queue,setQueue]=useState<Row[]>([]);
  const [index,setIndex]=useState(0);
  const handled=useRef<typeof request>(null);
  useEffect(()=>{
    if(!request||handled.current===request||data.refreshing||data.error)return;
    handled.current=request;
    const target=request.id?pending.filter(r=>r.id===request.id):request.all?pending:pending.filter(r=>r.gmailAt);
    if(target.length)open(target);
    else fail('This review is already complete.');
  },[request,data.refreshing,data.error,data.rows]);
  const seen=useRef<Set<string>|null>(null);
  function open(items:Row[]){setIndex(0);setQueue(items);}
  useEffect(()=>{
    if(data.refreshing || data.error)return;
    const previous=seen.current;
    seen.current=new Set(data.rows.map(r=>r.id));
    if(previous && !queue.length){
      const fresh=data.rows.filter(r=>!previous.has(r.id)&&eligible(r)&&!r.narration&&recentAlert(r.gmailAt));
      if(fresh.length)open(fresh);
    }
  },[data.rows,data.refreshing,data.error,queue.length]);
  const [saving,setSaving]=useState(false);
  const [confirmation,confirm]=useState('');
  useEffect(()=>{
    if(!confirmation)return;
    const timer=setTimeout(()=>confirm(''),2600);
    return ()=>clearTimeout(timer);
  },[confirmation,index]);
  const close=()=>setQueue([]);
  const next=()=>index+1<queue.length?setIndex(index+1):close();
  const row=queue[index];
  return <LedgerContext.Provider value={{...data,rows}}>
    <Review.Provider value={{count:pending.length,open:id=>{const one=id?pending.filter(r=>r.id===id):[];open(one.length?one:pending)}}}><EditContext.Provider value={applyEdit}>{!!failure&&!row&&<Text style={s.error}>{failure}</Text>}{children}
      {!!confirmation&&!row&&<View pointerEvents="none" style={{position:'absolute',bottom:104,alignSelf:'center'}}><Pill tone="good" label={confirmation}/></View>}
    </EditContext.Provider></Review.Provider>
    {row && <Modal visible animationType="slide" onRequestClose={()=>{if(!saving)close()}}>
      <Night.Provider value={false}><SafeAreaView style={s.screen}>
        <ScrollView key={row.id} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content,{backgroundColor:c.paper,flexGrow:1,width:"100%",maxWidth:520,alignSelf:"center",paddingHorizontal:16,gap:12}]}>
          <View style={s.row}>
            <Button label="Back" disabled={saving} variant="ghost" onPress={()=>index?setIndex(index-1):close()}/>
            <Text style={s.label}>{index+1} of {queue.length}</Text>
            <Button label="Close" disabled={saving} variant="ghost" onPress={close}/>
          </View>
          <View accessibilityRole="progressbar" accessibilityValue={{min:0,max:queue.length,now:index+1}} style={{height:10,backgroundColor:'#C8DBCF',borderRadius:5}}>
            <View style={{height:10,borderRadius:5,width:`${100*(index+1)/queue.length}%`,backgroundColor:c.lime,borderWidth:1,borderColor:c.ink}}/>
          </View>
          {!!failure&&<Banner tone="bad" title={failure}/>}
          {!!confirmation&&<Pill tone="good" label={confirmation}/>}
          <ReviewCard saving={saving} row={edits[row.id]??rows.find(item=>item.id===row.id)??row} apply={async updated=>{
            if(saving)return;
            setSaving(true);
            if(await applyEdit(updated)){
              confirm(data.session?'Changes saved':'Applied for this session');
              next();
            }
            setSaving(false);
          }} skip={next}/>
        </ScrollView>
      </SafeAreaView></Night.Provider>
    </Modal>}
  </LedgerContext.Provider>;
}
const purposes:Record<Purpose,string>={income:'Income',expense:'Expense',fee:'Fee',own_transfer:'Own transfer',savings:'Savings',loan:'Loan',refund:'Refund',reversal:'Reversal'};
function ReviewCard({row,apply,skip,saving}:{saving:boolean;row:Row;apply:(r:Row)=>void;skip:()=>void}){
  const {session,categoryOptions,transferName,rows}=useLedgerData();
  const recent=suggestions(row,rows).filter(label=>!categoryOptions||categoryOptions.includes(label));
  const debit=row.direction==='debit';
  const [description,describe]=useState(row.narration??row.counterparty??'');
  const [purpose,choose]=useState<Purpose>(row.purpose??(debit?'expense':'income'));
  const [category,categorise]=useState(row.category??'');
  return <>
    <View style={{backgroundColor:c.hillMiddle,borderRadius:28,marginHorizontal:16,paddingBottom:14}}>
      <View style={{position:'absolute',bottom:7,top:10,left:-8,right:-8,borderRadius:26,backgroundColor:c.sky}}/>
      <View style={[m.card,{alignItems:'center',marginHorizontal:-16,gap:8}]}>
        <Text style={m.badge}>{debit?'↗':'↙'}</Text>
        <Text style={s.heading}>{row.accountName??'Unknown account'}</Text>
        <Text style={s.body}>{row.date} · Money {debit?'out':'in'}</Text>
        <Amount value={amount(row.amountKobo,row.currency)} style={{color:debit?c.ink:c.good,width:'100%',textAlign:'center'}}/>
        {!!row.gmailAt&&<View style={{backgroundColor:c.softPill,padding:12,borderRadius:18,gap:4}}>
          <Pill label="From Gmail" tone="neutral"/>
          <Text style={s.body}>The amount comes from your bank alert and can’t be edited here.</Text>
        </View>}
        <Text style={m.hint}>{row.narration || row.counterparty || 'No description came with this transaction.'}</Text>
      </View>
    </View>
    <Text style={s.heading}>What was this for?</Text>
    {debit&&purpose==='expense'&&recent.length>0&&<>
      <Text style={s.body}>From your recent choices</Text>
      <View style={s.chips}>{recent.map(label=><Chip disabled={saving} key={label} label={label} selected={category===label} press={()=>{categorise(label);if(!description.trim())describe(label)}}/>)}</View>
    </>}
    <Field icon="description" label="Description" placeholder="Add a description" editable={!saving} value={description} onChangeText={describe}/>
    <Text style={s.label}>Purpose</Text>
    <View style={s.chips}>{(Object.keys(purposes) as Purpose[]).filter(p=>debit?p!=='income'&&p!=='refund':p!=='expense'&&p!=='fee').map(p=>
      <Chip disabled={saving} key={p} label={p==="own_transfer"&&transferName?transferName:purposes[p]} selected={p===purpose} press={()=>{choose(p);categorise('');}}/>)}</View>
    {purpose==='expense'&&<>
      <Text style={s.label}>Spending category</Text>
      <View style={s.chips}>{(categoryOptions??['Food','Transport','Data','Rent','Shopping','Bills']).filter(label=>!recent.includes(label)).map(label=><Chip disabled={saving} key={label} label={label} selected={category===label} press={()=>categorise(label)}/>)}</View>
      <Field icon="category" label="Category" editable={!saving} placeholder="Or type a category" value={category} onChangeText={categorise}/>
    </>}
    <Pill tone="warn" label={session?'Draft · Not saved yet':'Draft · Session only'}/>
    <Button busy={saving} label={session?'Save changes':'Apply for this session'} disabled={!description.trim()||(purpose==='expense'&&!category.trim())}
      onPress={()=>apply({...row,narration:description.trim(),purpose,category:category.trim()||null,needsReview:row.accountId?0:1})}/>
    <Button disabled={saving} label="Review later" variant="ghost" onPress={skip}/>
  </>;
}
function Chip({label,selected,press,disabled=false}:{disabled?:boolean;label:string;selected:boolean;press:()=>void}){
  return <Pressable accessibilityRole="button" accessibilityState={{selected,disabled}} disabled={disabled} onPress={press} style={[s.chip,{borderRadius:30,minHeight:46,justifyContent:'center'},selected&&s.selectedChip]}><Text style={s.label}>{label}</Text></Pressable>;
}
export function ReviewButton(){
  const {count,open}=useContext(Review);
  return count?<Pressable accessibilityRole="button" onPress={()=>open()} style={[s.row,m.hint]}>
    <Text style={[s.label,{flex:1,marginTop:0}]}>Review {count} transaction{count===1?'':'s'}</Text><Text style={s.heading}>→</Text>
  </Pressable>:null;
}
export function Home(){
  const {rows,refresh,refreshing,error,add}=useLedgerData();
  const nav=useNavigation<NavigationProp<{Transactions:undefined}>>();
  const [week,setWeek]=useState(false);
  const [today,setToday]=useState(()=>lagosDate());
  useEffect(()=>{const timer=setInterval(()=>setToday(lagosDate()),30000);return ()=>clearInterval(timer);},[]);
  const start=new Date(today+'T00:00:00Z');
  start.setUTCDate(week?start.getUTCDate()-(start.getUTCDay()+6)%7:1);
  const from=start.toISOString().slice(0,10);
  const period=rows.filter(r=>r.currency==='NGN'&&r.status==='posted'&&r.date>=from&&r.date<=today);
  let earned=0n,spent=0n;
  for(const r of period){
    if(r.direction==='credit'&&r.purpose==='income')earned+=BigInt(r.amountKobo);
    if(r.direction==='debit'&&(r.purpose==='expense'||r.purpose==='fee'))spent+=BigInt(r.amountKobo);
  }
  return <SafeAreaView edges={['top']} style={{flex:1,backgroundColor:c.mist}}>
    <ScrollView style={{backgroundColor:'#68AC83'}} contentContainerStyle={{paddingBottom:24,flexGrow:1}} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>void refresh().catch(()=>{})}/>}>
      <View style={{backgroundColor:c.mist,padding:20,paddingBottom:84,gap:12}}>
        <Landscape/>
        <View style={s.row}><Text style={s.title}>spendi</Text><Pressable accessibilityLabel="Add transaction" accessibilityRole="button" onPress={()=>add()}><Text style={m.badge}>＋</Text></Pressable></View>
        <View style={{flexDirection:'row',gap:6,justifyContent:'center'}}>
          <Chip label="This week" selected={week} press={()=>setWeek(true)}/>
          <Chip label="This month" selected={!week} press={()=>setWeek(false)}/>
        </View>
        <Text style={m.caption}>You earned this {week?'week':'month'}</Text>
        <Text style={m.total} numberOfLines={1} adjustsFontSizeToFit>{amount(earned,'NGN')}</Text>
        <View style={{alignSelf:'center',backgroundColor:c.paper,borderRadius:24,paddingHorizontal:20,paddingVertical:10}}>
          <Text style={[m.caption,{fontSize:18}]}>You spent {amount(spent,'NGN')}</Text>
        </View>
      </View>
      <View style={{marginTop:-48,paddingHorizontal:16,gap:12}}>
        <View style={m.card}>
          {error&&<Text style={s.error}>{error} Pull down to retry.</Text>}
          <ReviewButton/>
          <View style={s.row}><Text style={s.heading}>This {week?'week':'month'}</Text><Text style={s.body}>{period.length} posted</Text></View>
          <Text style={s.body}>Based on recorded naira transactions. Totals exclude entries without a purpose.</Text>
          <Button label="+ Add transaction" style={{borderRadius:30}} onPress={()=>add()}/>
        </View>
        <View style={m.card}>
          <View style={s.row}><Text style={s.heading}>Recent activity</Text><Button label="See all" variant="ghost" onPress={()=>nav.navigate('Transactions')}/></View>
          {period.slice(0,5).map(r=><View key={r.id} style={[s.row,{borderTopWidth:1,borderColor:c.line,paddingVertical:12,flexWrap:'wrap'}]}>
            <View style={{flex:1,minWidth:110}}><Text numberOfLines={1} style={s.label}>{r.narration||'Needs description'}</Text><Text style={s.body}>{r.category||r.purpose?.replace('_',' ')||'Unclassified'} · {r.date.slice(5)}</Text></View>
            <Text style={s.label}>{r.direction==='credit'?'+':r.direction==='debit'?'−':''}{amount(r.amountKobo,'NGN')}</Text>
          </View>)}
          {!period.length&&<Text style={s.body}>{refreshing?'Loading activity…':'No posted naira transactions yet for this period.'}</Text>}
        </View>
      </View>
    </ScrollView>
  </SafeAreaView>;
}
const m=StyleSheet.create({
  card:{padding:18,gap:12,borderRadius:26,backgroundColor:c.card,borderWidth:1,borderColor:c.hairline,elevation:3,shadowColor:c.ink,shadowOpacity:0.09,shadowRadius:10},
  badge:{textAlign:'center',fontSize:24,fontWeight:'700',color:c.ink,backgroundColor:c.lime,width:48,lineHeight:48,borderRadius:24,overflow:'hidden'},
  total:{fontWeight:'900',letterSpacing:-2,fontSize:46,textAlign:'center',color:c.ink},
  caption:{fontWeight:'700',fontSize:16,textAlign:'center',color:c.ink},
  hint:{backgroundColor:c.washLime,color:c.ink,padding:14,borderRadius:16,overflow:'hidden'},
});
