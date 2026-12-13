import { useContext } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg';
import type { LifestyleFacts } from '../../insights/types';
import { palette } from '../kit';
import { Night, colors as c } from '../theme';

/**
 * Infographics for story beats. Every chart pairs colour with a text label and
 * exposes a plain-language accessibility summary.
 */
export const SERIES = ['#0C231A', '#E6FF55', '#3F7A5A', '#9CCB9F', '#60766F', '#D7EFC6', '#24527A', '#B9C7BF'];

export function useInk() {
  const dark = useContext(Night);
  return { dark, ink: dark ? c.mist : c.ink, muted: dark ? '#CFE3D3' : c.muted, track: dark ? '#24493A' : c.mist, surface: dark ? '#173427' : '#FFFFFF' };
}

function Legend({ color, label, outline }: { color: string; label: string; outline?: boolean }) {
  const { muted, ink } = useInk();
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
    <View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: color, borderWidth: outline ? 1.5 : 0, borderColor: ink }} />
    <Text style={{ color: muted, fontSize: 12.5, fontWeight: '600' }}>{label}</Text>
  </View>;
}

function HBar({ value, max, color, height = 14 }: { value: number; max: number; color: string; height?: number }) {
  const { track } = useInk();
  const pct = max > 0 ? Math.max(value > 0 ? 3 : 0, Math.min(100, (100 * value) / max)) : 0;
  return <View style={{ height, borderRadius: height / 2, backgroundColor: track, overflow: 'hidden' }}>
    <View style={{ width: `${pct}%` as `${number}%`, height, borderRadius: height / 2, backgroundColor: color }} />
  </View>;
}

const Change = ({ value }: { value: number | null }) => {
  const { muted } = useInk();
  if (value === null) return null;
  const up = value > 0;
  return <Text style={{ fontSize: 12.5, fontWeight: '800', color: value === 0 ? muted : up ? palette.amber : '#2F7A4D' }}>
    {value === 0 ? 'no change' : `${up ? '▲' : '▼'} ${Math.abs(value)}%`}</Text>;
};

export function CashflowChart({ facts }: { facts: LifestyleFacts }) {
  const { ink, muted, track } = useInk();
  const t = facts.totals;
  const max = Math.max(t.earned.kobo, t.spent.kobo, t.previousEarned.kobo, t.previousSpent.kobo, 1);
  const row = (label: string, now: typeof t.earned, before: typeof t.earned, change: number | null) =>
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 6 }}>
        <Text style={{ color: ink, fontWeight: '700', fontSize: 15 }}>{label}</Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'baseline' }}>
          <Text style={{ color: ink, fontWeight: '800', fontSize: 17, letterSpacing: -0.4 }}>{now.text}</Text><Change value={change} />
        </View>
      </View>
      <HBar value={now.kobo} max={max} color={label === 'Money in' ? c.lime : ink} />
      <HBar value={before.kobo} max={max} color={muted} height={6} />
    </View>;
  return <View accessible accessibilityLabel={`Money in ${t.earned.text}, money out ${t.spent.text}. Before: in ${t.previousEarned.text}, out ${t.previousSpent.text}.`} style={{ gap: 14 }}>
    {row('Money in', t.earned, t.previousEarned, t.earnedChange)}
    {row('Money out', t.spent, t.previousSpent, t.spentChange)}
    <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
      <Legend color={c.lime} label="In, this period" outline /><Legend color={ink} label="Out, this period" /><Legend color={muted} label={facts.previousPeriod.label} />
    </View>
    <View style={{ height: 1, backgroundColor: track }} />
    <Text style={{ color: muted, fontSize: 13.5 }}>Net <Text style={{ color: ink, fontWeight: '800' }}>{t.net.text}</Text>  ·  Daily average out <Text style={{ color: ink, fontWeight: '800' }}>{t.dailyAverage.text}</Text>{t.saved.kobo ? <>  ·  Saved <Text style={{ color: ink, fontWeight: '800' }}>{t.saved.text}</Text></> : null}</Text>
  </View>;
}

