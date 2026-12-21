import {useState} from 'react';
import {useWindowDimensions,KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {bankLabel,checkNumber,searchBanks,type BankEntry} from '../capture/registeredBanks';
import {Button} from './kit';
import {colors as c,styles as s} from './theme';

function BankMark({bank}:{bank:string}){
 return <View style={{width:44,height:44,borderRadius:15,backgroundColor:c.mist,justifyContent:'center',alignItems:'center'}}>
  <Text style={{fontWeight:'800',color:c.ink}}>{bank.toUpperCase().slice(0,2)}</Text>
 </View>
}
export function BankAccounts({entries,owner,change,preview=false,alignAddToBottom=false}:{
 entries:BankEntry[];owner:string;alignAddToBottom?:boolean;change:(next:BankEntry[])=>Promise<void>;preview?:boolean;
}){
 const {height,width}=useWindowDimensions();
 const compact=height<720||width<360;
 const [stage,set]=useState(0);
 const [query,search]=useState('');
 const [bank,pick]=useState('');
 const [number,type]=useState('');
 const [error,fail]=useState('');
 const [busy,wait]=useState(false);
 const [checked,verify]=useState(false);
 const entry={bank,ending:number.slice(-4)};
 const matches=searchBanks(query);
 function move(step:number){fail('');set(step)}
 function close(){if(!busy){move(0);search('');pick('');type('');verify(false)}}
 function review(){
   const result=checkNumber(bank,number);
   if(!/^\d{10}$/.test(number)||/^0+$/.test(number))return fail('Enter a ten-digit account number.');
   if(!preview&&result==='invalid')return fail('The check digit does not match this bank. Check the bank and account number.');
   if(entries.some(e=>bankLabel(e)===bankLabel(entry)))return fail('This bank and ending are already listed. Spendi cannot distinguish accounts with the same ending.');
   verify(!preview&&result==='checksum');
   move(3);
 }
 async function add(){
   wait(true);
   try{await change([...entries,entry]);type(entry.ending);move(4)}
   catch{fail('Could not save this account. Try again.')}finally{wait(false)}
 }
 return <>
 {entries.map((e,i)=><View key={bankLabel(e)} style={[s.card,s.row,{padding:14}]}>
   <BankMark bank={e.bank}/><View style={{flex:1}}><Text style={s.label}>{bankLabel(e)}</Text><Text style={s.body}>{owner}</Text></View>
   <Pressable accessibilityRole="button" accessibilityLabel={'Remove '+bankLabel(e)} style={{minHeight:48,minWidth:48,justifyContent:'center',alignItems:'center'}} onPress={()=>void change(entries.filter((_,j)=>j!==i))}><Text style={s.heading}>×</Text></Pressable>
 </View>)}
 <Button style={alignAddToBottom?{marginTop:'auto'}:undefined} variant="secondary" label="＋  Add an account" onPress={()=>move(1)}/>
 {stage>0&&<Modal transparent animationType="slide" onRequestClose={close}>
 <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(7,20,14,0.55)'}}>
 <SafeAreaView edges={['bottom']} style={{width:'100%',alignSelf:'center',maxWidth:520,height:compact?'95%':'88%',backgroundColor:c.paper,borderTopLeftRadius:30,borderTopRightRadius:30,padding:compact?12:20,gap:compact?8:14}}>
 <View style={{alignSelf:'center',width:44,height:5,borderRadius:4,backgroundColor:c.line}}/>
 <View style={s.row}>
 <Pressable accessibilityRole="button" accessibilityLabel="Previous step" disabled={busy||stage===1||stage===4} onPress={()=>move(stage-1)} style={{minWidth:48,minHeight:48,justifyContent:'center'}}><Text style={s.heading}>{stage===2||stage===3?'←':''}</Text></Pressable>
 <Text accessibilityRole="header" style={[s.heading,{flex:1,textAlign:'center'}]}>{['','Select bank','Account number','Review account','Success'][stage]}</Text>
 <Pressable accessibilityRole="button" accessibilityLabel="Close bank setup" disabled={busy} onPress={close} style={{minHeight:48,minWidth:48,justifyContent:'center',alignItems:'center'}}><Text style={s.heading}>×</Text></Pressable>
 </View>
 <View style={{flexDirection:'row',gap:6}} accessibilityLabel={'Step '+stage+' of 4'}>{[1,2,3,4].map(n=><View key={n} style={{flex:1,height:6,borderRadius:4,backgroundColor:n<=stage?c.ink:c.line}}/>)}</View>
 {stage===1&&<TextInput style={s.input} value={query} onChangeText={search} accessibilityLabel="Search bank by name or code" placeholder="Search bank by name or code" placeholderTextColor={c.muted}/>}
 <ScrollView key={stage} keyboardShouldPersistTaps="handled" style={{flex:1}} contentContainerStyle={{gap:12,paddingBottom:16}}>
 {stage===1&&<>
 {matches.map(b=><Pressable accessibilityRole="radio" accessibilityState={{checked:bank===b.name}} key={b.name} onPress={()=>{if(bank!==b.name)type('');pick(b.name)}} style={[s.row,s.card,{flexDirection:'row',padding:13},bank===b.name&&{borderColor:c.ink,backgroundColor:c.lime}]}>
   <BankMark bank={b.name}/><Text style={[s.label,{flex:1,marginTop:0}]}>{b.label}</Text>{bank===b.name&&<Text style={s.heading}>✓</Text>}
 </Pressable>)}
 {!matches.length&&<Text style={s.body}>No supported bank found. Check the name or code.</Text>}
 </>}
 {stage===2&&<>
 <View style={[s.row,{justifyContent:'flex-start'}]}><BankMark bank={bank}/><Text style={s.heading}>{bank}</Text></View>
 <Text style={s.label}>Enter your 10-digit account number</Text>
 <TextInput accessibilityLabel="Account number" style={[s.input,{textAlign:'center',fontSize:22,letterSpacing:3}]} value={number} onChangeText={v=>{type(v.replace(/\D/g,'').slice(0,10));fail('')}} keyboardType="number-pad" autoComplete="off"/>
 <Text style={[s.body,{textAlign:'right'}]}>{number.length}/10</Text>
 <Text style={s.body}>{preview?'Preview only. Use a made-up ten-digit number.':'Only the last four digits are saved. Spendi checks the format locally and never asks for a bank password or PIN.'}</Text>
 </>}
 {stage>=3&&<>
 <View style={{alignSelf:'center',backgroundColor:c.lime,padding:20,borderRadius:48}}><Text style={s.title}>{stage===4?'✓':'₦'}</Text></View>
 <Text style={[s.heading,{textAlign:'center'}]}>{stage===4?'Account added':'Are these details correct?'}</Text>
 <View style={s.card}>{[['Profile name',owner],['Account number',stage===4?'••••••'+entry.ending:number],['Bank',bank],['Currency','NGN']].map(([label,v])=><View key={label}><Text style={s.body}>{label}</Text><Text style={s.label}>{v}</Text></View>)}</View>
 <Text style={s.body}>{checked?'Check digit matches. ':preview?'Simulated check. ':'Number format checked. '}The name comes from your profile. Bank ownership has not been verified.</Text>
 </>}
 {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
 </ScrollView>
 <Button label={['','Continue','Check account','Add account','Done'][stage]!} busy={busy} disabled={stage===1&&!matches.some(b=>b.name===bank)||stage===2&&number.length!==10} onPress={()=>{if(stage===1)move(2);else if(stage===2)review();else if(stage===3)void add();else close()}}/>
 </SafeAreaView></KeyboardAvoidingView></Modal>}
 </>
}
