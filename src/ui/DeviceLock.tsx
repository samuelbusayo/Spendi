import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {AppState,Modal,Platform,Text,View} from 'react-native';
import * as Local from 'expo-local-authentication';
import {getRandomBytes} from 'expo-crypto';
import {hashPassword,verifyPassword,type StoredCredential} from '../accounts/password';
import {expoSecretStore as store} from '../accounts/expoSecretStore';
import {Chips,LockStepDone,Page,useAsyncAction} from './Journey';
import {Button,Field,Toggle} from './kit';
import {Privacy} from './Privacy';
import {lockDelay,lockDelayLabel,lockDelays,shouldLock} from './lockDelay';
import {useStyles} from './theme';

/** after: seconds Spendi may sit in the background before it locks; missing means immediately. */
type Lock={pin:StoredCredential;bio:boolean;after?:number};
/** Browsers have no fingerprint or face unlock for Spendi; the web build offers the PIN only. */
const biometrics=Platform.OS!=='web';
const key='spendi.device.lock';
const triesKey='spendi.device.lock.tries';
const Context=createContext<{lock:Lock|null;update:(value:Lock|null)=>Promise<void>}|null>(null);

async function canUseBiometrics(){
 if(!biometrics)return false;
 try{return await Local.hasHardwareAsync()&&await Local.isEnrolledAsync()}catch{return false}
}
async function authenticate(){
 if(!await canUseBiometrics())throw new Error('Set up fingerprint or face unlock in your phone settings first.');
 const res=await Local.authenticateAsync({promptMessage:'Unlock Spendi',cancelLabel:'Use PIN',disableDeviceFallback:true});
 if(!res.success)throw new Error('Biometric check cancelled or unsuccessful. Use your PIN.');
}

/** Five free tries, then a wait that doubles from 30 seconds up to 15 minutes. Survives restarts. */
type Tries={n:number;until:number};
async function readTries():Promise<Tries>{
 try{const v=JSON.parse(await store.getItem(triesKey)??'null');return v&&typeof v.n==='number'&&typeof v.until==='number'?v:{n:0,until:0}}
 catch{return {n:0,until:0}}
}
const wait=(ms:number)=>{const sec=Math.ceil(ms/1000);return sec<60?`${sec} seconds`:`${Math.ceil(sec/60)} minutes`};
async function checkPin(pin:string,lock:Lock){
 const tries=await readTries();
 if(tries.until>Date.now())throw new Error(`Too many tries. Try again in ${wait(tries.until-Date.now())}.`);
 if(await verifyPassword(pin,lock.pin)){if(tries.n)await store.deleteItem(triesKey);return}
 const n=tries.n+1;
 const until=n>=5?Date.now()+Math.min(30_000*2**(n-5),15*60_000):0;
 await store.setItem(triesKey,JSON.stringify({n,until}));
 throw new Error(until?`Incorrect PIN. Try again in ${wait(until-Date.now())}.`:`Incorrect PIN. ${5-n} ${5-n===1?'try':'tries'} left before a short wait.`);
}

/** Six-digit PIN entry that submits itself on the sixth digit. */
function PinField({label,value,onChange,onComplete,busy}:{label:string;value:string;onChange:(v:string)=>void;onComplete:(v:string)=>void;busy:boolean}){
 return <Field label={label} value={value} secure autoFocus keyboardType="number-pad" maxLength={6} editable={!busy} importantForAutofill="no"
   onChangeText={text=>{const v=text.replace(/\D/g,'').slice(0,6);onChange(v);if(v.length===6&&!busy)onComplete(v)}}/>
}

