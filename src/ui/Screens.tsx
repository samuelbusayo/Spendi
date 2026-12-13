import {HomeExtras} from './Insights';
import {useJourney} from './Journey';
import Bell from 'lucide-react-native/icons/bell';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import Search from 'lucide-react-native/icons/search';
import Sparkles from 'lucide-react-native/icons/sparkles';
import House from 'lucide-react-native/icons/house';
import ArrowLeftRight from 'lucide-react-native/icons/arrow-left-right';
import Target from 'lucide-react-native/icons/target';
import Settings from 'lucide-react-native/icons/settings';
﻿import { useContext,useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import type { TransactionRecord as Row } from '../domain/types';
import { lagosDate } from '../domain/validation';
import { useLedgerData } from './LedgerContext';
import { ReviewButton, amount, eligible, useReviewEdit } from './Money';
import {Night,nightCanvas,colors as c} from './theme';

type Period = 'today' | 'week' | 'month';
type TabRoutes = { Home: undefined; Transactions: undefined; Plan: undefined; 'Insights': undefined; Settings: undefined };

const naira = (kobo: number | bigint) => amount(kobo, 'NGN');
const CATEGORY_COLORS = ['#3FCB55', '#7A86E0', '#F2D43D', '#F49AC1', '#C9CFC9', '#62B6CB'];
const ICONS: Record<string, string> = { Food: '🍴', Transport: '🚌', Data: '📶', Rent: '🏠', Shopping: '🛍', Bills: '💡', Salary: '💼', Income: '💼' };
const iconFor = (r: Row) => r.direction === 'credit' ? '💼' : ICONS[r.category ?? ''] ?? (r.narration ? '•' : '?');

/** Earned and spent over the same Lagos week or month. Naira only; other currencies stay out. */
export function usePeriodSummary(period: Period) {
  const { rows } = useLedgerData();
  const today = lagosDate();
  return useMemo(() => {
    const start = new Date(today + 'T00:00:00Z');
    if(period!=='today')start.setUTCDate(period === 'week' ? start.getUTCDate() - (start.getUTCDay() + 6) % 7 : 1);
    const from = start.toISOString().slice(0, 10);
    const inPeriod = rows.filter(r => r.currency === 'NGN' && r.status === 'posted' && r.date >= from && r.date <= today);
    let earned = 0n, spent = 0n;
    const byCategory = new Map<string, bigint>();
    for (const r of inPeriod) {
      if (r.direction === 'credit' && r.purpose === 'income') earned += BigInt(r.amountKobo);
      if (r.direction === 'debit' && (r.purpose === 'expense' || r.purpose === 'fee')) {
        spent += BigInt(r.amountKobo);
        const key = r.purpose === 'fee' ? 'Fees' : r.category ?? 'Uncategorised';
        byCategory.set(key, (byCategory.get(key) ?? 0n) + BigInt(r.amountKobo));
      }
    }
    const categories = [...byCategory].sort((x, y) => (y[1] > x[1] ? 1 : -1))
      .map(([name, total], i) => ({ name, total, share: spent ? Number(total * 1000n / spent) / 10 : 0, color: CATEGORY_COLORS[i % CATEGORY_COLORS.length]! }));
    const unresolved = inPeriod.filter(canResolve).length;
    return { rows: inPeriod, earned, spent, categories, unresolved, label: period==='today'?'today':period === 'week' ? 'this week' : 'this month' };
  }, [rows, period, today]);
}

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Lagos' }).format(new Date()));
  return hour < 12 ? 'Good morning,' : hour < 17 ? 'Good afternoon,' : 'Good evening,';
}

function PeriodToggle({ period, setPeriod }: { period: Period; setPeriod: (p: Period) => void }) {
  return <View accessibilityRole="radiogroup" style={st.toggle}>
    {(['today', 'week', 'month'] as const).map(p => <Pressable key={p} accessibilityRole="radio" accessibilityState={{ selected: period === p }} onPress={() => setPeriod(p)}
      style={[st.toggleItem, period === p && { backgroundColor: c.ink }]}>
      <Text style={[st.toggleText, period === p && { color: c.paper }]}>{p==='today'?'Today':'This '+p}</Text>
    </Pressable>)}
  </View>;
}

/* ---------------- Home ---------------- */

