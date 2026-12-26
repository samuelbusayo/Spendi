import {BankAccounts} from './BankAccounts';
import type {BankEntry} from '../capture/registeredBanks';
import {useEffect,useState,type ReactNode} from 'react';
import {Modal,Text,View,useColorScheme} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {NavigationContainer,createNavigationContainerRef} from '@react-navigation/native';
import {NudgeBanner} from './NudgeBanner';
import {HomeCards} from './HomeCards';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {NavigationBar,HomeScreen,SettingsList,TransactionsScreen} from './Screens';
import {Insights,Trends} from './Insights';
import {BudgetScreen} from './Budget';
import {Setup,ProfileFields} from './Setup';
import {Categories,FinancialPreferences,Invite,Recurring} from './Preferences';
import {Journey,Page,Field,Chips,useAsyncAction,useJourney,type Panel,type Profile} from './Journey';
import {LedgerContext,useLedgerData} from './LedgerContext';
import {ReviewProvider,amount} from './Money';
import {Button,Sheet,Toggle} from './kit';
import Landmark from 'lucide-react-native/icons/landmark';
import {Amount,Empty,Wash} from './Visuals';
import Bell from 'lucide-react-native/icons/bell';
import {useStyles,Night,colors as c, type as font} from './theme';
import type {InboxItem} from '../notify/inbox';

