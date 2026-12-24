import {createContext,useContext,useState,type ReactNode} from 'react';
import {KeyboardAvoidingView,Platform,useWindowDimensions,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {type Budget} from '../engine/budget';
import type {GistTone} from '../insights/types';
import {lagosDate} from '../domain/validation';
import {summarizePeriod} from '../engine/analytics';
import {startOfMonth,daysBetween} from '../engine/dates';
import {useLedgerData} from './LedgerContext';
import {colors as c,useStyles,type as font} from './theme';
import {Button,Field as Input} from './kit';
import {Amount,Mist} from './Visuals';
import {amount} from './Money';

export type Panel='Add to Spendi'|'Accounts'|'Import statement'|'Transaction sources'|'Notifications'|'Categories'|'Financial preferences'|'Recurring charges'|'Edit profile'|'Security & privacy'|'Invite friends'|'Help & feedback'|'Appearance'|'Home-screen widget'|'Spending trends'|'Device settings'|'Permissions'|'Install app';
export const defaults={first:'',last:'',phone:'',referral:'',categories:[] as string[],customOnly:false,transfer:'Own transfer',answers:[] as string[],plans:[] as Budget[],mask:true,appearance:'Light',aiStories:false,aiSort:false,gistTone:'pidgin' as GistTone};
export type Profile=typeof defaults;
export type JourneyState={
 profile:Profile; save:(patch:Partial<Profile>)=>Promise<boolean>; open:(panel:Panel)=>void; close:()=>void;
 suggestion:string|null; suggest:(name:string|null)=>void; unread:number; gmail:string;
};
export const Journey=createContext<JourneyState|null>(null);
/** Set by onboarding around the app-lock step: called when the user finishes or skips it. */
export const LockStepDone=createContext<(()=>void)|null>(null);
export const useJourney=()=>useContext(Journey)!;
export const cash=(n:number)=>amount(n,'NGN');
type PageProps = {
 title:string;
 back?:()=>void;
 children:ReactNode;
 onboarding?:boolean;
 tab?:boolean;
 actions?:ReactNode;
};

export function Page({title,back,children,onboarding=false,tab=false,actions}:PageProps){
 const s=useStyles();
 const {height,width,fontScale}=useWindowDimensions();
 const tight=onboarding&&(height<730||width<360);
 const inset=tight?16:19;
 // On very short screens, let the buttons scroll with the fields instead of squeezing them out.
 const inline=height/Math.max(1,fontScale)<480;
 const controls=actions&&<View style={{gap:8,width:'100%',maxWidth:520,alignSelf:'center',
   paddingHorizontal:inline?0:inset,paddingTop:8,paddingBottom:tab?4:16}}>{actions}</View>;
 return <SafeAreaView edges={tab?['top']:['top','bottom']} style={s.screen}>
   <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={{flex:1}}>
     <ScrollView keyboardShouldPersistTaps="handled" style={{flex:1}} contentContainerStyle={[s.content,{
       flexGrow:1,width:'100%',maxWidth:520,alignSelf:'center',paddingHorizontal:inset,
       paddingTop:tight?10:20,gap:tight?10:16,paddingBottom:actions||tab?8:20,
     }]}>
       <Mist/>
       {back&&<Button variant="ghost" label="‹  Back" onPress={back} style={{alignSelf:'flex-start'}}/>}
       <Text accessibilityRole="header" style={[s.title,tight&&{fontSize:25}]}>{title}</Text>
       {children}
       {inline&&controls}
     </ScrollView>
     {!inline&&controls}
   </KeyboardAvoidingView>
 </SafeAreaView>;
}
export function Field({label,value,onChange,numeric=false,secret=false}:{label:string;value:string;onChange:(v:string)=>void;numeric?:boolean;secret?:boolean}){
 return <Input label={label} value={value} onChangeText={onChange} secure={secret} keyboardType={numeric?'decimal-pad':'default'}/>
}
export function Chips({values,value,pick}:{values:readonly string[];value:string;pick:(v:string)=>void}){
 const s=useStyles();
 return <View style={s.chips}>{values.map(v=><Pressable accessibilityRole="button" accessibilityState={{selected:v===value}} key={v} onPress={()=>pick(v)} style={[s.chip,{borderRadius:26,minHeight:48,justifyContent:'center'},v===value&&s.selectedChip]}><Text style={s.chipText}>{v}</Text></Pressable>)}</View>
}
export function Bar({part,total,reached=false}:{part:number;total:number;reached?:boolean}){
 const pct=total>0?Math.max(0,Math.min(100,100*part/total)):0;
 return <View accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:Math.round(pct)}} style={{height:10,borderRadius:8,backgroundColor:c.mist,overflow:'hidden'}}>
   {pct>0&&<View style={{width:`${pct}%`,height:10,borderRadius:8,backgroundColor:reached?c.good:c.lime,borderWidth:reached?0:1.5,borderColor:c.ink}}/>}
 </View>
}
export function Hero({title,value,detail}:{title:string;value:string;detail:string}){
 const s=useStyles();
 return <View style={[s.card,{borderRadius:26,paddingVertical:20}]}>
   <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
     <View style={{width:10,height:10,borderRadius:5,backgroundColor:c.lime,borderColor:c.ink,borderWidth:1}}/>
     <Text style={[s.label,font.meta,{flex:1}]}>{title}</Text>
   </View>
   <Amount value={value}/>
   <Text style={s.body}>{detail}</Text>
 </View>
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