/** Auto-advancing card stack of highlights computed from the user's own tracked activity. */
function Highlights({ period }: { period: Period }) {
  const sum = usePeriodSummary(period);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [hidden, setHidden] = useState(false);
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const top = sum.categories[0];
  const net = sum.earned - sum.spent;
  const slides: { key: string; eyebrow: string; body: ReactNode }[] = [
    { key: 'flow', eyebrow: `Your money ${sum.label}`, body: <>
      <Text style={st.hlSmall}>You earned</Text>
      <Text style={st.hlBig} numberOfLines={1} adjustsFontSizeToFit>{hidden ? '₦ • • • • •' : naira(sum.earned)}</Text>
      <View style={st.hlPill}><Text style={st.hlPillText} numberOfLines={1}>↓ You spent {hidden ? '₦ • • •' : naira(sum.spent)}</Text></View>
    </> },
    { key: 'top', eyebrow: 'Where it went', body: top ? <>
      <Text style={st.hlSmall}>Most of your spending went to</Text>
      <Text style={st.hlBig} numberOfLines={1} adjustsFontSizeToFit>{top.name}</Text>
      <View style={st.hlBar}>{sum.categories.map(cat => <View key={cat.name} style={{ flex: Math.max(cat.share, 1), backgroundColor: cat.color }} />)}</View>
      <Text style={st.hlSmall}>{top.share}% of spending · {hidden ? '₦ • • •' : naira(top.total)}</Text>
    </> : <><Text style={st.hlBig}>No spending yet</Text><Text style={st.hlSmall}>Categorised expenses will show up here.</Text></> },
    { key: 'net', eyebrow: 'Earned minus spent', body: <>
      <Text style={st.hlSmall}>{net >= 0n ? 'You spent less than you earned by' : 'You spent more than you earned by'}</Text>
      <Text style={st.hlBig} numberOfLines={1} adjustsFontSizeToFit>{hidden ? '₦ • • • • •' : naira(net < 0n ? -net : net)}</Text>
      <Text style={st.hlSmall}>Based on {sum.rows.length} tracked transaction{sum.rows.length === 1 ? '' : 's'}. Spendi never holds your money.</Text>
    </> },
  ];
  if (sum.unresolved) slides.push({ key: 'review', eyebrow: 'Finish your story', body: <>
    <Text style={st.hlBig}>{sum.unresolved} to label</Text>
    <Text style={st.hlSmall}>Some transactions came without a clear description, so they are not in your totals yet.</Text>
  </> });

  useEffect(() => { setIndex(0); scroller.current?.scrollTo({ x: 0, animated: false }); }, [period]);
  useEffect(() => {
    if (!width) return;
    const timer = setInterval(() => setIndex(i => {
      const next = (i + 1) % slides.length;
      scroller.current?.scrollTo({ x: next * width, animated: true });
      return next;
    }), 4500);
    return () => clearInterval(timer);
  }, [width, slides.length]);

  return <View style={st.hlCard} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    <View pointerEvents="none" style={st.hlSwoosh} />
    <View pointerEvents="none" style={st.hlSwoosh2} />
    <Pressable accessibilityRole="button" accessibilityLabel={hidden ? 'Show amounts' : 'Hide amounts'} onPress={() => setHidden(!hidden)} style={st.eye}>
      <Text style={{ color: c.paper, fontSize: 15 }}>{hidden ? '◡' : '◉'}</Text>
    </Pressable>
    <ScrollView ref={scroller} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={32}
      onMomentumScrollEnd={e => width && setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}>
      {slides.map(slide => <View key={slide.key} accessible style={{ width: width || 1, padding: 22, paddingRight: 64, gap: 8, minHeight: 186 }}>
        <Text style={st.hlEyebrow}>{slide.eyebrow}</Text>
        {slide.body}
      </View>)}
    </ScrollView>
    <View style={st.hlDots}>{slides.map((s, i) => <Pressable key={s.key} accessibilityLabel={`Highlight ${i + 1} of ${slides.length}`} hitSlop={8}
      onPress={() => { setIndex(i); scroller.current?.scrollTo({ x: i * width, animated: true }); }}
      style={[st.hlDot, i === index && { width: 20, backgroundColor: c.lime }]} />)}</View>
  </View>;
}

function Insight({ period }: { period: Period }) {
  const sum = usePeriodSummary(period);
  const top = sum.categories[0];
  if (!top || top.name === 'Uncategorised') return null;
  return <View style={st.insight}>
    <View style={st.insightIcon}><Text style={{ fontSize: 18 }}>✦</Text></View>
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={st.insightTitle}>Insight for you</Text>
      <Text style={st.body}>{top.name} took <Text style={{ fontWeight: '800', color: c.ink }}>{top.share}%</Text> of what you spent {sum.label}, about <Text style={{ fontWeight: '800', color: c.ink }}>{naira(top.total)}</Text>.</Text>
    </View>
  </View>;
}

