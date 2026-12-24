import {useState,type ReactNode} from 'react';
import {Text,View} from 'react-native';
import Svg,{Circle} from 'react-native-svg';
import {Bar,cash,Field,LockStepDone,Page,useJourney,useStats} from './Journey';
import {Button,Toggle} from './kit';
import {LogoMark} from './Splash';
import {colors as c,useStyles} from './theme';
import {useLedgerData} from './LedgerContext';

export function ProfileFields({next,identity}:{next:()=>void;identity:string}){
 const s=useStyles();
 const {profile,save}=useJourney();
 const [first,a]=useState(profile.first),[last,b]=useState(profile.last),[phone,d]=useState(profile.phone),[referral,f]=useState(profile.referral);
 const [code,toggle]=useState(!!referral);
 return <>
 <Text style={s.body}>{identity} · Saved only on this device</Text>
 <Field label="First name" value={first} onChange={a}/><Field label="Last name" value={last} onChange={b}/>
 <Field label="Phone number (optional)" value={phone} onChange={d}/>
 {code?<Field label="Referral code · saved locally only" value={referral} onChange={f}/>:<Button label="Have a referral code?" variant="ghost" onPress={()=>toggle(true)}/>}
 <Button label="Save profile" disabled={!first.trim()||!last.trim()} onPress={async()=>{if(await save({first:first.trim(),last:last.trim(),phone,referral}))next()}}/>
 </>
}
export function Setup({finish,security,notifications}:{finish:()=>void;security:ReactNode;notifications?:()=>Promise<boolean>}){
 const s=useStyles();
 const [step,go]=useState<'alerts'|'security'|'summary'>('alerts');
 const [notify,choose]=useState(false);
 const [asking,wait]=useState(false);
 const titles={alerts:'See where your money goes',security:'Protect your ledger',summary:'Where your money went'};
 const progress={alerts:5,security:6,summary:7};
 const {month}=useStats();
 const {refreshing,error,session}=useLedgerData();
 // Real ledger without device alerts: the web build. Gmail and notifications are Android-only there.
 const manualOnly=!!session&&!notifications;
 let offset=0;
 const actions=step==='alerts'?<>
   {!manualOnly&&<Toggle label="Notify me about new activity" detail={notifications?'Optional. Android may ask for permission.':'Simulated in this preview.'} value={notify} disabled={asking} onChange={choose}/>}
   <Button label="Continue" busy={asking} onPress={async()=>{
     wait(true);
     if(notify&&notifications)await notifications().catch(()=>false);
     wait(false);
     go('security');
   }}/>
 </>:step==='security'
   ? undefined // The app-lock step carries its own one-question-at-a-time buttons.
   : <Button label="Go to my dashboard" onPress={finish}/>;
 return <Page onboarding actions={actions} key={step} title={titles[step]} back={step==='summary'?()=>go('security'):undefined}>
 <Bar part={progress[step]} total={7}/>
 {step==='alerts'&&<>
 <View style={{alignSelf:'center',backgroundColor:c.ink,padding:20,borderRadius:26}}><LogoMark size={48}/></View>
 {manualOnly?<View style={s.card}><Text style={s.heading}>Your ledger is ready</Text>
 <Text style={s.body}>Add payments with + on Home or import a bank statement. Spendi groups them by category so you can compare your spending across weeks and months.</Text></View>
 :<View style={s.card}><Text style={s.heading}>{notifications?'Your ledger is ready':'Gmail connected · preview'}</Text>
 <Text style={s.body}>Add payments or import statements. You can check Gmail access under Transaction sources.</Text></View>}
 </>}
 {step==='security'&&<LockStepDone.Provider value={()=>go('summary')}>{security}</LockStepDone.Provider>}
 {step==='summary'&&<>{refreshing?<Text style={s.body}>Finding your transactions…</Text>:error?<Text style={s.error}>{error}</Text>:month.spentKobo?<View style={s.card}>
 <View style={{alignSelf:'center'}}><Svg width={180} height={180} viewBox="0 0 120 120">{month.categories.map((item,i)=>{
 const share=100*item.spentKobo/month.spentKobo;
 const start=offset;offset+=share;
 return <Circle key={item.category} cx={60} cy={60} r={50} fill="none" stroke={[c.ink,c.lime,'#69A781',c.muted][i%4]} strokeWidth={16} strokeDasharray={[share*Math.PI,100*Math.PI]} strokeDashoffset={-start*Math.PI} transform="rotate(-90 60 60)"/>
 })}</Svg></View>
 <Text style={s.title}>{cash(month.spentKobo)}</Text><Text style={s.body}>Spent this month</Text>
 {month.categories.map(x=><Text style={s.label} key={x.category}>{x.category} · {Math.round(100*x.spentKobo/month.spentKobo)}% · {cash(x.spentKobo)}</Text>)}</View>:<Text style={s.body}>No spending recorded this month. Add a transaction from Home when you’re ready.</Text>}
 </>}
 </Page>
}
