import {createRemoteJWKSet,jwtVerify} from 'jose';
import {sha256Hex} from '../src/capture/hash';
import {bankPage,MailFailure} from './bankMail';

interface Statement {
  bind(...args:(string|number)[]):Statement;
  first<T>():Promise<T|null>;
  run():Promise<unknown>;
}
export interface MailEnv {
  MAIL_DB?:{prepare(sql:string):Statement};
  GOOGLE_CLIENT_ID?:string;
  GOOGLE_CLIENT_SECRET?:string;
  COMPOSIO_API_KEY?:string;
  GMAIL_AUTH_CONFIG?:string;
}
const keys=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const root='https://backend.composio.dev/api/v3.1/';
export async function mailRequest(req:Request,env:MailEnv){
  try { return await dispatch(req,env); }
  catch(e){
    if(!(e instanceof MailFailure))console.warn('mail error',new URL(req.url).pathname,String(e instanceof Error?e.message:e).slice(0,200));
    return reply({},e instanceof MailFailure?e.status:502);
  }
}
async function dispatch(req:Request,env:MailEnv){
  const {MAIL_DB:db,GOOGLE_CLIENT_ID:client_id,GOOGLE_CLIENT_SECRET:client_secret,
    COMPOSIO_API_KEY:key,GMAIL_AUTH_CONFIG:config}=env;
  if(req.method!=='POST')throw new MailFailure(405);
  const route=new URL(req.url).pathname;
  if(!db||!client_id||!client_secret)throw new MailFailure(503);
  const raw=await req.text();
  if(raw.length>8192)throw new MailFailure(413);
  const input=JSON.parse(raw) as Record<string,unknown>;
  if(route==='/mail/login'){
    if(typeof input.code!=='string'||!input.code)throw new MailFailure(400);
    const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',
      body:new URLSearchParams({client_id,client_secret,code:input.code,grant_type:'authorization_code',redirect_uri:''})});
    if(!response.ok){
      // Only Google's error code, e.g. invalid_grant (bad code) or invalid_client (bad secret).
      const {error}=await response.json().catch(()=>({})) as {error?:string};
      console.warn('google token exchange failed',response.status,error);
      throw new MailFailure(401);
    }
    const {id_token}=await response.json() as {id_token:string};
    const {payload:p}=await jwtVerify(id_token,keys,{issuer:['accounts.google.com','https://accounts.google.com'],
      audience:client_id,algorithms:['RS256'],requiredClaims:['exp','sub']}).catch(()=>{throw new MailFailure(401)});
    if(!p.sub||p.email_verified!==true||typeof p.email!=='string')throw new MailFailure(401);
    const session=crypto.randomUUID()+crypto.randomUUID();
    await db.prepare('DELETE FROM sessions WHERE expires<=?').bind(Date.now()).run();
    await db.prepare('INSERT INTO sessions VALUES(?,?,?)').bind(sha256Hex(session),sha256Hex(p.sub),Date.now()+30*86400000).run();
    return reply({subject:p.sub,email:p.email,first:p.given_name,last:p.family_name,session});
  }
  const bearer=req.headers.get('authorization')?.match(/^Bearer ([\da-f-]{72})$/)?.[1];
  if(!bearer)throw new MailFailure(401);
  const digest=sha256Hex(bearer);
  const user=await db.prepare('SELECT owner FROM sessions WHERE digest=? AND expires>?').bind(digest,Date.now()).first<{owner:string}>();
  if(!user)throw new MailFailure(401);
  if(route==='/mail/logout'){
    await db.prepare('DELETE FROM sessions WHERE digest=?').bind(digest).run();
    return reply({});
  }
  if(!key||!config)throw new MailFailure(503);
  const {owner}=user;
  async function api<T>(path:string,method='GET',body?:unknown):Promise<T>{
    const res=await fetch(root+path,{method,redirect:'manual',headers:{'x-api-key':key!,'content-type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
    if(!res.ok){
      // Composio's status and error text only; no request body, key or mail content.
      console.warn('composio',method,path.split('/')[0],res.status,(await res.text().catch(()=>'')).slice(0,300));
      throw new MailFailure(res.status===404?404:res.status===429?429:502);
    }
    return (method==='DELETE'?{}:await res.json()) as T;
  }
  const row=await db.prepare('SELECT connection FROM inboxes WHERE owner=?').bind(owner).first<{connection:string}>();
  const connection=row?.connection;
  const binding=connection?sha256Hex(connection):null;
  async function remove(){
    if(!connection)return;
    await api('connected_accounts/'+encodeURIComponent(connection),'DELETE').catch(e=>{
      if(!(e instanceof MailFailure&&e.status===404))throw e;
    });
    await db!.prepare('DELETE FROM inboxes WHERE owner=? AND connection=?').bind(owner,connection).run();
  }
  if(route==='/mail/disconnect'){
    // Cancellation from an older tab must never remove a replacement inbox.
    if(input.attempt!==undefined&&input.attempt!==binding)return reply({});
    await remove();
    return reply({});
  }
  if(route==='/mail/connect'){
    await remove();
    const link=await api<{connected_account_id:string;redirect_url:string}>('connected_accounts/link','POST',{auth_config_id:config,user_id:owner});
    const origin=link.redirect_url?new URL(link.redirect_url).origin:null;
    if(!link.connected_account_id||origin!=='https://connect.composio.dev'){
      console.warn('composio link rejected',Object.keys(link).join(','),origin);
      throw new MailFailure(502);
    }
    await db.prepare('INSERT INTO inboxes VALUES(?,?)').bind(owner,link.connected_account_id).run();
    return reply({url:link.redirect_url,attempt:sha256Hex(link.connected_account_id)});
  }
  if(route!=='/mail/status'&&route!=='/mail/page')throw new MailFailure(404);
  if(!connection)throw new MailFailure(403);
  const read=async<T>(path:string):Promise<T>=>{
    const result=await api<{status:number;data:T}>('tools/execute/proxy','POST',{
      connected_account_id:connection,user_id:owner,method:'GET',endpoint:'https://gmail.googleapis.com/gmail/v1/users/me/'+path});
    if(result.status!==200)console.warn('gmail proxy',result.status,Object.keys(result).join(','));
    if(result.status!==200)throw new MailFailure([400,403,404,429].includes(result.status)?result.status:result.status===401?403:502);
    return result.data;
  };
  if(route==='/mail/status'){
    if(input.attempt!==binding)throw new MailFailure(403);
    const state=await api<{status:string}>('connected_accounts/'+encodeURIComponent(connection));
    if(['INITIATED','INITIALIZING'].includes(state.status))return reply({},202);
    if(state.status!=='ACTIVE')throw new MailFailure(403);
    const profile=await read<{emailAddress:string}>('profile?fields=emailAddress');
    if(!profile.emailAddress)throw new MailFailure(502);
    return reply({binding,email:profile.emailAddress.trim().toLowerCase()});
  }
  if(input.binding!==binding)throw new MailFailure(403);
  const {emailAddress}=await read<{emailAddress:string}>('profile?fields=emailAddress');
  return reply(await bankPage(input,read,sha256Hex(emailAddress.trim().toLowerCase())));
}