export function TxRow({ r }: { r: Row }) {
  const credit = r.direction === 'credit';
  return <View style={st.tx}>
    <View style={st.txIcon}><Text style={{ fontSize: 17 }}>{iconFor(r)}</Text></View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={1} style={st.txTitle}>{r.narration || 'Needs a description'}</Text>
      <Text numberOfLines={1} style={st.txMeta}>{r.category || (r.purpose ? r.purpose.replace('_', ' ') : 'Unclassified')} · {new Date(r.date.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</Text>
    </View>
    <Text numberOfLines={1} style={[st.txAmount, credit && { color: '#1C8A3A' }]}>{credit ? '+' : r.direction === 'debit' ? '−' : ''}{naira(r.amountKobo)}</Text>
  </View>;
}

export function HomeScreen({ name = 'there' }: { name?: string }) {
  const dark=useContext(Night);
  const preference=useJourney().profile.answers[3];
  const [period, setPeriod] = useState<Period>(preference==='Today'?'today':preference==='This week'?'week':'month');
  const { error } = useLedgerData();
  const {open,unread,profile}=useJourney();
  name=profile.first||name;
  const sum = usePeriodSummary(period);
  const nav = useNavigation<NavigationProp<TabRoutes>>();
  return <SafeAreaView edges={['top']} style={[st.screen,dark&&{backgroundColor:nightCanvas}]}>
    <ScrollView contentContainerStyle={st.content}>
      <View style={st.header}>
        <View style={st.avatar}><Text style={st.avatarText}>{name.slice(0, 1).toUpperCase()}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={[st.body,dark&&{color:c.mist}]}>{greeting()}</Text>
          <Text style={[st.name,dark&&{color:c.paper}]} numberOfLines={1}>{name} 👋</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={'Notifications, '+unread+' unread'} onPress={()=>open('Notifications')} style={st.round}><Bell color={c.ink} size={18}/>{!!unread&&<Text style={{position:'absolute',right:0,top:0,color:c.ink,backgroundColor:c.lime,borderRadius:10,paddingHorizontal:4}}>{unread}</Text>}</Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Add to Spendi" onPress={()=>open('Add to Spendi')} style={st.round}><Text style={st.roundText}>＋</Text></Pressable>
      </View>
      <PeriodToggle period={period} setPeriod={setPeriod} />
      <Highlights period={period} />
      {error && <Text accessibilityRole="alert" style={st.error}>{error}</Text>}
      <ReviewButton />
      <Insight period={period} />
      <HomeExtras/>
      <View style={st.sectionRow}>
        <Text accessibilityRole="header" style={[st.section,dark&&{color:c.paper}]}>Recent activity</Text>
        <Pressable accessibilityRole="link" onPress={() => nav.navigate('Transactions')} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={[st.link,dark&&{color:c.lime}]}>See all</Text></Pressable>
      </View>
      <View style={st.card}>
        {sum.rows.slice(0, 5).map(r => <TxRow key={r.id} r={r} />)}
        {!sum.rows.length && <Text style={[st.body, { padding: 16 }]}>No tracked naira transactions {sum.label} yet.</Text>}
      </View>
    </ScrollView>
  </SafeAreaView>;
}

/* ---------------- Transactions ---------------- */

const canResolve = (r:Row) => r.status === 'posted' && (!r.direction || eligible(r));
function Details({r}:{r:Row}){
  const [expanded,toggle]=useState(false);
  const [note,setNote]=useState(r.narration??'');
  const [choice,select]=useState('');
  const apply=useReviewEdit();
  const [picked,pick]=useState<Row['direction']>(null);
  const [saving,setSaving]=useState(false);
  const direction=r.direction??picked;
  const credit=direction==='credit';
  const options=credit?['Salary','Freelance','Business','Gift','Other income']:['Food','Transport','Data','Rent','Shopping','Bills','Health','Other'];
  return <View>
    <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>toggle(!expanded)} style={{flexDirection:'row',alignItems:'center',paddingRight:12}}>
      <View style={{flex:1}}><TxRow r={r}/></View>
      <Text style={st.txMeta}>{expanded?'Close':'Resolve'}</Text>
      <ChevronDown size={20} color={c.ink} style={{transform:[{rotate:expanded?'180deg':'0deg'}]}}/>
    </Pressable>
    {expanded&&<View style={{padding:16,gap:12,backgroundColor:'#F3F7EF'}}>
      <Text style={st.txTitle}>{naira(r.amountKobo)} · {direction?(credit?'Money in':'Money out'):'Choose direction'}</Text>
      {!r.direction&&<View style={ui.wrap}>{(['credit','debit'] as const).map(d=>
        <Choice key={d} label={d==='credit'?'Money in':'Money out'} active={direction===d}
          press={()=>{if(direction!==d){pick(d);select('')}}}/>)}</View>}
      <Text style={st.body}>{r.accountName} · {r.date} · {r.status}</Text>
      {r.reference&&<Text style={st.body}>{r.reference}</Text>}
      <TextInput accessibilityLabel="Description" placeholder="What was this for?" value={note} onChangeText={setNote} style={st.search}/>
      {direction&&<>
      <Text style={st.txTitle}>Choose a category</Text>
      <View style={ui.wrap}>{[...options,'Own transfer','Savings','Loan'].map(x=><Choice key={x} label={x} active={choice===x} press={()=>select(x)}/>)}</View>
      <Pressable accessibilityRole="button" disabled={!choice||saving} style={[ui.action,(!choice||saving)&&{opacity:0.45}]} onPress={async()=>{
        const purpose=choice==='Own transfer'?'own_transfer':choice==='Savings'?'savings':choice==='Loan'?'loan':credit?'income':'expense';
        setSaving(true);
        const saved=await apply({...r,direction,narration:note.trim()||choice,purpose,category:choice,needsReview:0});
        setSaving(false);
        if(saved)toggle(false);
      }}><Text style={st.txTitle}>{saving?'Saving…':'Apply category'}</Text></Pressable></>}
    </View>}
  </View>;
}
function Choice({label,active,press}:{label:string;active:boolean;press:()=>void}){
  return <Pressable accessibilityRole="button" accessibilityState={{selected:active}} onPress={press} style={[ui.choice,active&&{backgroundColor:c.ink,borderColor:c.ink}]}>
    <Text style={[st.pillText,active&&{color:c.paper}]}>{label}</Text>
  </Pressable>;
}
const ui=StyleSheet.create({
  wrap:{flexDirection:'row',flexWrap:'wrap',gap:7},
  choice:{minHeight:48,justifyContent:'center',paddingHorizontal:12,borderRadius:22,backgroundColor:c.paper,borderWidth:1,borderColor:'#DDE6DD'},
  action:{minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:24,backgroundColor:c.lime},
  panel:{padding:18,gap:14},
  kicker:{color:'#486454',fontSize:11,fontWeight:'800',letterSpacing:1.4,textTransform:'uppercase'},
});
function Breakdown({sum}:{sum:ReturnType<typeof usePeriodSummary>}){
  return <View style={[st.card,ui.panel]}>
    <Text style={st.section}>Spending by category</Text>
    {!sum.categories.length&&<Text style={st.body}>No spending recorded {sum.label}.</Text>}
    {sum.categories.map(cat=><View key={cat.name} style={{gap:7}}>
      <View style={st.sectionRow}><Text style={st.txTitle}>{cat.name}</Text><Text style={st.body}>{naira(cat.total)} · {cat.share}%</Text></View>
      <View style={{backgroundColor:'#EDF2EC',height:8,borderRadius:5}}><View style={{height:8,width:`${cat.share}%`,borderRadius:5,backgroundColor:cat.color}}/></View>
    </View>)}
  </View>;
}
export function TransactionsScreen(){
  const [period,setPeriod]=useState<Period>('month');
  const [filter,setFilter]=useState('All');
  const [query,setQuery]=useState('');
  const sum=usePeriodSummary(period);
  const list=sum.rows.filter(r=>{
    const match=filter==='All'||(filter==='Unresolved'?canResolve(r):filter==='Income'?r.purpose==='income':r.purpose==='expense'||r.purpose==='fee');
    return match&&[r.narration,r.category,r.accountName,r.reference].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  });
  return <ScrollView style={st.screen} contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
    <Text style={st.pageTitle}>Transactions</Text>
    <PeriodToggle period={period} setPeriod={setPeriod}/>
    <View style={ui.wrap}>{['All','Income','Expenditure','Unresolved'].map(label=><Choice key={label} label={label==='Unresolved'?label+' ('+sum.unresolved+')':label} active={filter===label} press={()=>setFilter(label)}/>)}</View>
    {filter!=='Unresolved'&&<View style={[st.card,ui.panel,{flexDirection:'row',flexWrap:'wrap',backgroundColor:c.ink}]}>
      {(['in','out'] as const).map(dir=>filter==='All'||filter===(dir==='in'?'Income':'Expenditure')?<View key={dir} style={{flexGrow:1,gap:5}}>
        <Text style={st.hlSmall}>Total {dir}</Text><Text style={[st.total,{color:dir==='in'?c.lime:c.paper}]}>{naira(dir==='in'?sum.earned:sum.spent)}</Text>
      </View>:null)}
    </View>}
    {filter==='Unresolved'&&<Text style={st.body}>Open a transaction to add a description and choose its category.</Text>}
    <View style={st.search}><Search size={18} color={c.muted}/><TextInput accessibilityLabel="Search transactions" placeholder="Search transactions" value={query} onChangeText={setQuery} style={{flex:1,minWidth:0,minHeight:48,color:c.ink}}/></View>
    <View style={st.card}>{list.map(r=>canResolve(r)?<Details key={r.id} r={r}/>:<TxRow key={r.id} r={r}/>)}
      {!list.length&&<Text style={[st.body,{padding:20}]}>{filter==='Unresolved'&&!query?'You’re all caught up.':'No matching transactions.'}</Text>}
    </View>
    {(filter==='All'||filter==='Expenditure')&&<Breakdown sum={sum}/>}
  </ScrollView>;
}
/* ---------------- Plan ---------------- */

export interface GoalView { id: string; name: string; icon: string; savedKobo: number; targetKobo: number }

export function PlanScreen({ goals, onCreate }: { goals: GoalView[]; onCreate: () => void }) {
  return <SafeAreaView edges={['top']} style={st.screen}>
    <ScrollView contentContainerStyle={st.content}>
      <Text accessibilityRole="header" style={st.pageTitle}>Plan</Text>
      <Text style={st.hero}>Make room for more.</Text>
      <Text style={st.body}>Set goals, track progress and build better money habits. Spendi tracks your plan; your money stays in your own bank.</Text>
      {goals.map(g => {
        const pct = Math.min(100, Math.round(100 * g.savedKobo / g.targetKobo));
        return <View key={g.id} style={[st.card, { padding: 18, gap: 12 }]}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <View style={[st.txIcon, { backgroundColor: '#F1F9C6' }]}><Text style={{ fontSize: 18 }}>{g.icon}</Text></View>
            <View style={{ flex: 1 }}><Text style={st.name}>{g.name}</Text><Text style={st.body}>{naira(g.savedKobo)} of {naira(g.targetKobo)}</Text></View>
          </View>
          <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }} style={st.progress}><View style={[st.progressFill, { width: `${pct}%` }]} /></View>
          <View style={st.sectionRow}><Text style={st.body}>{naira(Math.max(0, g.targetKobo - g.savedKobo))} to go</Text><View style={st.badge}><Text style={st.badgeText}>{pct}%</Text></View></View>
        </View>;
      })}
      {!goals.length && <View style={[st.card, { padding: 18 }]}><Text style={st.body}>No goals yet. Create one to start planning.</Text></View>}
      <Pressable accessibilityRole="button" onPress={onCreate} style={st.ghostCta}><Text style={st.ghostCtaText}>＋  Create a new goal</Text></Pressable>
    </ScrollView>
  </SafeAreaView>;
}

