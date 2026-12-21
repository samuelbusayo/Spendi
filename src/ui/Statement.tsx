import {useState} from 'react';
import {Platform,Text,View} from 'react-native';
import * as Picker from 'expo-document-picker';
import {File,Paths} from 'expo-file-system';
import type {ImportPreview} from '../import/types';
import {useLedgerData} from './LedgerContext';
import {amount} from './Money';
import {Chips,useAsyncAction,useJourney} from './Journey';
import {Button,Toggle} from './kit';
import {useStyles} from './theme';

export function Statement(){
 const s=useStyles();
 const {session,accounts,refresh}=useLedgerData();
 const {open}=useJourney();
 const [preview,show]=useState<ImportPreview|null>(null);
 const [account,select]=useState('');
 const [confirmed,confirm]=useState(false);
 const [result,set]=useState('');
 const [skip,omit]=useState<number[]>([]);
 const action=useAsyncAction();
 const names=accounts.map(a=>a.name+' · '+a.currency);
 async function pick(){
   const response=await Picker.getDocumentAsync({type:['application/pdf','text/csv','text/comma-separated-values','application/vnd.ms-excel','text/plain'],copyToCacheDirectory:true});
   if(response.canceled)return;
   const asset=response.assets[0];
   if(!asset)return;
   const pdf=/\.pdf$/i.test(asset.name),known=/\.(pdf|csv)$/i.test(asset.name);
   // Web: the browser hands over the chosen file directly; nothing is copied or uploaded.
   if(Platform.OS==='web'){
     const blob=asset.file;
     if(!known)throw new Error('Export the spreadsheet as CSV first.');
     if(!blob)throw new Error('Could not read this file. Choose it again.');
     if(blob.size>12*1024*1024)throw new Error('Choose a file smaller than 12 MB.');
     const input=pdf?{kind:'pdf' as const,bytes:new Uint8Array(await blob.arrayBuffer())}:{kind:'csv' as const,text:await blob.text()};
     show(await session.importer.preview(session.profileId,input));
     confirm(false);omit([]);set('');
     return;
   }
   const file=new File(asset.uri);
   try{
     if(file.size>12*1024*1024)throw new Error('Choose a file smaller than 12 MB.');
     if(!known)throw new Error('Export the spreadsheet as CSV first.');
     const input=pdf?{kind:'pdf' as const,bytes:await file.bytes()}:{kind:'csv' as const,text:await file.text()};
     show(await session.importer.preview(session.profileId,input));
     confirm(false);omit([]);set('');
   }finally{if(asset.uri.startsWith(Paths.cache.uri)&&file.exists)file.delete()}
 }
 return <>
 <Text style={s.body}>Choose a text PDF or CSV. Review the rows before saving. Keep dates separate from Gmail and earlier imports. Similar payments will count separately.</Text>
 <Button label="Choose a statement" busy={action.busy} onPress={()=>action.run(pick)}/>
 {action.error}{!!result&&<Text style={s.heading}>{result}</Text>}
 {preview&&<>
 <Text style={s.heading}>{preview.rows.length} entries · {preview.dateRange?.from} – {preview.dateRange?.to}</Text>
 {preview.warnings.map(w=><Text key={w} style={s.warning}>{w}</Text>)}
 {preview.errors.map((e,i)=><Text key={i} style={s.warning}>Line {e.line} · {e.reason}</Text>)}
 <Text style={s.label}>Account</Text><Chips values={names} value={account} pick={select}/>
 {!names.length&&<Button label="Add account, then reopen the file" onPress={()=>open('Accounts')}/>}
 {preview.rows.map(r=><View style={s.card} key={r.line}><Toggle label={r.narration||'No description'} detail={r.date+' · '+(r.direction??'Unknown')+' · '+amount(r.amountKobo,r.currency)} value={!skip.includes(r.line)} onChange={v=>omit(v?skip.filter(x=>x!==r.line):[...skip,r.line])}/></View>)}
 <Toggle label="I checked the dates and selected entries" value={confirmed} onChange={confirm}/>
 <Button label="Save selected entries" busy={action.busy} disabled={!confirmed||!account||skip.length===preview.rows.length} onPress={()=>action.run(async()=>{
   const target=accounts[names.indexOf(account)]!;
   if(preview.rows.some(r=>!skip.includes(r.line)&&r.currency!==target.currency))throw new Error('Select only entries in the account currency.');
   const saved=await session.importer.commit(session.profileId,preview,{accountId:target.id,skipLines:skip});
   set(saved.added+' saved · '+saved.matched+' already recorded · '+saved.rejected+' rejected');
   show(null);await refresh();
 })}/>
 </>}
 </>
}