export function CategoryChart({ facts }: { facts: LifestyleFacts }) {
  const { ink, muted, track, dark } = useInk();
  const items = facts.categories.slice(0, 6);
  const radius = 42, circumference = 2 * Math.PI * radius;
  let offset = 0;
  const color = (index: number) => (dark && index === 0 ? c.mist : SERIES[index % SERIES.length]!);
  return <View style={{ gap: 14 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
      <View accessible accessibilityLabel={`Spending split: ${items.map(item => `${item.name} ${item.share}%`).join(', ')}`}>
        <Svg width={124} height={124} viewBox="0 0 120 120">
          <Circle cx={60} cy={60} r={radius} stroke={track} strokeWidth={18} fill="none" />
          {items.map((item, index) => {
            const length = (circumference * item.share) / 100;
            const segment = <Circle key={item.name} cx={60} cy={60} r={radius} fill="none" stroke={color(index)} strokeWidth={18}
              strokeDasharray={`${Math.max(0, length - 1.5)} ${circumference}`} strokeDashoffset={-offset} transform="rotate(-90 60 60)" />;
            offset += length;
            return segment;
          })}
          <SvgText x={60} y={58} textAnchor="middle" fontSize={20} fontWeight="800" fill={ink}>{items[0]?.share ?? 0}%</SvgText>
          <SvgText x={60} y={76} textAnchor="middle" fontSize={10} fill={muted}>{(items[0]?.name ?? '').slice(0, 14)}</SvgText>
        </Svg>
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ color: muted, fontSize: 13 }}>Spent</Text>
        <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: ink, fontWeight: '800', fontSize: 24, letterSpacing: -0.8 }}>{facts.totals.spent.text}</Text>
        <Text style={{ color: muted, fontSize: 13 }}>across {facts.categories.length} {facts.categories.length === 1 ? 'category' : 'categories'}</Text>
      </View>
    </View>
    {items.map((item, index) => <View key={item.name} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: color(index), borderWidth: index === 1 ? 1.5 : 0, borderColor: ink }} />
        <Text style={{ flex: 1, color: ink, fontWeight: '700', fontSize: 14.5 }} numberOfLines={1}>{item.name}</Text>
        <Text style={{ color: ink, fontWeight: '800', fontSize: 14.5 }}>{item.spent.text}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 10, paddingLeft: 20, flexWrap: 'wrap' }}>
        <Text style={{ color: muted, fontSize: 12.5 }}>{item.share}% · {item.count} {item.count === 1 ? 'payment' : 'payments'}</Text><Change value={item.change} />
      </View>
    </View>)}
  </View>;
}

export function TrendChart({ facts }: { facts: LifestyleFacts }) {
  const { ink, muted, track } = useInk();
  const points = facts.months.slice(facts.scope === 'year' || facts.scope === 'quarter' ? -12 : -6);
  const max = Math.max(1, ...points.flatMap(point => [point.spent.kobo, point.earned.kobo]));
  const width = 320, height = 150, base = 124, top = 12;
  const slot = width / Math.max(points.length, 1);
  const bar = Math.min(22, slot * 0.34);
  const y = (kobo: number) => base - ((base - top) * kobo) / max;
  return <View style={{ gap: 10 }}>
    <View accessible accessibilityLabel={`Monthly trend: ${points.map(point => `${point.label} in ${point.earned.text}, out ${point.spent.text}`).join('; ')}`}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        {[0.5, 1].map(level => <Line key={level} x1={0} x2={width} y1={y(max * level)} y2={y(max * level)} stroke={track} strokeWidth={1} strokeDasharray="4 4" />)}
        <Line x1={0} x2={width} y1={base} y2={base} stroke={track} strokeWidth={1.5} />
        {points.map((point, index) => {
          const x = slot * index + slot / 2;
          return <SvgText key={`${point.month}-l`} x={x} y={base + 18} textAnchor="middle" fontSize={11} fontWeight={index === points.length - 1 ? '800' : '500'} fill={index === points.length - 1 ? ink : muted}>{point.label.replace(' (so far)', '')}</SvgText>;
        })}
        {points.map((point, index) => {
          const x = slot * index + slot / 2;
          return <Rect key={`${point.month}-in`} x={x - bar - 1} y={y(point.earned.kobo)} width={bar} height={Math.max(0, base - y(point.earned.kobo))} rx={4} fill={c.lime} stroke={ink} strokeWidth={point.earned.kobo ? 1 : 0} />;
        })}
        {points.map((point, index) => {
          const x = slot * index + slot / 2;
          return <Rect key={`${point.month}-out`} x={x + 1} y={y(point.spent.kobo)} width={bar} height={Math.max(0, base - y(point.spent.kobo))} rx={4} fill={ink} />;
        })}
      </Svg>
    </View>
    <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}><Legend color={c.lime} label="Money in" outline /><Legend color={ink} label="Money out" /></View>
  </View>;
}

