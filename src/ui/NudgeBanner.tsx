import {useContext,useEffect,useMemo,useRef,useState} from 'react';
import {AccessibilityInfo,Animated,ScrollView,useWindowDimensions,Platform,Pressable,Text,View} from 'react-native';
import {formatMoney,formatDate} from '../engine/format';
import Svg,{Circle,Path} from 'react-native-svg';
import TriangleAlert from 'lucide-react-native/icons/triangle-alert';
import Gauge from 'lucide-react-native/icons/gauge';
import TrendingUp from 'lucide-react-native/icons/trending-up';
import Tag from 'lucide-react-native/icons/tag';
import X from 'lucide-react-native/icons/x';
import {lagosDate} from '../domain/validation';
import {hideNudge,NUDGE_MEMORY_KEY,planNudges,visibleNudges,type Nudge,type NudgeMemory} from '../notify/nudges';
import {Preferences} from '../settings/preferences';
import {useJourney} from './Journey';
import {useLedgerData} from './LedgerContext';
import {useReviewQueue} from './Money';
import {Button} from './kit';
import {Night,useStyles,colors as c,motion,radius,size,type as font} from './theme';

/** Non-alert nudges shown per app session; budget alerts always show. */
const SESSION_LIMIT=3;
const FIRST_DELAY=1200;
const NEXT_DELAY=500;

const LOOK:Record<Nudge['kind'],{label:string;Icon:typeof Tag;tint:string;fg:string}>={
  budget_over:{label:'Budget alert',Icon:TriangleAlert,tint:c.washRed,fg:c.bad},
  budget_near:{label:'Budget warning',Icon:Gauge,tint:c.washAmber,fg:c.amber},
  budget_pace:{label:'Spending pace',Icon:TrendingUp,tint:c.washLime,fg:c.ink},
  review:{label:'Quick review',Icon:Tag,tint:c.ink,fg:c.lime},
};

/**
 * On-screen nudge, one at a time above the tab bar. Rules live in notify/nudges.ts.
 * Dismissed and snoozed keys persist per profile; the web preview keeps them in memory.
 */