/* ---------------- Offline questions ---------------- */


type Topic = 'spending' | 'income' | 'largest' | 'review' | 'category' | 'help';
type Reply = {
  text: string;
  topic: Topic;
  period: Period;
  category?: string;
  lines?: { label: string; value: string; share?: number }[];
  prompts: string[];
};

function answer(question: string, period: Period, sum: ReturnType<typeof usePeriodSummary>, last?: Reply): Reply {
  const q = question.toLowerCase();
  const top = sum.categories[0];
  const expenses = sum.rows.filter(r => r.direction === 'debit' && (r.purpose === 'expense' || r.purpose === 'fee'));
  const payments = (rows: Row[]) => rows.map(r => ({
    label: r.narration || r.category || 'No description', value: naira(r.amountKobo)
  }));
  const category = [...new Set([...sum.categories.map(x => x.name), ...Object.keys(ICONS).filter(x => !['Salary','Income'].includes(x))])]
    .find(name => q.includes(name.toLowerCase()));
  const follow = /why|explain|show me|which payments|break that|details|tell me more/.test(q);
  const topic: Topic = /last month|yesterday|last week|last year/.test(q) ? 'help'
    : category ? 'category'
    : /review|unresolved|missing|uncategor/.test(q) ? 'review'
    : /largest|biggest|most expensive/.test(q) ? 'largest'
    : /income|earned|earnings|left|net|salary|saved|make/.test(q) ? 'income'
    : /where|spent|spending|expenses|breakdown|money go/.test(q) ? 'spending'
    : follow && last?.topic === 'spending' ? 'category'
    : follow || /today|week|month/.test(q) ? last?.topic ?? 'spending' : 'help';
  const base = {topic, period, prompts:['Where did my money go?', 'What’s left of my income?']};
  if (topic === 'category') {
    const name = category ?? last?.category ?? top?.name;
    const cat = sum.categories.find(x => x.name === name);
    const entries = expenses.filter(r => (r.purpose === 'fee' ? 'Fees' : r.category ?? 'Uncategorised') === name);
    return {...base, category:name, text:cat
      ? `You spent ${naira(cat.total)} on ${name} ${sum.label}. That’s ${cat.share}% of your recorded spending. Here’s what made up that amount.`
      : `I found no ${name ?? 'categorised'} spending ${sum.label}.`, lines:payments(entries)};
  }
  if (topic === 'income') {
    const net = sum.earned - sum.spent;
    const max = sum.earned > sum.spent ? sum.earned : sum.spent;
    return {...base, text:`You earned ${naira(sum.earned)} and spent ${naira(sum.spent)} ${sum.label}. ${net < 0n ? 'Spending exceeded income by '+naira(-net)+'.' : 'That leaves '+naira(net)+' of your recorded income.'}`,
      lines: follow || /source|salary/.test(q) ? payments(sum.rows.filter(r=>r.purpose==='income' && r.direction==='credit'))
        : [sum.earned,sum.spent].map((n,i)=>({label:i?'Spent':'Earned',value:naira(n),share:max?Number(n*1000n/max)/10:0})),
      prompts:['Show me my income sources','Where did my money go?']};
  }
  if (topic === 'largest') {
    const peak = expenses.sort((a,b)=>b.amountKobo-a.amountKobo)[0];
    return {...base,text:peak ? `Your biggest payment ${sum.label} was ${naira(peak.amountKobo)} for ${peak.narration || peak.category || 'an unlabelled expense'} on ${peak.date}. It accounted for ${Number(BigInt(peak.amountKobo)*1000n/sum.spent)/10}% of your spending.` : 'No expenses recorded '+sum.label+'.'};
  }
  if (topic === 'review') return {...base,text:sum.unresolved
    ? `${sum.unresolved} ${sum.unresolved===1?'transaction needs':'transactions need'} a label ${sum.label}. Open Activity and choose Unresolved to classify them.`
    : 'You’re all caught up '+sum.label+'.',lines:payments(sum.rows.filter(eligible))};
  if (topic === 'spending') return {...base,category:top?.name,
    text:top ? `You spent ${naira(sum.spent)} ${sum.label}. ${top.name} was your biggest category at ${naira(top.total)}, or ${top.share}% of the total.` : 'I found no spending '+sum.label+'.',
    lines:sum.categories.map(x=>({label:x.name,value:naira(x.total),share:x.share})),
    prompts:top?['Show me the '+top.name+' payments','What was my biggest purchase?']:['What needs review?']};
  return {...base,text:'I can explain income, spending and unlabelled payments for today, this week or this month. Which would you like to explore?'};
}

