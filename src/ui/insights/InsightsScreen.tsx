import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import Svg, { Circle } from 'react-native-svg';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import HistoryIcon from 'lucide-react-native/icons/history';
import { formatDate, formatMoney } from '../../engine/format';
import { SCOPES } from '../../insights/facts';
import { beatTitle } from '../../insights/guard';
import { previousOf } from '../../insights/store';
import type { BeatId, GistTone, InsightBrief, InsightScope, LifestyleFacts, Mood, Story } from '../../insights/types';
import { Bar, Chips, useJourney } from '../Journey';
import { Button, Sheet, Toggle, palette } from '../kit';
import { colors as c, useStyles } from '../theme';
import { BeatChart, useInk } from './charts';
import { GistChatButton } from './GistChat';
import { useInsights, type Displayed } from './useInsights';

type Routes = { Plan: undefined; Transactions: undefined; Insights: undefined };

const MOODS: Record<Mood, Record<GistTone, string>> = {
  celebrate: { pidgin: '🎉 Correct!', english: '🎉 Nice work' },
  steady: { pidgin: '🙂 Steady', english: '🙂 Steady' },
  warning: { pidgin: '👀 Watch am', english: '👀 Heads up' },
  alarm: { pidgin: '🚨 Wahala dey', english: '🚨 Needs attention' },
};
const SCOPE_LABEL: Record<InsightScope, string> = { week: 'Week', month: 'Month', quarter: '3 months', year: 'Year' };

/** Brief creation time in Lagos (UTC+1, no DST). */
export function when(iso: string): string {
  const lagos = new Date(Date.parse(iso) + 3_600_000).toISOString();
  return `${formatDate(lagos.slice(0, 10))}, ${lagos.slice(11, 16)}`;
}

export function InsightsScreen() {
  const s = useStyles();
  const { profile, save, open, suggest } = useJourney();
  const nav = useNavigation<NavigationProp<Routes>>();
  const [scope, setScope] = useState<InsightScope>('month');
  const [viewing, view] = useState<InsightBrief | null>(null);
  const [more, showMore] = useState(false);
  const insights = useInsights(scope);
  const { facts, displayed, briefs } = insights;
  const story = displayed.story;
  const picked = story.beats.filter(beat => facts.beats.includes(beat.id));
  const rest = facts.beats.filter(id => !picked.some(beat => beat.id === id));
  const top = facts.categories[0];
  const previous = previousOf(briefs, scope, displayed.brief);

  return <SafeAreaView edges={['top']} style={s.screen}>
    <ScrollView contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 190, width: '100%', maxWidth: 520, alignSelf: 'center' }}>
      <View style={{ gap: 2 }}>
        <Text accessibilityRole="header" style={s.title}>Insights</Text>
        <Text style={s.body}>Your money gist · {formatDate(facts.period.from)} – {formatDate(facts.period.to)}</Text>
      </View>
      <Chips values={SCOPES.map(item => item.label)} value={SCOPES.find(item => item.id === scope)!.label} pick={label => setScope(SCOPES.find(item => item.label === label)!.id)} />

      <StoryCard displayed={displayed} tone={insights.tone} busy={insights.busy} useAi={insights.useAi}
        refresh={() => void insights.generate()} setTone={gistTone => { void save({ gistTone }); }} />
      {insights.error && <Text accessibilityRole="alert" style={s.error}>{insights.error}</Text>}

      {facts.personas.length > 0 && <Personas facts={facts} />}

      {picked.map((beat, index) => <BeatCard key={beat.id} index={index + 1} id={beat.id} title={beat.title} caption={beat.caption} facts={facts} />)}
      {rest.length > 0 && (picked.length === 0 || more
        ? rest.map((id, index) => <BeatCard key={id} index={picked.length + index + 1} id={id} title={beatTitle(id)} facts={facts} />)
        : <Button variant="secondary" label={`More charts · ${rest.length}`} onPress={() => showMore(true)} />)}

      {previous && <SinceLast previous={previous} facts={facts} tone={insights.tone} />}
      {story.tips.length > 0 && <Tips story={story} tone={insights.tone} />}

      <AiCard available={insights.aiAvailable} enabled={profile.aiStories} toggle={aiStories => { void save({ aiStories }); }} />

      <View style={s.card}>
        <Text style={s.heading}>What this is based on</Text>
        <Text style={s.body}>{facts.totals.transactions} posted naira {facts.totals.transactions === 1 ? 'transaction' : 'transactions'} over {facts.period.days} {facts.period.days === 1 ? 'day' : 'days'} · {facts.coverage.historyDays} {facts.coverage.historyDays === 1 ? 'day' : 'days'} of history. Gaps in your records can change the story.</Text>
        {facts.coverage.unresolvedCount > 0 && <>
          <Text style={s.warning}>{facts.coverage.unresolvedCount} unresolved {facts.coverage.unresolvedCount === 1 ? 'transaction' : 'transactions'} ({facts.coverage.unresolved.text} out) left out until described.</Text>
          <Button variant="secondary" label="Describe in Activity" onPress={() => nav.navigate('Transactions')} />
        </>}
        {facts.coverage.historyDays < 30 && <>
          <Bar part={facts.coverage.historyDays} total={30} />
          <Text style={s.body}>{facts.coverage.historyDays} of 30 days. A month of history makes trends and comparisons sharper.</Text>
          <Button variant="secondary" label="Import a statement" onPress={() => open('Import statement')} />
        </>}
        <Button variant="secondary" label="See spending trends" onPress={() => open('Spending trends')} />
        {top && <Button label={`Set a ${top.name} budget`} onPress={() => { suggest(top.name); nav.navigate('Plan'); }} />}
      </View>

      <GistHistory briefs={briefs} view={view} />
    </ScrollView>

    <GistChatButton facts={facts} story={story} history={insights.history} tone={insights.tone} useAi={insights.useAi} />
    {viewing && <BriefSheet brief={viewing} close={() => view(null)} />}
  </SafeAreaView>;
}