export function NudgeBanner({version,bottom,onPlan,paused,openPlan}:{/** Changes when a Home Screen card was answered, so its choice applies here too. */version?:number;bottom:number;onPlan:boolean;paused:boolean;openPlan:()=>void}){
  const {rows,links,session,refreshing}=useLedgerData();
  const {profile}=useJourney();
  const review=useReviewQueue();
  const {height}=useWindowDimensions();
  const dark=useContext(Night);
  const s=useStyles();
  const [expanded,expand]=useState(false);
  const [reduce,setReduce]=useState(true);
  useEffect(()=>{
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    const sub=AccessibilityInfo.addEventListener('reduceMotionChanged',setReduce);
    return ()=>sub.remove();
  },[]);
  const [memory,setMemory]=useState<NudgeMemory|null>(session?null:{});
  const [now,setNow]=useState(Date.now);
  const today=lagosDate();
  const [current,setCurrent]=useState<Nudge|null>(null);
  const shown=useRef(new Set<string>());
  const handled=useRef(0);
  const prefs=useMemo(()=>session?new Preferences(session.db):null,[session]);
  const slide=useRef(new Animated.Value(0)).current;

  useEffect(()=>{
    if(!prefs||!session)return;
    let active=true;
    void prefs.get<NudgeMemory>(session.profileId,NUDGE_MEMORY_KEY,{}).then(v=>{if(active)setMemory(v)}).catch(()=>{if(active)setMemory({})});
    return ()=>{active=false};
  },[prefs,session,version]);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return ()=>clearInterval(timer)},[]);

  const queue=useMemo(()=>memory?visibleNudges(planNudges({rows,links,plans:profile.plans,today}),memory,now):[],[rows,links,profile.plans,today,memory,now]);
  const candidates=queue.filter(n=>n.tone==='alert'||shown.current.has(n.key)||handled.current<SESSION_LIMIT);

  // Keep the shown nudge fresh (amounts change after a sync), drop it once resolved, else pick the next.
  useEffect(()=>{
    if(paused||refreshing){if(current)setCurrent(null);return}
    const same=current&&candidates.find(n=>n.key===current.key);
    if(same){if(same!==current)setCurrent(same);return}
    if(current){setCurrent(null);return}
    const next=candidates[0];
    if(!next)return;
    const timer=setTimeout(()=>{
      shown.current.add(next.key);
      setCurrent(next);
      AccessibilityInfo.announceForAccessibility?.(next.title);
    },handled.current||shown.current.size?NEXT_DELAY:FIRST_DELAY);
    return ()=>clearTimeout(timer);
  },[queue,paused,refreshing,current]);

  useEffect(()=>{
    expand(false);
    if(reduce){slide.setValue(1);return}
    slide.setValue(0);
    if(current)Animated.timing(slide,{toValue:1,duration:motion.sheet,useNativeDriver:Platform.OS!=='web'}).start();
  },[current?.key,reduce]);

  const payments=useMemo(()=>{
    if(!expanded||!current?.budget)return [];
    const ids=new Set(current.budget.ids);
    return rows.filter(r=>ids.has(r.id)&&r.direction==='debit').sort((a,b)=>b.amountKobo-a.amountKobo).slice(0,3);
  },[expanded,current,rows]);
  if(!current||paused||refreshing)return null;
  function hide(how:'dismiss'|'snooze'){
    const nudge=current!;
    handled.current++;
    setCurrent(null);
    setMemory(old=>{
      const next=hideNudge(old??{},nudge,how);
      if(prefs&&session){
        void prefs.set(session.profileId,NUDGE_MEMORY_KEY,next).catch(()=>{});
        void session.notifications.inbox.markReadByKey(session.profileId,nudge.key).catch(()=>{});
      }
      return next;
    });
  }
  function act(){
    const nudge=current!;
    hide('dismiss');
    if(nudge.action.target==='plan')openPlan();
    else review.open(nudge.action.transactionId);
  }
  const look=LOOK[current.kind];
  const more=candidates.length-1;
  const b=current.budget;
  const cash=(k:number)=>formatMoney(k,'NGN');
  const title=b&&b.spent>=b.limit
    ? b.spent===b.limit ? current.title : cash(b.spent-b.limit)+' over on '+b.name
    : current.title;
  const body=b&&b.spent>=b.limit
    ? cash(b.spent)+' spent of '+cash(b.limit)+'. Plan ends '+formatDate(current.until)+'.'
    : current.body;
  const accent=current.kind==='budget_over'?s.error.color:current.kind==='budget_near'?s.warning.color:s.eyebrow.color;
  return <Animated.View pointerEvents="box-none" style={{position:'absolute',left:12,right:12,bottom:bottom+6,alignItems:'center',
    opacity:slide,transform:[{translateY:slide.interpolate({inputRange:[0,1],outputRange:[24,0]})}]}}>
    <View style={[s.card,{width:'100%',maxWidth:460,maxHeight:Math.max(120,(height-bottom)*.72),padding:0,
      boxShadow:'0 6px 24px rgba(12,35,26,0.19)',elevation:9}]}>
      <ScrollView keyboardShouldPersistTaps="handled" style={{borderRadius:radius.card,overflow:'hidden'}} contentContainerStyle={{padding:16,gap:10}}>
        <View pointerEvents="none" style={{position:'absolute',right:0,top:0}}>
          <Svg width={142} height={64} viewBox="0 0 142 64">
            <Circle cx={61} cy={28} r={17} fill={c.lime}/>
            <Path d="M0 54Q40 15 93 37L142 22V54Z" fill={dark?c.nightLine:c.hillMiddle}/>
            <Path d="M0 54Q40 55 77 38Q112 22 142 42V54Z" fill={dark?c.nightField:c.hillNear}/>
            <Path d="M78 40l6-19 6 19zM89 40l4-12 4 12z" fill={dark?c.mist:c.ink}/>
          </Svg>
        </View>
        <View style={{flexDirection:'row',alignItems:'center',gap:10}}>
          <View style={{width:size.avatar,height:size.avatar,borderRadius:radius.pill,backgroundColor:look.tint,alignItems:'center',justifyContent:'center'}}>
            <look.Icon size={21} color={look.fg}/>
          </View>
          <View style={{flex:1,marginRight:80}}>
            <Text style={[s.eyebrow,{color:accent}]}>{look.label}</Text>
            {more>0&&<Text style={[font.meta,{color:s.body.color}]}>{more} more</Text>}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Dismiss reminder" onPress={()=>hide('dismiss')}
            style={{width:size.touch,height:size.touch,marginRight:-10,marginTop:-8,alignItems:'center',justifyContent:'center'}}>
            <X size={20} color={s.heading.color}/>
          </Pressable>
        </View>
        <View accessibilityLiveRegion="polite" style={{gap:4}}>
          <Text style={[font.headline,{color:s.heading.color}]}>{title}</Text>
          <Text style={s.body}>{body}</Text>
        </View>
        {b&&<View style={{height:7,borderRadius:radius.pill,backgroundColor:dark?c.nightField:c.mist}}>
          <View style={{height:7,borderRadius:radius.pill,width:`${Math.min(100,100*b.spent/b.limit)}%`,backgroundColor:current.kind==='budget_pace'?c.lime:accent}}/>
        </View>}
        {expanded&&b&&<View style={{gap:8}}>
          <Text style={s.eyebrow}>Largest payments before refunds</Text>
          {payments.map(r=><View key={r.id} style={[s.row,{flexWrap:'wrap',gap:4}]}>
            <View style={{flexGrow:1,flexBasis:122}}>
              <Text style={s.label}>{r.narration||b.name}</Text>
              <Text style={[font.meta,{color:s.body.color}]}>{formatDate(r.date)}</Text>
            </View>
            <Text style={s.label}>{cash(r.amountKobo)}</Text>
          </View>)}
        </View>}
        <View style={{flexDirection:'row',gap:6,flexWrap:'wrap',alignItems:'center'}}>
          <Button variant="ghost" label={expanded?'Back':'Later'} accessibilityHint={expanded?'Return to reminder':'Remind me in three hours'} onPress={()=>expanded?expand(false):hide('snooze')}/>
          <Button style={{flexGrow:1}} label={!b?current.action.label:!expanded?'See top payments':onPlan?'Done':'View plan'}
            onPress={()=>b&&!expanded?expand(true):b&&onPlan?hide('dismiss'):act()}/>
        </View>
      </ScrollView>
    </View>
  </Animated.View>;
}