export function ChatScreen(){
  const summaries = {today:usePeriodSummary('today'),week:usePeriodSummary('week'),month:usePeriodSummary('month')};
  const [messages,setMessages]=useState<{question:string;reply:Reply}[]>([]);
  const [draft,setDraft]=useState('');
  const scroll=useRef<React.ElementRef<typeof ScrollView>>(null);
  const last=messages[messages.length-1]?.reply;
  function send(input:string){
    const question=input.trim();
    if(!question)return;
    const period=/today/i.test(question)?'today':/week/i.test(question)?'week':/month/i.test(question)?'month':last?.period??'month';
    setMessages(old=>[...old,{question,reply:answer(question,period,summaries[period],last)}]);
    setDraft('');
  }
  const prompts=last?.prompts??['Where did my money go this month?','What’s left of my income?','What needs review?'];
  return <View style={st.screen}>
    <View style={[st.header,chat.header]}>
      <View style={[st.avatar,{backgroundColor:c.lime}]}><Sparkles size={22} color={c.ink}/></View>
      <View style={{flex:1}}><Text style={st.name}>Spendi AI</Text><Text style={st.txMeta}>Money assistant</Text></View>
      {!!messages.length&&<Pressable accessibilityRole="button" style={ui.choice} onPress={()=>{setMessages([]);setDraft('');}}><Text style={st.pillText}>New chat</Text></Pressable>}
    </View>
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[st.content,{paddingBottom:16}]}
      onContentSizeChange={()=>scroll.current?.scrollToEnd({animated:false})}>
      <View style={[st.bubble,st.theirs,{gap:8}]}>
        <Text style={chat.sender}>Spendi AI</Text>
        <Text style={chat.copy}>Hi! What would you like to know about your money?</Text>
        <Text style={chat.copy}>I can break down your spending, explain a payment or show how much of your income is left.</Text>
      </View>
      {messages.map(({question,reply},i)=><View key={i} style={{gap:14}}>
        <View style={[st.bubble,st.mine]}><Text style={[chat.copy,{color:c.paper}]}>{question}</Text></View>
        <View accessibilityLiveRegion="polite" style={[st.bubble,st.theirs,{gap:10,maxWidth:'94%'}]}>
          <Text style={chat.sender}>Spendi AI</Text>
          <Text style={chat.copy}>{reply.text}</Text>
          {reply.lines?.map(({label,value,share},j)=><View key={j} style={{gap:6}}>
            <View style={st.sectionRow}><Text style={[st.body,{flex:1}]}>{label}</Text><Text style={st.pillText}>{value}</Text></View>
            {share!==undefined&&<View style={{height:7,borderRadius:8,backgroundColor:'#EAF0E8'}}>
              <View style={{height:7,borderRadius:8,width:`${share}%`,backgroundColor:j===0?'#277650':'#9ABB53'}}/>
            </View>}
          </View>)}
        </View>
      </View>)}
      <View style={{gap:8,alignItems:'flex-start'}}>
        {prompts.map(q=><Choice key={q} label={q} active={false} press={()=>send(q)}/>)}
      </View>
    </ScrollView>
    <View style={[st.search,chat.composer]}>
      <TextInput accessibilityLabel="Ask Spendi" placeholder="Ask about your money…" value={draft} onChangeText={setDraft} returnKeyType="send" onSubmitEditing={()=>send(draft)} style={{flex:1,minWidth:0,fontSize:15,color:c.ink,minHeight:48}}/>
      <Pressable accessibilityRole="button" accessibilityLabel="Send question" disabled={!draft.trim()} onPress={()=>send(draft)} style={[st.avatar,{backgroundColor:c.lime}]}><ArrowUp size={21} color={c.ink}/></Pressable>
    </View>
  </View>;
}
const chat=StyleSheet.create({
  header:{padding:16,width:'100%',maxWidth:520,alignSelf:'center',borderBottomWidth:1,borderColor:'#E1E8DF'},
  sender:{fontSize:12,color:'#28704A',fontWeight:'800'},
  copy:{fontSize:15,lineHeight:23,color:c.ink},
  composer:{marginBottom:96,width:'92%',maxWidth:484,alignSelf:'center',paddingRight:6,minHeight:56,borderRadius:30},
});

