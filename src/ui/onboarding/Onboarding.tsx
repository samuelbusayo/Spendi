import {Privacy} from '../Privacy';
import {managedMail,disclosure,processing} from '../../privacy';
import {useState} from 'react';
import {KeyboardAvoidingView,Platform,ScrollView,Pressable,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {EmailAuthForm,PreviewAuthForm,type Prefill} from '../account/EmailAuthForm';
import {BankAccounts} from '../BankAccounts';
import type {BankEntry} from '../../capture/registeredBanks';
import {Bar,Page,Field} from '../Journey';
import {Button} from '../kit';
import {colors as c,styles as s} from '../theme';

export type Details={first:string;last:string;phone:string;referral:string};
interface Props{
 preview?:boolean;
 onGuest?:()=>void;
 connect:(details:Details,entries:BankEntry[],skip?:boolean)=>Promise<void>;
}
const titles=['What’s your name?','How Spendi uses your data','Add the bank accounts you use','Allow Gmail access?'];
export function Onboarding({preview=false,connect,onGuest}:Props){

 const [step,go]=useState<'auth'|0|1|2|3>('auth');
 const [first,a]=useState(''),[last,b]=useState(''),[phone,p]=useState(''),[referral,r]=useState('');
 const [entries,store]=useState<BankEntry[]>([]);
 const [identity,setIdentity]=useState<Prefill>({});
 const remote=managedMail&&!preview;
 const gmail=preview||(Platform.OS==='android'&&(!remote||identity.google));
 const [busy,wait]=useState(false),[error,fail]=useState(''),[allowed,allow]=useState(false);
 const [code,toggle]=useState(false);
 const name=first.trim()+' '+last.trim();
 const details={first:first.trim(),last:last.trim(),phone:phone.trim(),referral:referral.trim()};
 const valid=!!details.first&&!!details.last&&(!details.phone||/^\+?\d{7,15}$/.test(details.phone.replace(/[ ()-]/g,'')));
 const Auth=preview?PreviewAuthForm:EmailAuthForm;
 if(step==='auth')return <SafeAreaView style={{flex:1,backgroundColor:'#07140E'}}>
 <StatusBar style="light"/>
 <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={{flex:1}}>
 <ScrollView contentContainerStyle={{flexGrow:1}} keyboardShouldPersistTaps="handled">
 <Auth onGuest={onGuest} onDone={data=>{
   setIdentity(data??{});a(data?.first??'');b(data?.last??'');p(data?.phone??'');go(0);
 }}/>
 </ScrollView></KeyboardAvoidingView></SafeAreaView>
 const back=()=>go(step===3?2:step===2?1:0);
 async function requestAccess(skip=false){
   if(busy||(gmail&&!skip&&!allowed)||!valid||!entries.length)return;
   wait(true);fail('');
   try{await connect(details,entries,skip||!gmail)}
   catch(e){fail(e instanceof Error?e.message:'Could not access Gmail. Please try again.')}
   finally{wait(false)}
 }
 const actions=[
   <Button key="0" label="Continue" disabled={!valid} onPress={()=>go(1)}/>,
   <Button key="1" label="I understand" onPress={()=>go(2)}/>,
   <Button key="2" disabled={!entries.length} label="Continue" onPress={()=>{allow(false);fail('');go(3)}}/>,
   gmail?<Button key="3" label={busy?'Looking for bank alerts…':'Allow Gmail access'} disabled={!allowed||busy} onPress={()=>void requestAccess()}/>
     :<Button key="3" label="Finish setup" busy={busy} onPress={()=>void requestAccess()}/>,
 ];
 return <Page onboarding actions={actions[step]} key={step} title={!gmail&&step===3?'Finish setup':titles[step]!} back={step&&!busy?back:undefined}>
 <Bar part={step+1} total={7}/>
 {step===0&&<>
 {!!identity.email&&<Text style={s.label}>{identity.email}</Text>}
 <Text style={s.body}>Use the name on your bank accounts.</Text>
 <Field label="First name" value={first} onChange={a}/>
 <Field label="Last name" value={last} onChange={b}/>
 <Field label="Phone number (optional)" value={phone} onChange={p}/>
 {!!phone.trim()&&!/^\+?\d{7,15}$/.test(phone.trim().replace(/[ ()-]/g,''))&&<Text style={s.error}>Check your phone number.</Text>}
 {preview&&<Text style={s.body}>Design preview · Use sample details only. Reloading clears changes.</Text>}
 <View style={{marginTop:'auto'}}>
   {code?<Field label="Referral code (optional)" value={referral} onChange={r}/>:<Button variant="ghost" label="Have a referral code?" onPress={()=>toggle(true)}/>}
 </View>
 </>}
 {step===1&&<>
 <Privacy/>
 <View style={s.card}><Text style={s.heading}>Your ledger stays here</Text><Text style={s.body}>Spendi groups purchases and calculates trends on this phone. With your permission, AI uses summaries, known merchant names and recent gists. Chat also sends your messages.</Text></View>
 <View style={s.card}><Text style={s.heading}>You choose the banks</Text><Text style={s.body}>{gmail?'Gmail is optional. Spendi matches alerts to the banks and last four digits you add. Disconnect anytime in Settings.':'Spendi files your entries under the banks and last four digits you add. Gmail capture requires Google sign-in on Android. Here, you add payments or import statements.'}</Text></View>
 </>}
 {step===2&&<>
 <Text style={s.body}>{gmail?'Add at least one account. Spendi will look for alerts from these banks only.':'Add at least one account. You can add more later in Settings.'}</Text>
 <BankAccounts alignAddToBottom owner={name} entries={entries} change={async list=>store(list)} preview={preview}/>
 </>}
 {step===3&&!gmail&&<>
 <View style={[s.card,{padding:14,gap:4}]}>
 <Text style={s.heading}>Your accounts</Text>
 {entries.map(e=><Text key={e.bank+e.ending} style={s.label}>{e.bank} · •••• {e.ending}</Text>)}
 </View>
 <Text style={s.body}>Record payments with + on Home, or import a PDF or CSV statement from your bank. Your ledger stays on this device.</Text>
 <Text style={s.body}>Spendi never holds money or moves it.</Text>
 {!!error&&<Text accessibilityRole="alert" style={[s.error,{marginTop:'auto'}]}>{error}</Text>}
 </>}
 {step===3&&gmail&&<>
 <View style={[s.card,{padding:14,gap:4}]}>
 <Text style={s.heading}>{identity.google&&!remote?identity.email:'Choose your Gmail inbox'}</Text>
 {entries.map(e=><Text key={e.bank+e.ending} style={s.label}>{e.bank} · •••• {e.ending}</Text>)}
 </View>
 {remote?<><Text style={s.body}>Connecting replaces your current Gmail connection across devices. {disclosure}</Text><Text style={s.body}>{processing}</Text></>:<>
 <Text style={s.body}>Read-only access covers your whole inbox. Spendi checks 30 days of bank alerts and saves matching transactions on this phone.</Text>
 <Text style={s.body}>Spendi can’t send, edit or delete mail. Revoke access at Google anytime.</Text></>}
 <Button variant="ghost" disabled={busy} label="Skip Gmail for now" onPress={()=>void requestAccess(true)}/>
 {preview&&<Text style={s.body}>Preview only · No inbox access.</Text>}
 <View style={{marginTop:'auto',gap:8}}>
   <Pressable accessibilityRole="checkbox" accessibilityState={{checked:allowed}} disabled={busy} onPress={()=>allow(!allowed)} style={{flexDirection:'row',alignItems:'center',minHeight:48,gap:12}}>
   <View style={{width:24,height:24,borderRadius:7,borderWidth:1,borderColor:c.ink,backgroundColor:allowed?c.lime:c.paper,alignItems:'center',justifyContent:'center'}}><Text style={[s.label,{marginTop:0}]}>{allowed?'✓':''}</Text></View>
   <Text style={[s.label,{flex:1,marginTop:0}]}>{remote?'I agree to Gmail processing through Composio':'I agree to read-only access'}</Text>
   </Pressable>
   {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
 </View>
 </>}
 </Page>
}