function Arcs() {
  return <View pointerEvents="none" style={{ position: 'absolute', right: -60, top: -70 }} importantForAccessibility="no-hide-descendants">
    <Svg width={220} height={220} viewBox="0 0 220 220">
      {[50, 75, 100].map((r, i) => <Circle key={r} cx={110} cy={110} r={r} stroke={c.lime} strokeOpacity={0.22 - i * 0.05} strokeWidth={2} fill="none" />)}
    </Svg>
  </View>;
}

function StoryCard({ displayed, tone, busy, useAi, refresh, setTone }: { displayed: Displayed; tone: GistTone; busy: boolean; useAi: boolean; refresh: () => void; setTone: (tone: GistTone) => void }) {
  const { story, source, model, brief, stale, note } = displayed;
  return <View style={{ backgroundColor: c.ink, borderRadius: 28, padding: 22, gap: 14, overflow: 'hidden', borderWidth: 1, borderColor: '#1E3D2F' }}>
    <Arcs />
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      <View style={{ backgroundColor: c.lime, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
        <Text style={{ color: c.ink, fontWeight: '800', fontSize: 13 }}>{MOODS[story.mood][tone]}</Text>
      </View>
      <View style={{ borderColor: '#4C6A5B', borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
        <Text style={{ color: c.mist, fontWeight: '700', fontSize: 12 }}>{source === 'ai' ? '✦ AI gist' : 'Offline gist'}</Text>
      </View>
    </View>
    <Text accessibilityRole="header" style={{ color: c.lime, fontSize: 28, lineHeight: 33, fontWeight: '800', letterSpacing: -0.9 }}>{story.headline}</Text>
    {story.paragraphs.map((paragraph, index) => <Text key={index} style={{ color: c.paper, fontSize: 16, lineHeight: 24 }}>{paragraph}</Text>)}
    {stale && <Text style={{ color: '#FFD18B', fontSize: 13.5 }}>New activity since this gist. Refresh for the latest story; charts below are already up to date.</Text>}
    {note && <Text style={{ color: c.mist, fontSize: 12.5, opacity: 0.85 }}>{note}</Text>}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel={useAi ? 'Get a fresh AI gist' : 'Refresh gist'} accessibilityState={{ busy }} disabled={busy} onPress={refresh}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 18, borderRadius: 24, backgroundColor: c.lime, opacity: pressed || busy ? 0.8 : 1 })}>
        {busy ? <ActivityIndicator color={c.ink} size="small" /> : <RefreshCw size={18} color={c.ink} strokeWidth={2.4} />}
        <Text style={{ color: c.ink, fontWeight: '800', fontSize: 15 }}>{busy ? (tone === 'pidgin' ? 'Gist dey cook…' : 'Writing…') : 'Fresh gist'}</Text>
      </Pressable>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', borderRadius: 24, borderWidth: 1, borderColor: '#4C6A5B', padding: 3 }}>
        {(['pidgin', 'english'] as const).map(option => <Pressable key={option} accessibilityRole="radio" accessibilityState={{ checked: tone === option }} onPress={() => setTone(option)}
          style={{ minHeight: 42, minWidth: 74, paddingHorizontal: 12, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: tone === option ? c.mist : 'transparent' }}>
          <Text style={{ color: tone === option ? c.ink : c.mist, fontWeight: '700', fontSize: 13.5 }}>{option === 'pidgin' ? 'Pidgin' : 'English'}</Text>
        </Pressable>)}
      </View>
    </View>
    <Text style={{ color: c.mist, fontSize: 12, opacity: 0.75 }}>{brief ? `Saved ${when(brief.createdAt)}${model ? ` · ${model}` : ''}` : 'Preview · saved when your records load'}</Text>
  </View>;
}

function Personas({ facts }: { facts: LifestyleFacts }) {
  const { ink, muted, surface } = useInk();
  return <View style={{ gap: 10 }}>
    <Text style={{ fontSize: 12, fontWeight: '700', letterSpacing: 1.4, color: muted, marginLeft: 4 }}>YOUR MONEY PERSONALITY</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 8 }}>
      {facts.personas.map((persona, index) => <View key={persona.id} style={{ width: 200, padding: 16, gap: 6, borderRadius: 20, backgroundColor: index === 0 ? c.lime : surface, borderWidth: 1, borderColor: index === 0 ? c.ink : c.line }}>
        <Text style={{ color: index === 0 ? c.ink : ink, fontWeight: '800', fontSize: 16.5, letterSpacing: -0.3 }}>{persona.title}</Text>
        <Text style={{ color: index === 0 ? c.ink : muted, fontSize: 13.5, lineHeight: 19 }}>{persona.detail}</Text>
      </View>)}
    </ScrollView>
  </View>;
}