export function SettingsList({name,detail,items}:{name:string;detail:string;items:{icon:string;title:string;body:string;onPress:()=>void;danger?:boolean}[]}){
  const dark=useContext(Night);
  return <SafeAreaView edges={['top']} style={[st.screen,dark&&{backgroundColor:nightCanvas}]}>
    <ScrollView contentContainerStyle={st.content}>
      <Text style={[st.pageTitle,dark&&{color:c.paper}]}>Settings</Text>
      <View style={st.card}><View style={st.profile}>
        <View style={[st.avatar,{width:56,height:56,borderRadius:28}]}><Text style={st.avatarText}>{name.slice(0,1).toUpperCase()}</Text></View>
        <View style={{flex:1}}><Text style={st.name}>{name}</Text><Text style={st.body}>{detail}</Text></View>
      </View></View>
      <View style={st.card}>{items.map(item=><Pressable key={item.title} accessibilityRole="button" onPress={item.onPress} style={st.setting}>
        <View style={st.txIcon}><Text style={{fontSize:17}}>{item.icon}</Text></View>
        <View style={{flex:1}}><Text style={[st.txTitle,item.danger&&st.error]}>{item.title}</Text><Text style={st.body}>{item.body}</Text></View>
        <Text style={{color:c.muted,fontSize:20}}>›</Text>
      </Pressable>)}</View>
    </ScrollView>
  </SafeAreaView>;
}