export function DeviceLock({children}:{children:ReactNode}){
 const s=useStyles();
 const [lock,set]=useState<Lock|null>(null);
 const [opened,allow]=useState(false);
 const [loaded,ready]=useState(false),[locked,block]=useState(true);
 const [pin,type]=useState('');
 const action=useAsyncAction();
 const hiddenAt=useRef<number|null>(null);
 async function read(){
  const raw=await store.getItem(key);
  const value=raw?JSON.parse(raw) as Lock:null;
  if(raw&&!value?.pin)throw new Error('Could not load app lock.');
  set(value);block(!!value);allow(!value);ready(true);
 }
 useEffect(()=>{void action.run(read)},[]);
 useEffect(()=>{
   if(!lock)return;
   const sub=AppState.addEventListener('change',state=>{
     if(state==='background'){
       hiddenAt.current??=Date.now();
       if(!lockDelay(lock.after)){type('');block(true)}
     }else if(state==='active'){
       const since=hiddenAt.current;hiddenAt.current=null;
       if(since!==null&&shouldLock(since,Date.now(),lock.after)){type('');block(true)}
     }
   });
   return ()=>sub.remove();
 },[lock]);
 async function update(value:Lock|null){
  if(value)await store.setItem(key,JSON.stringify(value));else await store.deleteItem(key);
  set(value);
 }
 const unlock=()=>{type('');allow(true);block(false)};
 // Offer fingerprint or face as soon as the lock is on screen; the PIN stays available underneath.
 const prompted=useRef(false);
 useEffect(()=>{
   if(!locked||!lock?.bio||!biometrics){prompted.current=false;return}
   const ask=()=>{
     if(prompted.current||AppState.currentState!=='active')return;
     prompted.current=true;
     void authenticate().then(unlock,()=>{});
   };
   ask();
   const sub=AppState.addEventListener('change',state=>{if(state==='active')ask()});
   return ()=>sub.remove();
 },[locked,lock]);
 const submit=(value:string)=>action.run(async()=>{
   try{await checkPin(value,lock!)}catch(e){type('');throw e}
   unlock();
 });
 if(!loaded)return <Page title="Opening Spendi">{action.error}{!action.busy&&<Button label="Retry" onPress={()=>action.run(read)}/>}</Page>;
 return <Context.Provider value={{lock,update}}>{opened&&children}{locked&&lock&&<Modal visible onRequestClose={()=>{}}><Page title="Unlock Spendi">
 <PinField label="Enter your 6-digit PIN" value={pin} onChange={type} busy={action.busy} onComplete={submit}/>
 {action.busy&&<Text style={s.body}>Checking your PIN…</Text>}
 {action.error}
 <Button label="Unlock" busy={action.busy} disabled={pin.length!==6} onPress={()=>submit(pin)}/>
 {lock.bio&&biometrics&&<Button label="Use fingerprint or face" variant="secondary" disabled={action.busy} onPress={()=>action.run(async()=>{await authenticate();unlock()})}/>}
 </Page></Modal>}</Context.Provider>
}

type Step='overview'|'ask'|'current'|'create'|'confirm'|'bio';
/**
 * App lock, one question per screen. During onboarding (LockStepDone is set) it starts with
 * "Lock Spendi?" and hands back when finished or skipped; in Settings it manages an existing lock.
 */
