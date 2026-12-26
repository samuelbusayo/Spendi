import {useEffect,useMemo,useState} from 'react';
import {AppState,Platform,Text,View} from 'react-native';
import {lagosDate} from '../domain/validation';
import {scheduleMailReview} from '../notify/background';
import {exampleCard,OVERLAY_DEFAULTS,OVERLAY_SETTINGS_KEY,type OverlaySettings} from '../notify/overlay';
import {hideOverlay,overlayAccess,requestOverlayAccess,showOverlay} from '../notify/overlayBridge';
import {Preferences} from '../settings/preferences';
import {useAsyncAction} from './Journey';
import {useLedgerData} from './LedgerContext';
import {Button,Toggle} from './kit';
import {useStyles} from './theme';

const TOPICS:readonly {key:'review'|'budget'|'daily'|'plans'|'amounts';label:string;detail:string}[]=[
  {key:'review',label:'Payments to label',detail:'Asks about payments that need a label.'},
  {key:'budget',label:'Budget alerts',detail:'When a category nears or passes its limit.'},
  {key:'daily',label:'Daily spending update',detail:'An evening round-up, from 6 pm to 9 pm.'},
  {key:'plans',label:'Bills and goals',detail:'Bills due soon and goals that need attention.'},
  {key:'amounts',label:'Show amounts',detail:'Anyone looking at your phone can read the card.'},
];

/** Settings for cards drawn over the Android Home Screen. */
export function HomeCards(){
  const s=useStyles();
  const {session}=useLedgerData();
  const action=useAsyncAction();
  const [access,setAccess]=useState(overlayAccess);
  const [settings,setSettings]=useState<OverlaySettings|null>(null);
  const prefs=useMemo(()=>session?new Preferences(session.db):null,[session]);
  useEffect(()=>{
    const sub=AppState.addEventListener('change',state=>{if(state==='active')setAccess(overlayAccess())});
    return ()=>sub.remove();
  },[]);
  useEffect(()=>{
    if(!prefs)return;
    let live=true;
    void prefs.get<Partial<OverlaySettings>>(session.profileId,OVERLAY_SETTINGS_KEY,{}).then(v=>{if(live)setSettings({...OVERLAY_DEFAULTS,...v})}).catch(()=>{});
    return ()=>{live=false};
  },[prefs,session]);
  const save=(patch:Partial<OverlaySettings>)=>action.run(async()=>{
    if(!prefs||!settings)return;
    const next={...settings,...patch};
    await prefs.set(session.profileId,OVERLAY_SETTINGS_KEY,next);
    setSettings(next);
    if(patch.on===false)await hideOverlay();
    if(patch.on){
      await scheduleMailReview();
      if(overlayAccess()==='denied')await requestOverlayAccess();
    }
  });

  const intro=<View style={{gap:4}}>
    <Text accessibilityRole="header" style={s.heading}>Home Screen cards</Text>
    <Text style={s.body}>A small card over your Home Screen when something needs you. At most three a day, never from 9 pm to 7 am.</Text>
  </View>;
  if(!session||access==='unsupported')return <View style={s.card}>{intro}
    <Text style={s.label}>{Platform.OS==='android'?'Not available: Android turns this off on phones with low memory.':'Only available in the Android app.'}</Text>
  </View>;
  if(!settings)return null;
  return <View style={s.card}>
    {intro}
    <Toggle label="Home Screen cards" value={settings.on} disabled={action.busy} onChange={on=>void save({on})}/>
    {settings.on&&access==='denied'&&<View style={{gap:8}}>
      <Text accessibilityRole="alert" style={s.warning}>One step left. Find Spendi in the list and turn on “Display over other apps”.</Text>
      <Button label="Open Android settings" onPress={()=>void action.run(requestOverlayAccess)}/>
      <Text style={s.body}>Switch greyed out? Open Settings → Apps → Spendi, tap ⋮, choose “Allow restricted settings”, then try again.</Text>
    </View>}
    {settings.on&&access==='granted'&&<>
      {TOPICS.map(t=><Toggle key={t.key} label={t.label} detail={t.detail} value={settings[t.key]} disabled={action.busy} onChange={v=>void save({[t.key]:v})}/>)}
      <Button variant="secondary" label="Show me an example" accessibilityHint="Goes to your Home Screen and shows a sample card" onPress={()=>void action.run(async()=>{
        await showOverlay(exampleCard(lagosDate()),{profileId:session.profileId,before:Date.now()+60000,goHome:true});
      })}/>
      <Text style={s.body}>Spendi checks about every 15 minutes, and battery saver can delay it. If you are using another app, the card can appear there too.</Text>
    </>}
    {action.error}
  </View>;
}
