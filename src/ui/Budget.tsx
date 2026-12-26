import {useEffect,useState} from 'react';
import {Text,View,useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {cycles,period,totals,type Budget,type Cycle} from '../engine/budget';
import {addDays,startOfMonth} from '../engine/dates';
import {Bar,cash,Chips,Field,Hero,Page,useJourney,useStats} from './Journey';
import {Button,Toggle} from './kit';
import {Amount,Empty,LimitRing,ObjectIcon,Wash} from './Visuals';
import {Landscape} from './Welcome';
import {colors,useStyles,type as font} from './theme';

function PlanIllustration(){
 const s=useStyles();
 const {height,fontScale}=useWindowDimensions();
 const insets=useSafeAreaInsets();
 const available=(height-insets.top-insets.bottom)/Math.max(1,fontScale);
 const compact=available<700;
 const scale=available < 620 ? 0.45 : compact ? 0.7 : available >= 840 ? 1.2 : 1;
 return <View style={[s.card,{backgroundColor:colors.card,borderColor:colors.hairline,borderRadius:28,
   overflow:'hidden',padding:compact?16:24,paddingBottom:180*scale}]}>
   <Landscape scale={scale}/>
   <Text style={[s.title,{color:colors.ink,fontWeight:'800',maxWidth:235},compact&&font.headline]}>Make room for more.</Text>
 </View>;
}

export function BudgetScreen(){
 const s=useStyles();
 const {profile,save,suggestion,suggest}=useJourney();
 const {today,range,days}=useStats();
 const [draft,edit]=useState<Budget|null>(null);
 const [history,show]=useState(false);
 const [saving,busy]=useState(false);
 function create(category?:string){
   edit({start:today,end:today,cycle:(profile.answers[1] as Cycle)??'Monthly',repeat:profile.answers[4]!=='Just once',income:'',lines:category?[{name:category,value:'',target:false}]:[]});
 }
 useEffect(()=>{if(suggestion){create(suggestion);suggest(null);show(false)}},[suggestion]);
 if(draft){
   const update=(patch:Partial<Budget>)=>edit({...draft,...patch});
   const dates=period(draft,draft.start);
   const {budget,targets,income,left,valid}=totals(draft);
   const prev=addDays(startOfMonth(today),-1);
   const options=days>=30?range(startOfMonth(prev),prev).categories:[];
   return <Page tab title="Create plan" back={()=>edit(null)} actions={
     <Button label="Save plan" disabled={!valid||!dates} busy={saving} onPress={async()=>{busy(true);if(await save({plans:[draft,...profile.plans]})){edit(null);show(false)}busy(false)}}/>
   }>
   <Chips values={cycles} value={draft.cycle} pick={v=>update({cycle:v as Cycle})}/>
   <View style={s.card}>
    <Field label="Starts on · YYYY-MM-DD" value={draft.start} onChange={start=>update({start})}/>
    {draft.cycle==='Custom'?<Field label="Ends on · YYYY-MM-DD" value={draft.end} onChange={end=>update({end})}/>:<Text style={s.body}>Ends on {dates?.to??'—'}</Text>}
    {!dates&&<Text style={s.error}>Check the start and end dates.</Text>}
    <Toggle label="Repeat each cycle" detail={dates&&draft.repeat?'Next cycle starts '+dates.next:'Keep these amounts for the next cycle.'} value={draft.repeat} onChange={repeat=>update({repeat})}/>
   </View>
   {!!profile.answers[0]&&<Text style={s.body}>Monthly income range · {profile.answers[0]} · Focus on {profile.answers[2]}</Text>}
   <Field numeric label="Income per cycle · ₦" value={draft.income} onChange={v=>update({income:v})}/>
   <View style={s.card}><Text style={s.heading}>{cash(budget+targets)} planned</Text><Bar part={budget+targets} total={income}/>
   <Text style={s.body}>Budget {cash(budget)} · Targets {cash(targets)}</Text>
   <Text style={left<0?s.error:s.label}>{left<0?cash(-left)+' over income':cash(left)+' left to plan'}</Text></View>
   {[false,true].map(target=><View key={String(target)} style={{gap:12}}>
    <Text style={s.heading}>{target?'Savings & investing targets':'Budget categories'}</Text>
    {!target&&<Text style={s.body}>{options.length?'Choose a suggestion from last month or enter an amount.':'Add your own amounts until there’s enough history for suggestions.'}</Text>}
    {!target&&options.filter(o=>!draft.lines.some(l=>l.name===o.category)).map(o=><Button key={o.category} variant="secondary" label={o.category+' · '+cash(o.spentKobo)} onPress={()=>update({lines:[...draft.lines,{name:o.category,value:String(o.spentKobo/100),target}]})}/>)}
    {draft.lines.map((line,i)=>{
     if(line.target!==target)return null;
     const change=(patch:Partial<typeof line>)=>update({lines:draft.lines.map((x,j)=>i===j?{...x,...patch}:x)});
     return <View key={i} style={s.card}>
     <Field label={target?'Target name':'Category'} value={line.name} onChange={name=>change({name})}/>
     {!target&&!!profile.categories.length&&<Chips values={profile.categories} value={line.name} pick={name=>change({name})}/>}
     <Field numeric label="Amount · ₦" value={line.value} onChange={value=>change({value})}/>
     <Button variant="ghost" label="Remove" onPress={()=>update({lines:draft.lines.filter((_,j)=>i!==j)})}/></View>
    })}
    <Button variant="secondary" label={target?'＋ Add a target':'＋ Add a budget category'} onPress={()=>update({lines:[...draft.lines,{target,name:'',value:''}]})}/>
   </View>)}
   {!valid&&<Text style={s.body}>Enter income and at least one uniquely named allocation. Use positive amounts with up to two decimal places.</Text>}
   </Page>
 }
 const plans=profile.plans;
 const current=plans.find(p=>{const d=period(p,today);return d&&d.from<=today&&d.to>=today});
 const actions=history
   ? !plans.length&&<Button label="Create a plan" onPress={()=>create()}/>
   : <>
       <Button label={plans.length?'Create a plan':'Create your plan'} onPress={()=>create()}/>
       <Button variant="ghost" label="History" onPress={()=>show(true)}/>
     </>;
 return <Page tab title={history?'Plan history':'Plan'} back={history?()=>show(false):undefined} actions={actions}>
 {!history&&<>
 {!plans.length?<PlanIllustration/>:<Text style={s.title}>Make room for more.</Text>}
 <Text style={s.body}>Give each category a budget and set savings targets. Spendi tracks your plan. Your money stays at your bank.</Text>
 </>}
 {history&&!plans.length&&<Empty title="No plans saved yet" detail="Your previous budgets and savings targets will appear here."/>}
 {plans.map((plan,i)=>{
   if(!history&&plan!==current&&plan.start<=today)return null;
   const d=period(plan,history?plan.start:today)!;
   const {budget,targets}=totals(plan);
   const sum=range(d.from,d.to<today?d.to:today);
   return <View key={i} style={{gap:12}}>
   <Hero title={plan.cycle+' · '+d.from+' – '+d.to} value={cash(budget)} detail={'Budget · '+cash(sum.spentKobo)+' spent · '+cash(targets)+' to set aside'}/>
   {targets>0&&<Wash tint={colors.mist}>
    <View style={s.row}>
      {sum.savings.outKobo>=targets&&<ObjectIcon name="reached"/>}
      <View style={{flex:1,gap:5}}>
        <Text style={[font.row,{color:colors.ink}]}>{sum.savings.outKobo>=targets?'✓ Savings target reached':'Savings this cycle'}</Text>
        <Text style={[font.meta,{color:colors.muted}]}>{cash(sum.savings.outKobo)} recorded as savings · {cash(targets)} total target</Text>
      </View>
    </View>
    <Bar part={sum.savings.outKobo} total={targets} reached={sum.savings.outKobo>=targets}/>
   </Wash>}
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
   {plan.lines.map((l,j)=>{
     const spent=sum.categories.filter(x=>x.category.trim().toLowerCase()===l.name.trim().toLowerCase()).reduce((t,x)=>t+x.spentKobo,0);
     const value=Math.round(Number(l.value)*100);
     if(l.target)return <View key={j} style={[s.card,{width:'100%'}]}><Text style={s.heading}>{l.name}</Text>
       <Text style={s.body}>Savings target · {cash(value)}</Text></View>;
     const over=spent>value;
     return <Wash key={j} tint={over?colors.washRed:colors.washSage} style={{flexBasis:140,flexGrow:1,maxWidth:'100%'}}>
       <LimitRing spent={spent} limit={value}/>
       <Text style={[font.row,{color:colors.ink}]}>{l.name}</Text>
       <Amount value={cash(spent)} dim={colors.muted} style={[font.section,{color:colors.ink}]}/>
       <Text style={[font.meta,{color:over?colors.bad:colors.muted}]}>{cash(Math.abs(spent-value))} {over?'over':'left'} · {cash(value)} limit</Text>
     </Wash>
   })}
   </View>
   {plan.repeat&&<Text style={s.body}>Repeats from {d.next}</Text>}
   {!history&&<Button variant="secondary" label="Revise plan" onPress={()=>edit({...plan})}/>}
   </View>
 })}
 {!history&&!!plans.length&&!current&&<Text style={s.body}>No active plan today. View previous plans in History.</Text>}
 </Page>
}