const TAB_ICONS:Record<string,typeof House>={Home:House,Transactions:ArrowLeftRight,Plan:Target,'Insights':Sparkles,Settings};
export function NavigationBar({state,navigation}:BottomTabBarProps){
  const {width}=useWindowDimensions();
  return <View accessibilityRole="tablist" style={st.nav}>
    {state.routes.map((route,index)=>{
      const focused=state.index===index;
      const Icon=TAB_ICONS[route.name]??House;
      return <Pressable key={route.key} accessibilityRole="tab" accessibilityLabel={route.name} accessibilityState={{selected:focused}} style={st.navItem}
        onPress={()=>{
          const event=navigation.emit({type:'tabPress',target:route.key,canPreventDefault:true});
          if(!focused&&!event.defaultPrevented)navigation.navigate(route.name);
        }}>
        <View style={[st.navIcon,focused&&{backgroundColor:c.lime}]}><Icon size={21} strokeWidth={focused?2.4:1.8} color={focused?c.ink:'#43594D'}/></View>
        <Text numberOfLines={1} style={[st.navLabel,{fontSize:width<360?10:11},focused&&{color:c.ink,fontWeight:'800'}]}>{route.name==='Transactions'?'Activity':route.name}</Text>
      </Pressable>;
    })}
  </View>;
}
const shadow = {
  boxShadow: '0 6px 20px rgba(12,35,26,0.09), 0 1px 3px rgba(12,35,26,0.04)',
  shadowColor: c.ink,
  shadowOpacity: 0.07,
  shadowRadius: 14,
  shadowOffset: {
    width: 0,
    height: 4
  },
  elevation: 2
};
const st = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F6F8F3'
  },
  content: {
    padding: 18,
    gap: 16,
    paddingBottom: 112,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center'
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: c.ink,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarText: {
    color: c.lime,
    fontWeight: '800',
    fontSize: 18
  },
  name: {
    color: c.ink,
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.3
  },
  body: {
    color: c.muted,
    fontSize: 14,
    lineHeight: 20
  },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: c.paper,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow
  },
  roundText: {
    fontSize: 22,
    color: c.ink,
    fontWeight: '700'
  },
  toggle: {
    flexDirection: 'row',
    backgroundColor: '#E8EEE5',
    borderRadius: 30,
    padding: 4,
    alignSelf: 'flex-start'
  },
  toggleItem: {
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: 26,
    justifyContent: 'center'
  },
  toggleText: {
    color: c.ink,
    fontWeight: '700',
    fontSize: 13
  },
  hlCard: {
    backgroundColor: '#0E3B26',
    borderRadius: 26,
    overflow: 'hidden',
    ...shadow
  },
  hlSwoosh: {
    position: 'absolute',
    right: -90,
    bottom: -150,
    width: 300,
    height: 260,
    borderRadius: 150,
    backgroundColor: '#1F7A3A',
    opacity: 0.85
  },
  hlSwoosh2: {
    position: 'absolute',
    right: -130,
    bottom: -190,
    width: 280,
    height: 240,
    borderRadius: 140,
    backgroundColor: c.lime,
    opacity: 0.9
  },
  eye: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 2,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  hlEyebrow: {
    color: '#CFE3D3',
    fontSize: 14,
    fontWeight: '700'
  },
  hlSmall: {
    color: '#D9E8DC',
    fontSize: 13,
    lineHeight: 19
  },
  hlBig: {
    color: c.paper,
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -1.5
  },
  hlPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(230,255,85,0.16)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    maxWidth: '100%'
  },
  hlPillText: {
    color: c.lime,
    fontWeight: '800',
    fontSize: 14
  },
  hlBar: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    marginVertical: 4,
    maxWidth: 260
  },
  hlDots: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 22,
    paddingBottom: 16
  },
  hlDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.35)'
  },
  insight: {
    ...shadow,
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#EEF6E4',
    borderRadius: 22,
    padding: 16,
    alignItems: 'flex-start'
  },
  insightIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: c.paper,
    alignItems: 'center',
    justifyContent: 'center'
  },
  insightTitle: {
    color: c.ink,
    fontWeight: '800',
    fontSize: 14
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  section: {
    color: c.ink,
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.3
  },
  link: {
    color: c.ink,
    fontWeight: '800',
    textDecorationLine: 'underline',
    fontSize: 14
  },
  card: {
    backgroundColor: c.paper,
    borderRadius: 22,
    overflow: 'hidden',
    ...shadow
  },
  tx: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 64,
    borderBottomWidth: 1,
    borderColor: '#EEF1EC'
  },
  txIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#EEF6E4',
    alignItems: 'center',
    justifyContent: 'center'
  },
  txTitle: {
    color: c.ink,
    fontSize: 15,
    fontWeight: '700'
  },
  txMeta: {
    color: c.muted,
    fontSize: 12,
    marginTop: 2,
    textTransform: 'capitalize'
  },
  txAmount: {
    color: c.ink,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.3,
    maxWidth: '40%'
  },
  pageTitle: {
    color: c.ink,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6
  },
  search: {
    minHeight: 48,
    color: c.ink,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: c.paper,
    borderRadius: 24,
    paddingHorizontal: 16,
    ...shadow
  },
  pill: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E1E7DE',
    backgroundColor: c.paper,
    justifyContent: 'center'
  },
  pillText: {
    color: c.ink,
    fontWeight: '700',
    fontSize: 13
  },
  total: {
    color: c.ink,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.8
  },
  catBar: {
    flexDirection: 'row',
    height: 14,
    borderRadius: 7,
    overflow: 'hidden',
    gap: 2
  },
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5
  },
  hero: {
    color: c.ink,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -1.2
  },
  progress: {
    height: 12,
    borderRadius: 6,
    backgroundColor: '#E5F3E8',
    overflow: 'hidden'
  },
  progressFill: {
    height: 12,
    borderRadius: 6,
    backgroundColor: '#7FE04B'
  },
  badge: {
    backgroundColor: '#F1F9C6',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 4
  },
  badgeText: {
    color: c.ink,
    fontWeight: '800'
  },
  ghostCta: {
    minHeight: 54,
    borderRadius: 30,
    backgroundColor: '#E5F3E8',
    alignItems: 'center',
    justifyContent: 'center'
  },
  ghostCtaText: {
    color: c.ink,
    fontWeight: '800',
    fontSize: 15
  },
  bubble: {
    padding: 14,
    borderRadius: 20,
    maxWidth: '86%'
  },
  mine: {
    alignSelf: 'flex-end',
    backgroundColor: c.ink,
    borderBottomRightRadius: 6
  },
  theirs: {
    alignSelf: 'flex-start',
    backgroundColor: c.paper,
    borderBottomLeftRadius: 6,
    ...shadow
  },
  profile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    backgroundColor: '#EEF6E4'
  },
  setting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    minHeight: 68,
    borderBottomWidth: 1,
    borderColor: '#EEF1EC'
  },
  error: {
    color: '#B3261E',
    fontSize: 14
  },
  nav: {
    position: 'absolute',
    bottom: 12,
    width: '94%',
    maxWidth: 490,
    alignSelf: 'center',
    flexDirection: 'row',
    padding: 8,
    borderRadius: 30,
    backgroundColor: 'rgba(254,255,250,0.80)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,.94)',
    boxShadow: '0 6px 26px rgba(12,35,26,.19)',
    backdropFilter: 'blur(20px) saturate(165%)'
  } as any,
  navItem: {
    flex: 1,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3
  },
  navIcon: {
    width: 48,
    height: 30,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center'
  },
  navLabel: {
    color: c.muted,
    fontWeight: '600'
  }
});
