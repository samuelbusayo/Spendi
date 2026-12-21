import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {AppState,Modal,Platform,Text,View} from 'react-native';
import * as Local from 'expo-local-authentication';
import {getRandomBytes} from 'expo-crypto';
import {hashPassword,verifyPassword,type StoredCredential} from '../accounts/password';
import {expoSecretStore as store} from '../accounts/expoSecretStore';
import {Field,Page,useAsyncAction} from './Journey';
import {Button} from './kit';
import {useStyles} from './theme';

type Lock={pin:StoredCredential;bio:boolean};
/** Browsers have no fingerprint or face unlock for Spendi; the web build offers the PIN only. */
const biometrics=Platform.OS!=='web';
const key='spendi.device.lock';
const Context=createContext<{lock:Lock|null;update:(value:Lock|null)=>Promise<void>}|null>(null);
async function authenticate(){
 if(!await Local.hasHardwareAsync()||!await Local.isEnrolledAsync())throw new Error('Set up biometrics on this device first.');
 const res=await Local.authenticateAsync({promptMessage:'Unlock Spendi',disableDeviceFallback:true});
 if(!res.success)throw new Error('Biometric check cancelled or unsuccessful. Use your PIN.');
}
export function DeviceLock({children}:{children:ReactNode}){
 const s=useStyles();
 const [lock,set]=useState<Lock|null>(null);
 const [opened,allow]=useState(false);
 const [loaded,ready]=useState(false),[locked,block]=useState(true);
 const [pin,type]=useState('');
 const action=useAsyncAction();
 async function read(){
  const raw=await store.getItem(key);
  const value=raw?JSON.parse(raw) as Lock:null;
  if(raw&&!value?.pin)throw new Error('Could not load app lock.');
  set(value);block(!!value);allow(!value);ready(true);
 }
 useEffect(()=>{void action.run(read)},[]);
 useEffect(()=>{
   if(!lock)return;
   const sub=AppState.addEventListener('change',state=>{if(state==='background'){type('');block(true)}});
   return ()=>sub.remove();
 },[lock]);
 async function update(value:Lock|null){
  if(value)await store.setItem(key,JSON.stringify(value));else await store.deleteItem(key);
  set(value);
 }
 if(!loaded)return <Page title="Opening Spendi">{action.error}{!action.busy&&<Button label="Retry" onPress={()=>action.run(read)}/>}</Page>;
 return <Context.Provider value={{lock,update}}>{opened&&children}{locked&&lock&&<Modal visible onRequestClose={()=>{}}><Page title="Unlock Spendi"><Field label="Six-digit PIN" numeric secret value={pin} onChange={type}/>
 {action.error}<Button label="Unlock" busy={action.busy} onPress={()=>action.run(async()=>{
   if(!await verifyPassword(pin,lock.pin))throw new Error('Incorrect PIN.');
   type('');allow(true);block(false);
 })}/>
 {lock.bio&&biometrics&&<Button label="Use biometrics" variant="secondary" disabled={action.busy} onPress={()=>action.run(async()=>{await authenticate();allow(true);block(false)})}/>}</Page></Modal>}</Context.Provider>
}
export function Security(){
 const s=useStyles();
 const {lock,update}=useContext(Context)!;
 const [current,a]=useState(''),[pin,b]=useState(''),[repeat,d]=useState(''),[message,show]=useState('');
 const action=useAsyncAction();
 async function change(mode:'pin'|'bio'|'off'){
   show('');
   if(lock&&!await verifyPassword(current,lock.pin))throw new Error('Enter your current PIN.');
   if(mode==='pin'){
     if(!/^\d{6}$/.test(pin)||pin!==repeat)throw new Error('Enter the same six digits twice.');
     await update({pin:await hashPassword(pin,getRandomBytes),bio:lock?.bio??false});
   }else if(mode==='off')await update(null);
   else if(lock){
     if(!lock.bio)await authenticate();
     await update({...lock,bio:!lock.bio});
   }
   a('');b('');d('');show('App lock settings saved.');
 }
 return <><View style={s.card}><Text style={s.heading}>{lock?'App lock on':biometrics?'Enable biometric unlock?':'Lock Spendi with a PIN?'}</Text>
 <Text style={s.body}>{biometrics?'Set a backup PIN first, or skip this step.':'Set a six-digit PIN, or skip this step.'} The lock applies to all profiles when Spendi opens or returns from the background. Keep your PIN safe. Account recovery cannot reset it.</Text></View>
 <View style={[s.card,{marginTop:'auto'}]}>
 {lock&&<Field label="Current PIN" secret numeric value={current} onChange={a}/>}
 {lock&&biometrics&&<Button label={lock.bio?'Disable biometrics':'Enable biometrics'} disabled={action.busy} onPress={()=>action.run(()=>change('bio'))}/>}
 <Field label="New six-digit PIN" secret numeric value={pin} onChange={b}/><Field label="Confirm PIN" secret numeric value={repeat} onChange={d}/>
 {action.error}{!!message&&<Text style={s.body}>{message}</Text>}
 <Button label={lock?'Change PIN':'Set PIN'} busy={action.busy} onPress={()=>action.run(()=>change('pin'))}/>
 {lock&&<Button variant="ghost" label="Turn off app lock" disabled={action.busy} onPress={()=>action.run(()=>change('off'))}/>}</View></>
}
