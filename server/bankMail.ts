import {detectAlert} from '../src/capture/detect';
import {DEFAULT_SENDER_RULES, gmailSenderQuery, matchSender} from '../src/capture/senders';
import {header, messageText, type GmailMessage} from '../src/capture/gmail/mime';
import type {RawAlert} from '../src/capture/types';

export class MailFailure extends Error {
  constructor(readonly status:number) { super('Mail request failed'); }
}
type Read = <T>(path:string)=>Promise<T>;
const keywords='{debit credit debited credited transfer transaction withdrawal deposit payment purchase POS inflow outflow}';
const excluded=/\b(otp|verification code|passcode|password|newsletter|promotion|offer|loan application|statement of account)\b/i;

// No caller-provided URL, search text, sender address or message ID.
export async function bankPage(input:Record<string,unknown>, read:Read, mailbox:string, now=Date.now()){
  const {banks, cursor}=input;
  if(!Array.isArray(banks)||!banks.length||banks.length>DEFAULT_SENDER_RULES.length)throw new MailFailure(400);
  const rules=DEFAULT_SENDER_RULES.filter(r=>banks.includes(r.institution));
  if(rules.length!==banks.length)throw new MailFailure(400);
  const scope=mailbox+'-'+DEFAULT_SENDER_RULES.map(r=>Number(rules.includes(r))).join('');
  const floor=Math.floor(now/1000)-30*86400;
  let after=floor, page='', newest=0;
  if(typeof cursor==='string'){
    let c;
    try { c=JSON.parse(cursor); } catch { throw new MailFailure(400); }
    if(c?.scope===scope){
      if(!Number.isSafeInteger(c.after)||!Number.isSafeInteger(c.newest)||typeof c.page!=='string'||c.page.length>2048)throw new MailFailure(400);
      if(c.after>=floor){ after=c.after; page=c.page; newest=c.newest; }
      else if(c.page && c.after>0 && floor-c.after<3600){ after=c.after; page=c.page; newest=c.newest; }
    }
  }
  const params=new URLSearchParams({q:gmailSenderQuery(rules)+' '+keywords+' -in:sent -in:drafts -has:attachment after:'+after,
    maxResults:'10',includeSpamTrash:'false',fields:'messages/id,nextPageToken,resultSizeEstimate'});
  if(page)params.set('pageToken',page);
  type List={messages?:{id:string}[];nextPageToken?:string;resultSizeEstimate?:number};
  const list=await read<List>('messages?'+params).catch(e=>{
    if(!page||!(e instanceof MailFailure)||e.status!==400)throw e;
    params.delete('pageToken');
    return read<List>('messages?'+params);
  });
  if((!Array.isArray(list.messages)&&list.resultSizeEstimate!==0)||(list.messages?.length??0)>10)throw new MailFailure(502);
  const alerts:RawAlert[]=[];
  for(const {id} of list.messages??[]){
    if(!/^[a-f0-9]{1,32}$/i.test(id))throw new MailFailure(502);
    const path='messages/'+id;
    try {
      const meta=await read<GmailMessage>(path+'?format=metadata&metadataHeaders=From&metadataHeaders=Subject');
      const sender=header(meta,'From')??'', subject=header(meta,'Subject');
      const date=Number(meta.internalDate);
      if(meta.id!==id||!matchSender(sender,'gmail',rules)||excluded.test(subject??'')||
        !Number.isFinite(date)||date<floor*1000||date>now)continue;
      newest=Math.max(newest,date);
      const full=await read<GmailMessage>(path+'?format=full');
      if(full.id!==id||header(full,'From')!==sender)continue;
      const alert:RawAlert={channel:'gmail',messageId:mailbox+':'+id,sender,subject,
        receivedAt:new Date(date).toISOString(),body:messageText(full)};
      const result=detectAlert(alert,{senderRules:rules,defaultCurrency:'NGN',allowUnverifiedSenders:false});
      if(result.kind!=='rejected'&&result.currency==='NGN')alerts.push(alert);
    } catch(e){ if(!(e instanceof MailFailure&&e.status===404))throw e; }
  }
  const done=!list.nextPageToken;
  return {alerts,done,nextCursor:JSON.stringify({scope,page:list.nextPageToken??'',newest:done?0:newest,
    after:done?Math.max(after,Math.floor(newest/1000)-600):after})};
}
