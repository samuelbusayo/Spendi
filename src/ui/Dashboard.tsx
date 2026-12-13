import {BankAccounts} from './BankAccounts';
import type {BankEntry} from '../capture/registeredBanks';
import {useEffect,useState,type ReactNode} from 'react';
import {Modal,Text,View,useColorScheme} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {NavigationContainer} from '@react-navigation/native';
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
import {useStyles,Night} from './theme';
import type {InboxItem} from '../notify/inbox';

const Tab=createBottomTabNavigator();
interface Props{
 reviewRequest?:{id:string|null}|null; noticeVersion?:number;
 widget?:boolean; identity:string; initial:Profile; persist?:(profile:Profile)=>Promise<void>; exit:()=>void; setup?:()=>void;
 source:ReactNode; security:ReactNode; gmail:string; device?:ReactNode; permissions?:(close:()=>void)=>ReactNode; statement?:ReactNode;
 reset?:()=>void; createAccount:(entry:BankEntry)=>Promise<void>; askNotifications?:()=>Promise<boolean>;
}
function Settings({props}:{props:Props}){
 const s=useStyles();
 const {profile,open,gmail}=useJourney();
 const item=(icon:string,title:Panel,body:string)=>({icon,title,body,onPress:()=>open(title)});
 return <SettingsList name={[profile.first,profile.last].join(' ').trim()||props.identity} detail={props.identity+' · This phone'} items={[
 item('✎','Edit profile','Name and contact details'),item('↗','Invite friends','Share Spendi'),
 item('⇄','Transaction sources','Gmail · '+gmail),
 ...(props.permissions?[item('⚙','Permissions','Gmail, notifications and Android settings')]:[]),item('＋','Import statement','PDF or CSV'),item('◎','Accounts','Manage tracked accounts'),
 item('↻','Recurring charges','Find regular payments'),item('▦','Categories','Custom labels and transfer rules'),item('◷','Financial preferences','Income and planning habits'),
 item('◌','Notifications','Inbox and alerts'),item('◐','Appearance','Display preferences'),item('◇','Security & privacy','Device protection'),item('▤','Home-screen widget','Availability'),
 ...(props.device?[item('⚙','Device settings','Account, permissions and local data')]:[]),item('?','Help & feedback','Using Spendi offline · v0.1.0'),
 ...(props.reset?[{icon:'↺',title:'Reset sample data',body:'Restore preview transactions',onPress:props.reset}]:[]),
 {icon:'⎋',title:'Sign out',body:'Back to sign-in',danger:true,onPress:props.exit}
 ]}/>
}
function Accounts({create}:{create:Props['createAccount']}){
 const s=useStyles();
 const {accounts,rows,balances,session}=useLedgerData();
 const {profile}=useJourney();
 return <>
 {accounts.map(a=><View style={s.card} key={a.id}><Text style={s.heading}>{a.name}</Text><Text style={s.body}>{a.currency} · {rows.filter(r=>r.accountId===a.id).length} entries</Text>{balances?.filter(b=>b.id===a.id&&b.balanceKobo!==null).map(b=><Text style={s.body} key={b.id}>{amount(b.balanceKobo!,a.currency)} · reported {b.balanceAsOf?.slice(0,10)}</Text>)}</View>)}
 <Text style={s.body}>Add a bank to include its alerts in your next Gmail sync.</Text>
 <BankAccounts entries={[]} owner={profile.first+' '+profile.last} preview={!session} change={async list=>create(list[0]!)}/>
 </>
}
function Inbox({items,reload,ask,review}:{review:(id:string|null)=>void;items:InboxItem[];reload:()=>void;ask:Props['askNotifications']}){
 const s=useStyles();
 const {session,rows}=useLedgerData();
 const [message,set]=useState('');
 const action=useAsyncAction();
 return <>
 {ask&&<Button label="Enable device alerts" onPress={()=>action.run(async()=>set(await ask()?'Device alerts enabled.':'Permission unavailable. Check Android settings.'))}/>}
 {!!message&&<Text style={s.body}>{message}</Text>}{action.error}
 {!session&&<Text style={s.body}>Sample inbox · {rows.filter(r=>r.needsReview).length} transactions need review.</Text>}
 {session&&!items.length&&<Text style={s.body}>You’re all caught up.</Text>}
 {items.map(x=><View key={x.id} style={s.card}><Text style={s.heading}>{x.title}</Text><Text style={s.body}>{x.body}</Text>
 {(x.kind==='missing_narration'||x.kind==='missing_narration_batch')&&<Button label="Review now" onPress={()=>{review(x.transactionId??null);void session?.notifications.inbox.markRead(session.profileId,x.id).then(reload).catch(()=>set('Could not mark reminder read.'))}}/>}
 {!x.readAt&&<Button label="Mark read" variant="secondary" onPress={()=>action.run(async()=>{await session.notifications.inbox.markRead(session.profileId,x.id);reload()})}/>}</View>)}</>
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
 const [reviewRequest,requestReview]=useState<{id:string|null}|null>(null);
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
 <ReviewProvider request={reviewRequest}><View style={{flex:1,minHeight:0,overflow:'hidden'}}><NavigationContainer>
 <Tab.Navigator tabBar={p=><NavigationBar {...p}/>} screenOptions={{headerShown:false}}>
 <Tab.Screen name="Home">{()=><HomeScreen name={profile.first||'there'}/>}</Tab.Screen>
 <Tab.Screen name="Transactions" component={TransactionsScreen}/>
 <Tab.Screen name="Plan" component={BudgetScreen}/><Tab.Screen name="Insights" component={Insights}/>
 <Tab.Screen name="Settings">{()=><Settings props={props}/>}</Tab.Screen>
 </Tab.Navigator></NavigationContainer></View></ReviewProvider>}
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
 {panel==='Notifications'&&<Inbox review={id=>{close();requestReview({id})}} items={items} reload={()=>reload(v=>v+1)} ask={props.askNotifications}/>}
 {panel==='Categories'&&<Categories/>}
 {panel==='Financial preferences'&&<FinancialPreferences/>}
 {panel==='Recurring charges'&&<Recurring/>}
 {panel==='Edit profile'&&<ProfileFields next={close} identity={props.identity}/>}
 {panel==='Security & privacy'&&props.security}
 {panel==='Invite friends'&&<Invite/>}
 {panel==='Appearance'&&<Chips values={['Light','Dark','System default']} value={profile.appearance} pick={appearance=>{void save({appearance})}}/>}
 {panel==='Home-screen widget'&&<View style={{gap:14,backgroundColor:"white",padding:16,borderRadius:18}}>{props.widget||!session?<><Toggle label="Hide amounts in widget" detail="Show dots instead of spending on your home screen." value={profile.mask} onChange={mask=>{void save({mask})}}/>
 {!session&&<Text style={s.heading}>Monthly spending · {profile.mask?"••••":amount(rows.filter(r=>r.currency==="NGN"&&r.status==="posted"&&r.direction==="debit"&&(r.purpose==="expense"||r.purpose==="fee")).reduce((a,r)=>a+r.amountKobo,0),"NGN")}</Text>}<Text style={s.heading}>{session?"Add Spendi to your home screen":"Android widget preview"}</Text><Text style={s.body}>Touch and hold an empty space on Android, choose Widgets, then drag Spendi into place. The amount refreshes when you open Spendi. Anyone viewing your home screen can see unmasked figures.</Text></>:<Text style={s.body}>Widgets require the Android build.</Text>}</View>}
 {panel==='Help & feedback'&&<><Text style={s.heading}>How do I start?</Text><Text style={s.body}>Tap + on Home to log a payment, import a statement or connect Gmail. Use Activity to finish unlabelled entries. Transfers between your accounts stay out of spending totals.</Text><Text style={s.heading}>What works offline?</Text><Text style={s.body}>Records, budgets and insights live on this device. Gmail needs internet to refresh. Clearing app storage removes your data.</Text></>}
 </Page>}</Modal>}
 </LedgerContext.Provider></Journey.Provider></Night.Provider>
}