const Tab=createBottomTabNavigator();
const tabs=createNavigationContainerRef<{Home:undefined;Transactions:undefined;Plan:undefined;Insights:undefined;Settings:undefined}>();
interface Props{
 children?: ReactNode;
 reviewRequest?:{id:string|null;all?:boolean}|null; noticeVersion?:number;
 /** Where a tapped Home Screen card leads. A new object each time. */
 destination?:{to:'Plan'|'Transactions'|'Notifications'}|null;
 widget?:boolean; identity:string; initial:Profile; persist?:(profile:Profile)=>Promise<void>; exit:()=>void; setup?:()=>void;
 source:ReactNode; security:ReactNode; gmail:string; device?:ReactNode; permissions?:(close:()=>void)=>ReactNode; statement?:ReactNode;
 reset?:()=>void; createAccount:(entry:BankEntry)=>Promise<void>; askNotifications?:()=>Promise<boolean>;
 /** Web build: how to add Spendi to the Home Screen. Replaces the Android widget entry. */
 install?:ReactNode;
}
function Settings({props}:{props:Props}){
 const s=useStyles();
 const {profile,open,gmail}=useJourney();
 const [confirm,setConfirm]=useState<"reset"|"exit"|null>(null);
 const item=(icon:string,title:Panel,body:string)=>({icon,title,body,onPress:()=>open(title)});
 return <><SettingsList name={[profile.first,profile.last].join(' ').trim()||props.identity} detail={props.identity+' · This phone'} items={[
 item('✎','Edit profile','Name and contact details'),item('↗','Invite friends','Share Spendi'),
 item('⇄','Transaction sources','Gmail · '+gmail),
 ...(props.permissions?[item('⚙','Permissions','Gmail, notifications and Android settings')]:[]),item('＋','Import statement','PDF or CSV'),item('◎','Accounts','Manage tracked accounts'),
 item('↻','Recurring charges','Find regular payments'),item('▦','Categories','Custom labels and transfer rules'),item('◷','Financial preferences','Income and planning habits'),
 item('◌','Notifications','Inbox and alerts'),item('◐','Appearance','Display preferences'),item('◇','Security & privacy','Device protection'),props.install?item('⤓','Install app','Add Spendi to your Home Screen'):item('▤','Home-screen widget','Availability'),
 ...(props.device?[item('⚙','Device settings','Account, permissions and local data')]:[]),item('?','Help & feedback','Using Spendi offline · v0.1.0'),
 ...(props.reset?[{icon:'↺',title:'Reset sample data',body:'Restore preview transactions',danger:true,onPress:()=>setConfirm('reset')}]:[]),
 {icon:'⎋',title:'Sign out',body:'Back to sign-in',danger:true,onPress:()=>setConfirm('exit')}
 ]}/>
 <Sheet title={confirm==='exit'?'Sign out?':'Reset sample data?'} visible={!!confirm} onClose={()=>setConfirm(null)}>
   <Text style={[font.body,{color:c.muted}]}>{confirm==='exit'?'Return to sign-in on this device.':props.persist?'Reset demo transactions and their edits. Personal records will stay on this device.':'Replace preview transactions and reset preview settings.'}</Text>
   <Button variant="danger" label={confirm==='exit'?'Sign out':'Reset samples'} onPress={()=>{
     setConfirm(null);
     if(confirm==='exit')props.exit();else props.reset?.();
   }}/>
   <Button variant="ghost" label="Cancel" onPress={()=>setConfirm(null)}/>
 </Sheet></>
}
function Accounts({create}:{create:Props['createAccount']}){
 const s=useStyles();
 const {accounts,rows,balances,session}=useLedgerData();
 const {profile}=useJourney();
 return <>
 {!accounts.length&&<Empty title="No accounts yet" detail="Add a bank below to start tracking its activity."/>}
 {accounts.map(a=>{
   const count=rows.filter(r=>r.accountId===a.id).length;
   const reported=balances?.find(b=>b.id===a.id&&b.balanceKobo!==null);
   return <Wash tint={c.washSage} key={a.id}>
     <View style={{flexDirection:'row',alignItems:'center',gap:10}}>
       <View style={{backgroundColor:c.card,borderRadius:14,padding:6}}><Landmark color={c.ink} size={16}/></View>
       <Text style={[font.section,{color:c.ink,flex:1}]}>{a.name}</Text>
     </View>
     <Text style={[font.meta,{color:c.muted}]}>{a.currency} · {count} {count===1?'entry':'entries'}</Text>
     {reported?.balanceKobo!=null&&<>
       <Text style={[font.meta,{color:c.muted}]}>Reported balance{reported.balanceAsOf?' · '+reported.balanceAsOf.slice(0,10):''}</Text>
       <Amount value={amount(reported.balanceKobo,a.currency)} dim={c.muted} style={[font.headline,{color:c.ink}]}/>
     </>}
   </Wash>;
 })}
 <Text style={s.body}>Add a bank to include its alerts in your next Gmail sync.</Text>
 <BankAccounts entries={[]} owner={profile.first+' '+profile.last} preview={!session} change={async list=>create(list[0]!)}/>
 </>
}
function Inbox({items,reload,ask,review,plan}:{plan:()=>void;review:(id:string|null)=>void;items:InboxItem[];reload:()=>void;ask:Props['askNotifications']}){
 const s=useStyles();
 const {session,rows}=useLedgerData();
 const [message,set]=useState('');
 const action=useAsyncAction();
 return <>
 {ask&&<Button label="Enable device alerts" onPress={()=>action.run(async()=>set(await ask()?'Device alerts enabled.':'Permission unavailable. Check Android settings.'))}/>}
 {!!message&&<Text style={s.body}>{message}</Text>}{action.error}
 {!session&&<Text style={s.body}>Sample inbox · {rows.filter(r=>r.needsReview).length} transactions need review.</Text>}
 {session&&!items.length&&<Empty title="You’re all caught up" detail="New reminders will appear here."/>}
 {items.map(x=><Wash key={x.id} tint={x.readAt?c.card:c.washLime}>
 <View style={s.row}>
   <View style={{backgroundColor:c.ink,width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center'}}><Bell size={19} color={c.lime}/></View>
   <View style={{flex:1,gap:4}}>
     {!x.readAt&&<Text style={[font.eyebrow,{color:c.ink}]}>● Unread</Text>}
     <Text style={[font.row,{color:c.ink}]}>{x.title}</Text><Text style={[font.body,{color:c.muted}]}>{x.body}</Text>
   </View>
 </View>
 {(x.kind==='missing_narration'||x.kind==='missing_narration_batch')&&<Button label="Review now" onPress={()=>{review(x.transactionId??null);void session?.notifications.inbox.markRead(session.profileId,x.id).then(reload).catch(()=>set('Could not mark reminder read.'))}}/>}
 {x.kind==='budget_alert'&&<Button label="View plan" onPress={()=>{plan();void session?.notifications.inbox.markRead(session.profileId,x.id).catch(()=>{})}}/>}
 {!x.readAt&&<Button label="Mark read" variant="secondary" onPress={()=>action.run(async()=>{await session.notifications.inbox.markRead(session.profileId,x.id);reload()})}/>}</Wash>)}</>
}
export function Dashboard(props:Props){
 const s=useStyles();
 const data=useLedgerData();
 const {session,add,rows}=data;
 const [profile,set]=useState(props.initial);
 const scheme=useColorScheme();
 const dark=profile.appearance==='Dark'||(profile.appearance==='System default'&&scheme==='dark');
 const [panel,open]=useState<Panel|null>(null);
 const close=()=>open(null);
 const [failure,fail]=useState('');
 const [suggestion,suggest]=useState<string|null>(null);
 const [items,list]=useState<InboxItem[]>([]);
 const [barHeight,setBarHeight]=useState(0);
 const [onPlan,setOnPlan]=useState(false);
 const [reviewRequest,requestReview]=useState<{id:string|null;all?:boolean}|null>(null);
 const [navReady,setNavReady]=useState(false);
 useEffect(()=>{
   const to=props.destination?.to;
   if(!to||!navReady)return;
   if(to==='Notifications')open('Notifications');
   else{open(null);tabs.navigate(to)}
 },[props.destination,navReady]);
 useEffect(()=>{if(props.reviewRequest){open(null);requestReview(props.reviewRequest)}},[props.reviewRequest]);
 const [revision,reload]=useState(0);
 useEffect(()=>{
   if(!session)return;
   let active=true;
   void session.notifications.inbox.list(session.profileId).then(v=>{if(active)list(v)}).catch(()=>fail('Could not read your notifications.'));
   return ()=>{active=false}
 },[session,rows,revision,panel,props.noticeVersion]);
 async function save(patch:Partial<Profile>){
   const next={...profile,...patch};
   try{await props.persist?.(next);set(next);fail('');return true}catch{fail('Could not save changes. Please try again.');return false}
 }
 const error=failure?<Text accessibilityRole="alert" style={s.error}>{failure}</Text>:null;
 const categoryOptions=[...new Set([...(profile.customOnly?[]:['Food','Groceries','Transport','Data','Rent','Shopping','Bills']),...profile.categories])];
 return <Night.Provider value={dark}><Journey.Provider value={{profile,save,open,close,suggestion,suggest,gmail:props.gmail,unread:session?items.filter(x=>!x.readAt).length:rows.filter(r=>r.needsReview).length}}>
 <LedgerContext.Provider value={{...data,categoryOptions,transferName:profile.transfer}}>
 {!panel&&error}
 {props.setup?<Setup finish={props.setup} security={props.security} notifications={props.askNotifications}/>:
 <ReviewProvider request={reviewRequest}><View style={{flex:1,minHeight:0,overflow:'hidden'}}><NavigationContainer ref={tabs} onReady={()=>setNavReady(true)} onStateChange={()=>setOnPlan(tabs.getCurrentRoute()?.name==='Plan')}>
 <Tab.Navigator tabBar={p=><View onLayout={e=>setBarHeight(e.nativeEvent.layout.height)}><NavigationBar {...p}/></View>} screenOptions={{headerShown:false}}>
 <Tab.Screen name="Home">{()=><HomeScreen name={profile.first||'there'}/>}</Tab.Screen>
 <Tab.Screen name="Transactions" component={TransactionsScreen}/>
 <Tab.Screen name="Plan" component={BudgetScreen}/><Tab.Screen name="Insights" component={Insights}/>
 <Tab.Screen name="Settings">{()=><Settings props={props}/>}</Tab.Screen>
 </Tab.Navigator></NavigationContainer>
 <NudgeBanner version={props.noticeVersion} bottom={barHeight} onPlan={onPlan} paused={!!panel||!barHeight} openPlan={()=>{if(tabs.isReady())tabs.navigate('Plan')}}/></View></ReviewProvider>}
 {panel==='Add to Spendi'?<Sheet visible title={panel} onClose={close}>
 <Button label="Add transaction" onPress={()=>{close();add()}}/>
 <Button variant="secondary" label="Add account" onPress={()=>open('Accounts')}/>
 <Button variant="secondary" label="Import statement" onPress={()=>open('Import statement')}/>
 <Button variant="secondary" label="Connect inbox" onPress={()=>open('Transaction sources')}/>
 <Button variant="ghost" label="Cancel" onPress={close}/>
 </Sheet>:panel&&<Modal visible animationType="slide" onRequestClose={close}>
 {panel==='Spending trends'?<Trends/>:panel==='Permissions'?<SafeAreaView style={s.screen}>{props.permissions?.(close)}</SafeAreaView>:panel==='Device settings'?<SafeAreaView style={s.screen}><Button label="Back" variant="ghost" onPress={close}/>{props.device}</SafeAreaView>:
 <Page key={panel} title={panel} back={close}>
 {error}
 {panel==='Accounts'&&<Accounts create={props.createAccount}/>}
 {panel==='Transaction sources'&&<>{props.source}<Button label="Import statement" variant="secondary" onPress={()=>open('Import statement')}/></>}
 {panel==='Import statement'&&props.statement}
 {panel==='Notifications'&&<HomeCards/>}
 {panel==='Notifications'&&<Inbox plan={()=>{close();if(tabs.isReady())tabs.navigate('Plan')}} review={id=>{close();requestReview({id})}} items={items} reload={()=>reload(v=>v+1)} ask={props.askNotifications}/>}
 {panel==='Categories'&&<Categories/>}
 {panel==='Financial preferences'&&<FinancialPreferences/>}
 {panel==='Recurring charges'&&<Recurring/>}
 {panel==='Edit profile'&&<ProfileFields next={close} identity={props.identity}/>}
 {panel==='Security & privacy'&&props.security}
 {panel==='Invite friends'&&<Invite/>}
 {panel==='Install app'&&props.install}
 {panel==='Appearance'&&<Chips values={['Light','Dark','System default']} value={profile.appearance} pick={appearance=>{void save({appearance})}}/>}
 {panel==='Home-screen widget'&&<View style={{gap:14,backgroundColor:"white",padding:16,borderRadius:18}}>{props.widget||!session?<><Toggle label="Hide amounts in widget" detail="Show dots instead of spending on your home screen." value={profile.mask} onChange={mask=>{void save({mask})}}/>
 {!session&&<Text style={s.heading}>Monthly spending · {profile.mask?"••••":amount(rows.filter(r=>r.currency==="NGN"&&r.status==="posted"&&r.direction==="debit"&&(r.purpose==="expense"||r.purpose==="fee")).reduce((a,r)=>a+r.amountKobo,0),"NGN")}</Text>}<Text style={s.heading}>{session?"Add Spendi to your home screen":"Android widget preview"}</Text><Text style={s.body}>Touch and hold an empty space on Android, choose Widgets, then drag Spendi into place. The amount refreshes when you open Spendi. Anyone viewing your home screen can see unmasked figures.</Text></>:<Text style={s.body}>Widgets require the Android build.</Text>}</View>}
 {panel==='Help & feedback'&&<><Text style={s.heading}>How do I start?</Text><Text style={s.body}>Tap + on Home to log a payment, import a statement or connect Gmail. Use Activity to finish unlabelled entries. Transfers between your accounts stay out of spending totals.</Text><Text style={s.heading}>What works offline?</Text><Text style={s.body}>Records, budgets and insights live on this device. Gmail needs internet to refresh. Clearing app storage removes your data.</Text></>}
 </Page>}</Modal>}
 {props.children}
 </LedgerContext.Provider></Journey.Provider></Night.Provider>
}