export function RhythmChart({ facts }: { facts: LifestyleFacts }) {
  const { ink, muted, track } = useInk();
  const max = Math.max(1, ...facts.weekdays.map(day => day.spent.kobo));
  return <View accessible accessibilityLabel={`Spending by weekday: ${facts.weekdays.map(day => `${day.day} ${day.spent.text}`).join(', ')}`} style={{ gap: 10 }}>
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 120 }}>
      {facts.weekdays.map(day => {
        const busiest = day.day === facts.busiestDay;
        const pct = Math.max(day.spent.kobo ? 6 : 2, (100 * day.spent.kobo) / max);
        return <View key={day.day} style={{ flex: 1, alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }}>
          <View style={{ width: '100%', height: `${pct}%` as `${number}%`, borderRadius: 8, backgroundColor: busiest ? c.lime : day.day.startsWith('S') ? muted : ink, borderWidth: busiest ? 1.5 : 0, borderColor: ink }} />
        </View>;
      })}
    </View>
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {facts.weekdays.map(day => <Text key={day.day} style={{ flex: 1, textAlign: 'center', fontSize: 11.5, fontWeight: day.day === facts.busiestDay ? '800' : '500', color: day.day === facts.busiestDay ? ink : muted }}>{day.day.slice(0, 3)}</Text>)}
    </View>
    <View style={{ height: 1, backgroundColor: track }} />
    <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}><Legend color={c.lime} label={`Busiest · ${facts.busiestDay ?? '—'}`} outline /><Legend color={muted} label="Weekend" /></View>
  </View>;
}

export function MerchantsChart({ facts }: { facts: LifestyleFacts }) {
  const { ink, muted } = useInk();
  const max = Math.max(1, ...facts.merchants.map(item => item.spent.kobo));
  return <View style={{ gap: 12 }}>
    {facts.merchants.map((item, index) => <View key={item.name} style={{ gap: 6 }} accessible accessibilityLabel={`${item.name}, ${item.category}, ${item.count} visits, ${item.spent.text}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ minWidth: 36, height: 28, paddingHorizontal: 6, borderRadius: 14, backgroundColor: index === 0 ? c.lime : 'transparent', borderWidth: 1.5, borderColor: ink, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: index === 0 ? c.ink : ink, fontWeight: '800', fontSize: 12.5 }}>×{item.count}</Text>
        </View>
        <View style={{ flex: 1 }}><Text style={{ color: ink, fontWeight: '700', fontSize: 14.5 }} numberOfLines={1}>{item.name}</Text><Text style={{ color: muted, fontSize: 12.5 }}>{item.category}</Text></View>
        <Text style={{ color: ink, fontWeight: '800', fontSize: 14.5 }}>{item.spent.text}</Text>
      </View>
      <HBar value={item.spent.kobo} max={max} color={ink} height={6} />
    </View>)}
  </View>;
}

export function PlanChart({ facts }: { facts: LifestyleFacts }) {
  const { ink, muted, track } = useInk();
  const plan = facts.plan!;
  const radius = 40, circumference = 2 * Math.PI * radius;
  const used = Math.min(100, plan.usedShare);
  const tone = plan.usedShare >= 100 ? palette.red : plan.usedShare >= 85 ? palette.amber : ink;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }} accessible accessibilityLabel={`Budget ${plan.usedShare}% used. ${plan.used.text} of ${plan.budget.text}. ${plan.dailyLeft.text} a day for ${plan.daysLeft} days.`}>
    <Svg width={110} height={110} viewBox="0 0 110 110">
      <Circle cx={55} cy={55} r={radius} stroke={track} strokeWidth={14} fill="none" />
      <Circle cx={55} cy={55} r={radius} stroke={tone} strokeWidth={14} fill="none" strokeLinecap="round"
        strokeDasharray={`${(circumference * used) / 100} ${circumference}`} transform="rotate(-90 55 55)" />
      <SvgText x={55} y={61} textAnchor="middle" fontSize={20} fontWeight="800" fill={ink}>{plan.usedShare}%</SvgText>
    </Svg>
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={{ color: muted, fontSize: 13 }}>Used of plan</Text>
      <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: ink, fontWeight: '800', fontSize: 18 }}>{plan.used.text} / {plan.budget.text}</Text>
      <Text style={{ color: plan.usedShare >= 100 ? palette.red : muted, fontSize: 13.5 }}>{plan.usedShare >= 100 ? 'Over plan' : `${plan.dailyLeft.text} a day · ${plan.daysLeft} ${plan.daysLeft === 1 ? 'day' : 'days'} left`}</Text>
    </View>
  </View>;
}

export function BeatChart({ id, facts }: { id: string; facts: LifestyleFacts }) {
  switch (id) {
    case 'cashflow': return <CashflowChart facts={facts} />;
    case 'categories': return <CategoryChart facts={facts} />;
    case 'trend': return <TrendChart facts={facts} />;
    case 'rhythm': return <RhythmChart facts={facts} />;
    case 'merchants': return <MerchantsChart facts={facts} />;
    case 'goals': return facts.plan ? <PlanChart facts={facts} /> : null;
    default: return null;
  }
}
