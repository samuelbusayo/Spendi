import type {GoogleIdentity} from '../../accounts/auth';
import type {SecretStore} from '../../accounts/secretStore';
import type {CaptureAdapterOptions} from '../../sources/captureBridge';
import type {CapturePage} from '../sync';
import {ConsentRequiredError,TransientError} from '../errors';

const base=process.env.EXPO_PUBLIC_SPENDI_MAIL_URL?.replace(/\/+$/,'');
export const mailEnabled=!!base;
const sessionKey=(id:string)=>'spendi.mail.session.'+id;

async function post<T>(route:string,body:unknown,session?:string,signal?:AbortSignal):Promise<T>{
  if(!base?.startsWith('https://'))throw new TransientError('Gmail setup is unavailable.');
  const res=await fetch(base+'/mail/'+route,{method:'POST',signal,headers:{
    'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session}:{})
  },body:JSON.stringify(body)});
  if(res.status===401)throw new TransientError('Sign out and sign in with Google again to renew your Spendi session.');
  if(res.status===403||res.status===404)throw new ConsentRequiredError();
  if(!res.ok)throw new TransientError('Gmail is unavailable. Please retry later.');
  return res.json();
}
export const mailLogin=(code:string)=>post<GoogleIdentity>('login',{code});
export async function mailLogout(id:string,store:SecretStore){
  const key=sessionKey(id);
  const token=await store.getItem(key);
  if(!token)return;
  await store.deleteItem(key);
  void post('logout',{},token).catch(()=>undefined);
}

export function remoteSource(id:string,store:SecretStore):Pick<CaptureAdapterOptions,'reader'|'access'>{
  const key='spendi.mail.binding.'+id;
  async function call<T>(route:string,body:unknown={},signal?:AbortSignal){
    const token=await store.getItem(sessionKey(id));
    if(!token)throw new TransientError('Sign out and sign in with Google again to enable Gmail.');
    return post<T>(route,body,token,signal);
  }
  async function revoke(attempt?:string){
    const current=await store.getItem(key);
    if(attempt&&current&&current!==attempt)return;
    await store.deleteItem(key);
    await call('disconnect',{attempt:attempt??current??undefined});
  }
  return {
    access:{
      unsupportedReason:()=>null,
      check:async()=>await store.getItem(key)?'granted':'expired',
      revoke,
      request:async()=>{
        const {Alert,Linking,AppState}=await import('react-native');
        const {url,attempt}=await call<{url:string;attempt:string}>('connect');
        if(!attempt)throw new TransientError('Update the Gmail service before connecting.');
        await store.deleteItem(key);
        try{
          await Linking.openURL(url);
          const until=Date.now()+180000;
          while(Date.now()<until){
            await new Promise(resolve=>setTimeout(resolve,3000));
            if(AppState.currentState!=='active')continue;
            const {binding,email}=await call<{binding?:string;email?:string}>('status',{attempt});
            if(!binding||!email)continue;
            const confirmed=await new Promise<boolean>(resolve=>Alert.alert('Confirm Gmail inbox',
              'Read bank alerts from '+email+'?',[
                {text:'Cancel',style:'cancel',onPress:()=>resolve(false)},
                {text:'Connect',onPress:()=>resolve(true)}
              ],{cancelable:false}));
            if(!confirmed)break;
            await store.setItem(key,binding);
            return 'granted';
          }
        }catch(e){
          await revoke(attempt);
          if(!(e instanceof ConsentRequiredError))throw e;
          return 'denied';
        }
        await revoke(attempt);
        return 'denied';
      }
    },
    reader:(_,signal,detector)=>({
      channel:'gmail',
      async readPage(cursor){
        const binding=await store.getItem(key);
        if(!binding)throw new ConsentRequiredError();
        return call<CapturePage>('page',{binding,cursor,banks:detector.senderRules?.map(r=>r.institution)},signal);
      }
    })
  };
}