function BeatCard({ index, id, title, caption, facts }: { index: number; id: BeatId; title: string; caption?: string; facts: LifestyleFacts }) {
  const s = useStyles();
  const { muted, ink } = useInk();
  return <View style={[s.card, { borderRadius: 24, gap: 14 }]}>
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 11.5, fontWeight: '800', letterSpacing: 1.6, color: muted }}>CHAPTER {index}</Text>
      <Text accessibilityRole="header" style={[s.heading, { fontWeight: '800', letterSpacing: -0.4 }]}>{title}</Text>
    </View>
    {caption ? <View style={{ borderLeftWidth: 4, borderLeftColor: c.lime, paddingLeft: 12 }}><Text style={{ color: ink, fontSize: 15, lineHeight: 22 }}>{caption}</Text></View> : null}
    <BeatChart id={id} facts={facts} />
  </View>;
}

function SinceLast({ previous, facts, tone }: { previous: InsightBrief; facts: LifestyleFacts; tone: GistTone }) {
  const s = useStyles();
  const { ink, muted } = useInk();
  const rows: { label: string; then: number; now: number; text: (kobo: number) => string; higherIsGood: boolean }[] = [
    { label: 'Spent', then: previous.metrics.spentKobo, now: facts.totals.spent.kobo, text: kobo => formatMoneyText(kobo), higherIsGood: false },
    { label: 'Earned', then: previous.metrics.earnedKobo, now: facts.totals.earned.kobo, text: kobo => formatMoneyText(kobo), higherIsGood: true },
    { label: 'Saved', then: previous.metrics.savedKobo, now: facts.totals.saved.kobo, text: kobo => formatMoneyText(kobo), higherIsGood: true },
  ];
  return <View style={[s.card, { borderRadius: 24 }]}>
    <Text style={{ fontSize: 11.5, fontWeight: '800', letterSpacing: 1.6, color: muted }}>{tone === 'pidgin' ? 'SINCE YOUR LAST GIST' : 'SINCE YOUR LAST CHECK-IN'}</Text>
    <Text style={s.heading}>{when(previous.createdAt)}</Text>
    <Text style={s.body}>“{previous.story.headline}” · {SCOPE_LABEL[previous.scope]} to {formatDate(previous.to)}</Text>
    {rows.map(row => {
      const gap = row.now - row.then;
      const good = gap === 0 ? null : (gap > 0) === row.higherIsGood;
      return <View key={row.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, flexWrap: 'wrap' }}>
        <Text style={{ width: 64, color: muted, fontWeight: '600' }}>{row.label}</Text>
        <Text style={{ color: muted, fontSize: 14 }}>{row.text(row.then)}</Text>
        <Text style={{ color: muted }}>→</Text>
        <Text style={{ color: ink, fontWeight: '800', fontSize: 15 }}>{row.text(row.now)}</Text>
        {gap !== 0 && <Text style={{ color: good ? '#2F7A4D' : palette.amber, fontWeight: '800', fontSize: 13 }}>{gap > 0 ? '▲' : '▼'} {formatMoneyText(Math.abs(gap))}</Text>}
      </View>;
    })}
    <Text style={s.body}>Totals then covered {formatDate(previous.from)} – {formatDate(previous.to)}.</Text>
  </View>;
}
const formatMoneyText = (kobo: number) => formatMoney(kobo, 'NGN');