export function Security(){
 const s=useStyles();
 const {lock,update}=useContext(Context)!;
 const done=useContext(LockStepDone);
 const [step,go]=useState<Step>(done&&!lock?'ask':'overview');
 const [purpose,setPurpose]=useState<'change'|'off'>('change');
 const [entry,setEntry]=useState(''),[first,setFirst]=useState('');
 const [message,show]=useState('');
 const [bioReady,setBioReady]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{void canUseBiometrics().then(setBioReady)},[]);
 async function run(work:()=>Promise<void>){
   if(busy)return;
   setBusy(true);setError('');show('');
   try{await work()}catch(e){setError(e instanceof Error?e.message:'Could not save. Try again.')}finally{setBusy(false)}
 }
 const to=(next:Step)=>{setEntry('');setError('');show('');go(next)};
 const finish=(text:string)=>{setFirst('');to('overview');show(text);done?.()};
 const cancel=()=>{setFirst('');to(done&&!lock?'ask':'overview')};
 const card=(heading:string,body:string)=><View style={s.card}><Text style={s.heading}>{heading}</Text><Text style={s.body}>{body}</Text></View>;
 const pin=(label:string,complete:(v:string)=>void)=><PinField key={step} label={label} value={entry} onChange={setEntry} busy={busy} onComplete={complete}/>;
 const feedback=<>{busy&&<Text style={s.body}>{step==='confirm'?'Saving your PIN…':'Checking…'}</Text>}{!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}</>;
 const intro=`Spendi asks for it whenever it opens or comes back from the background. Account recovery can't reset it, so pick one you'll remember.`;

 let body:ReactNode;
 if(step==='ask')body=<>
   {card('Lock Spendi?','Ask for a PIN, or your fingerprint, whenever Spendi opens or comes back from the background. Your ledger stays on this phone either way.')}
   <Button label="Set up app lock" onPress={()=>to('create')}/>
   <Button variant="ghost" label="Skip for now" onPress={()=>done?.()}/>
 </>;
 else if(step==='create')body=<>
   {card(lock?'Choose a new PIN':'Create a 6-digit PIN',intro)}
   {pin('New PIN',v=>{setFirst(v);to('confirm')})}{feedback}
   <Button variant="ghost" label="Cancel" onPress={cancel}/>
 </>;
 else if(step==='confirm')body=<>
   {card('Confirm your PIN','Enter the same 6 digits again.')}
   {pin('Confirm PIN',v=>run(async()=>{
     if(v!==first){setFirst('');setEntry('');go('create');throw new Error("PINs didn't match. Create your PIN again.")}
     const changing=!!lock;
     await update({pin:await hashPassword(v,getRandomBytes),bio:lock?.bio??false,after:lockDelay(lock?.after)});
     await store.deleteItem(triesKey);
     if(!changing&&bioReady){setFirst('');to('bio')}else finish(changing?'PIN changed.':'App lock is on.');
   }))}{feedback}
   <Button variant="ghost" label="Cancel" disabled={busy} onPress={cancel}/>
 </>;
 else if(step==='bio')body=<>
   {card('Unlock with fingerprint?',"Use your phone's fingerprint or face unlock instead of typing your PIN. Your PIN still works as a backup.")}
   {feedback}
   <Button label="Use fingerprint or face" busy={busy} onPress={()=>run(async()=>{
     await authenticate();
     if(lock)await update({...lock,bio:true});
     finish('App lock is on with fingerprint or face unlock.');
   })}/>
   <Button variant="ghost" label="Not now" disabled={busy} onPress={()=>finish('App lock is on.')}/>
 </>;
 else if(step==='current')body=<>
   {card(purpose==='off'?'Turn off app lock':'Change PIN','Enter your current PIN.')}
   {pin('Current PIN',v=>run(async()=>{
     try{await checkPin(v,lock!)}catch(e){setEntry('');throw e}
     if(purpose==='off'){await update(null);finish('App lock is off.')}else to('create');
   }))}{feedback}
   <Button variant="ghost" label="Cancel" disabled={busy} onPress={()=>to('overview')}/>
 </>;
 else body=lock?<>
   {card('App lock is on',`Spendi asks for your PIN${lock.bio?' or fingerprint':''} when it opens, and ${lockDelay(lock.after)?`when you come back after ${lockDelayLabel(lock.after)} away`:'every time you come back to it'}.`)}
   {!!message&&<Text accessibilityRole="alert" style={s.body}>{message}</Text>}
   {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
   <View style={s.card}>
     <Text style={s.heading}>Lock after leaving Spendi</Text>
     <Text style={s.body}>Coming back sooner skips the PIN. Closing Spendi fully still locks it.</Text>
     <Chips values={lockDelays.map(d=>d.label)} value={lockDelayLabel(lock.after)} pick={label=>run(async()=>{
       const after=lockDelays.find(d=>d.label===label)!.seconds;
       if(after===lockDelay(lock.after))return;
       await update({...lock,after});
       show(after?`Spendi now locks ${label} after you leave.`:'Spendi now locks as soon as you leave.');
     })}/>
   </View>
   <View style={s.card}>
     {bioReady&&<Toggle label="Unlock with fingerprint or face" detail="Your PIN still works as a backup." value={lock.bio} disabled={busy}
       onChange={on=>run(async()=>{if(on)await authenticate();await update({...lock,bio:on});show(on?'Fingerprint or face unlock is on.':'Fingerprint or face unlock is off.')})}/>}
     <Button variant="secondary" label="Change PIN" disabled={busy} onPress={()=>{setPurpose('change');to('current')}}/>
     <Button variant="ghost" label="Turn off app lock" disabled={busy} onPress={()=>{setPurpose('off');to('current')}}/>
   </View>
   {done&&<Button label="Continue" onPress={done}/>}
 </>:<>
   {card('App lock is off','Ask for a PIN, or your fingerprint, whenever Spendi opens or comes back from the background.')}
   {!!message&&<Text accessibilityRole="alert" style={s.body}>{message}</Text>}
   <Button label="Set up app lock" onPress={()=>to('create')}/>
   {done&&<Button variant="ghost" label="Skip for now" onPress={done}/>}
 </>;
 return <>{body}{(step==='overview'||step==='ask')&&<Privacy/>}</>;
}
