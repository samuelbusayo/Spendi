import {createContext,useContext,useState,type ReactNode} from 'react';
import {useWindowDimensions,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {type Budget} from '../engine/budget';
import type {GistTone} from '../insights/types';
import {lagosDate} from '../domain/validation';
import {summarizePeriod} from '../engine/analytics';
import {startOfMonth,daysBetween} from '../engine/dates';
import {useLedgerData} from './LedgerContext';
import {colors as c,useStyles} from './theme';
import {Button} from './kit';
import {amount} from './Money';

export type Panel='Add to Spendi'|'Accounts'|'Import statement'|'Transaction sources'|'Notifications'|'Categories'|'Financial preferences'|'Recurring charges'|'Edit profile'|'Security & privacy'|'Invite friends'|'Help & feedback'|'Appearance'|'Home-screen widget'|'Spending trends'|'Device settings'|'Permissions';
export const defaults={first:'',last:'',phone:'',referral:'',categories:[] as string[],customOnly:false,transfer:'Own transfer',answers:[] as string[],plans:[] as Budget[],mask:true,appearance:'Light',aiStories:false,aiSort:false,gistTone:'pidgin' as GistTone};
export type Profile=typeof defaults;
export type JourneyState={
 profile:Profile; save:(patch:Partial<Profile>)=>Promise<boolean>; open:(panel:Panel)=>void; close:()=>void;
 suggestion:string|null; suggest:(name:string|null)=>void; unread:number; gmail:string;
};
export const Journey=createContext<JourneyState|null>(null);
export const useJourney=()=>useContext(Journey)!;
export const cash=(n:number)=>amount(n,'NGN');
export function Page({title,back,children,onboarding=false}:{onboarding?:boolean;title:string;back?:()=>void;children:ReactNode}){
 const s=useStyles();
 const {height,width}=useWindowDimensions();
 const tight=onboarding&&(height<730||width<360);
 return <SafeAreaView edges={onboarding?['top','bottom']:['top']} style={s.screen}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content,{paddingHorizontal:tight?16:19,...(onboarding?{paddingVertical:tight?10:20,gap:tight?10:16}:{paddingBottom:120}),width:"100%",maxWidth:520,alignSelf:"center"}]}>
 {back&&<Button variant="ghost" label="‹  Back" onPress={back} style={{alignSelf:'flex-start'}}/>}
 <Text accessibilityRole="header" style={[s.title,tight&&{fontSize:25}]}>{title}</Text>{children}</ScrollView></SafeAreaView>
}
export function Field({label,value,onChange,numeric=false,secret=false}:{label:string;value:string;onChange:(v:string)=>void;numeric?:boolean;secret?:boolean}){
 const s=useStyles();
 return <View style={{gap:6}}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} secureTextEntry={secret} keyboardType={numeric?'decimal-pad':'default'} style={s.input}/></View>
}
export function Chips({values,value,pick}:{values:readonly string[];value:string;pick:(v:string)=>void}){
 const s=useStyles();
 return <View style={s.chips}>{values.map(v=><Pressable accessibilityRole="button" accessibilityState={{selected:v===value}} key={v} onPress={()=>pick(v)} style={[s.chip,{borderRadius:26,minHeight:48,justifyContent:'center'},v===value&&s.selectedChip]}><Text style={s.chipText}>{v}</Text></Pressable>)}</View>
}
export function Bar({part,total}:{part:number;total:number}){
 const s=useStyles();
 const pct=total>0?Math.max(0,Math.min(100,100*part/total)):0;
 return <View style={{height:9,borderRadius:8,backgroundColor:c.mist,overflow:'hidden'}}><View style={{width:(pct+'%') as `${number}%`,height:9,backgroundColor:c.ink,borderRightColor:c.lime,borderRightWidth:pct?4:0}}/></View>
}
export function Hero({title,value,detail}:{title:string;value:string;detail:string}){
 const s=useStyles();
 return <View style={[s.card,{backgroundColor:c.ink,borderRadius:26,paddingVertical:25}]}>
 <Text style={[s.label,{color:c.paper}]}>{title}</Text><Text adjustsFontSizeToFit numberOfLines={1} style={[s.title,{color:c.lime,fontWeight:'800'}]}>{value}</Text>
 <Text style={[s.body,{color:c.mist}]}>{detail}</Text></View>
}
export function useStats(){
 const {rows,links=[]}=useLedgerData();
 const today=lagosDate();
 const first=rows.filter(r=>r.currency==='NGN'&&r.status==='posted'&&r.date<=today).map(r=>r.date).sort()[0];
 const days=first?daysBetween(first,today)+1:0;
 function range(from:string,to:string,account?:string){
   return summarizePeriod(account?rows.filter(r=>r.accountId===account):rows,links,'NGN',from,to);
 }
 return {today,days,range,month:range(startOfMonth(today),today)};
}
export function useAsyncAction(){
 const s=useStyles();
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 async function run(work:()=>Promise<void>){
   if(busy)return;
   setBusy(true);setError('');
   try{await work()}catch(e){setError(e instanceof Error?e.message:'Could not complete this action. Try again.')}finally{setBusy(false)}
 }
 return {busy,run,error:error?<Text accessibilityRole="alert" style={s.error}>{error}</Text>:null}
}