function Tips({ story, tone }: { story: Story; tone: GistTone }) {
  const s = useStyles();
  return <View style={[s.card, { borderRadius: 24 }]}>
    <Text style={s.heading}>{tone === 'pidgin' ? 'Wetin you fit do' : 'What you can do'}</Text>
    {story.tips.map((tip, index) => <View key={index} style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.lime, borderWidth: 1, borderColor: c.ink, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: c.ink, fontWeight: '800' }}>{index + 1}</Text></View>
      <View style={{ flex: 1, gap: 2 }}><Text style={s.label}>{tip.title}</Text><Text style={s.body}>{tip.body}</Text></View>
    </View>)}
  </View>;
}

function AiCard({ available, enabled, toggle }: { available: boolean; enabled: boolean; toggle: (on: boolean) => void }) {
  const s = useStyles();
  if (!available) return <Text style={s.body}>Gists are written on this phone. AI stories aren’t set up in this build.</Text>;
  return <View style={[s.card, { borderRadius: 24 }]}>
    <Text style={s.heading}>{enabled ? 'AI stories are on' : 'Make the gist sharper with AI'}</Text>
    <Text style={s.body}>AI runs automatically when online. Chat sends your messages. AI stories send this period’s totals, category and weekday totals, recent gist summaries and well-known merchant names to Spendi’s AI service, which uses OpenAI. Your transaction descriptions, account numbers, references and individual payments stay on this phone. Figures are checked against your records before they show.</Text>
    <Toggle label="AI stories and chat" detail={enabled ? 'Automatic · offline when disconnected' : 'Off · offline gists only'} value={enabled} onChange={toggle} />
  </View>;
}

function GistHistory({ briefs, view }: { briefs: InsightBrief[]; view: (brief: InsightBrief) => void }) {
  const s = useStyles();
  const { ink, muted } = useInk();
  return <View style={[s.card, { borderRadius: 24, gap: 6 }]}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><HistoryIcon size={18} color={ink} /><Text style={s.heading}>Gist history</Text></View>
    {!briefs.length && <Text style={s.body}>Your gists will collect here so you can see how your story changes.</Text>}
    {briefs.slice(0, 10).map(brief => <Pressable key={brief.id} accessibilityRole="button" accessibilityHint="Opens this gist" onPress={() => view(brief)}
      style={({ pressed }) => ({ paddingVertical: 10, minHeight: 56, gap: 2, borderTopWidth: 1, borderColor: c.line, opacity: pressed ? 0.7 : 1 })}>
      <Text style={{ color: muted, fontSize: 12.5 }}>{when(brief.createdAt)} · {SCOPE_LABEL[brief.scope]} · {brief.source === 'ai' ? 'AI' : 'Offline'}</Text>
      <Text style={{ color: ink, fontWeight: '700', fontSize: 15 }} numberOfLines={2}>{brief.story.headline}  ›</Text>
    </Pressable>)}
  </View>;
}

function BriefSheet({ brief, close }: { brief: InsightBrief; close: () => void }) {
  return <Sheet visible title={brief.story.headline} onClose={close}>
    <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
      <Text style={{ color: c.muted, fontSize: 13 }}>{when(brief.createdAt)} · {SCOPE_LABEL[brief.scope]} {formatDate(brief.from)} – {formatDate(brief.to)} · {brief.source === 'ai' ? `AI${brief.model ? ` · ${brief.model}` : ''}` : 'Offline'}</Text>
      {brief.story.paragraphs.map((paragraph, index) => <Text key={index} style={{ color: c.ink, fontSize: 15.5, lineHeight: 23 }}>{paragraph}</Text>)}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[['Earned', brief.metrics.earnedKobo], ['Spent', brief.metrics.spentKobo], ['Saved', brief.metrics.savedKobo]].map(([label, kobo]) =>
          <View key={label as string} style={{ backgroundColor: c.mist, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 }}>
            <Text style={{ color: c.muted, fontSize: 12 }}>{label}</Text><Text style={{ color: c.ink, fontWeight: '800' }}>{formatMoneyText(kobo as number)}</Text></View>)}
      </View>
      {brief.story.tips.map((tip, index) => <Text key={index} style={{ color: c.ink, fontSize: 14.5, lineHeight: 21 }}>• <Text style={{ fontWeight: '700' }}>{tip.title}.</Text> {tip.body}</Text>)}
      <Button label="Close" variant="secondary" onPress={close} />
    </ScrollView>
  </Sheet>;
}
