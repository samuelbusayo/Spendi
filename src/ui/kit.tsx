import { useContext,useState,useRef,useEffect, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Platform, ScrollView, Modal, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import Pencil from 'lucide-react-native/icons/pencil';
import Tag from 'lucide-react-native/icons/tag';
import Landmark from 'lucide-react-native/icons/landmark';
import Hash from 'lucide-react-native/icons/hash';
import Coins from 'lucide-react-native/icons/coins';
import { Night, colors, motion, radius, size, type as font, useStyles } from './theme';

/** C1/C6 UI primitives. Mobile-first: 52dp touch targets, single column, high contrast. */
export const palette = {
  ...colors,
  white: '#FFFFFF',
  greenSoft: colors.mist,
  amberSoft: colors.washAmber,
  red: colors.bad,
  redSoft: colors.washRed,
  blue: '#24527A',
  blueSoft: '#E2ECF5',
  graySoft: '#EDEFEA',
};

export type Tone = 'neutral' | 'good' | 'busy' | 'warn' | 'bad';
const toneColors: Record<Tone, { fg: string; bg: string }> = {
  neutral: { fg: palette.muted, bg: palette.graySoft },
  good: { fg: palette.green, bg: palette.greenSoft },
  busy: { fg: palette.blue, bg: palette.blueSoft },
  warn: { fg: palette.amber, bg: palette.amberSoft },
  bad: { fg: palette.red, bg: palette.redSoft },
};

export function Button({ label, onPress, variant = 'primary', busy, disabled, accessibilityHint, style }: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  busy?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  style?: ViewStyle;
}) {
  const dark=useContext(Night);
  const inactive = disabled || busy;
  const [focused, focus] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  const press = (toValue: number) => Animated.timing(scale, {toValue,duration:motion.quick,useNativeDriver:Platform.OS!=='web'}).start();
  const primary = variant === 'primary';
  const color = inactive ? 'rgba(12,35,26,.45)' : variant === 'danger' ? colors.bad : primary && !dark ? colors.paper : colors.ink;
  return <Animated.View style={[{transform:[{scale}],maxWidth:'100%'}, style]}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!inactive, busy: !!busy }} disabled={inactive} onPress={onPress}
      onFocus={()=>focus(true)} onBlur={()=>focus(false)} onPressIn={()=>press(.97)} onPressOut={()=>press(1)}
      style={[k.button,k[variant],dark&&primary&&{backgroundColor:colors.lime},dark&&variant==='ghost'&&{backgroundColor:colors.mist},
        inactive&&{backgroundColor:'#E9EEE7'},focused&&k.focus]}>
      {busy ? <ActivityIndicator color={colors.ink}/> : <Text style={[k.buttonText,{color}]}>{label}</Text>}
    </Pressable>
  </Animated.View>;
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[k.card, style]}>{children}</View>;
}

export function Pill({ label, tone }: { label: string; tone: Tone }) {
  const c = toneColors[tone];
  return <View style={[k.pill, { backgroundColor: c.bg }]} accessible accessibilityLabel={`Status: ${label}`}>
    <View style={[k.dot, { backgroundColor: c.fg }]} /><Text style={[k.pillText, { color: c.fg }]}>{label}</Text>
  </View>;
}

export function Banner({ tone, title, body, children }: { tone: Tone; title: string; body?: string; children?: ReactNode }) {
  const c = toneColors[tone];
  return <View accessibilityRole={tone === 'bad' || tone === 'warn' ? 'alert' : undefined} style={[k.banner, { backgroundColor: c.bg, borderColor: c.fg + '33' }]}>
    <Text style={[k.bannerTitle, { color: c.fg }]}>{title}</Text>
    {body ? <Text style={k.bannerBody}>{body}</Text> : null}
    {children}
  </View>;
}

export function Glyph({ letter, tone = 'good', size = 44 }: { letter: string; tone?: Tone; size?: number }) {
  const c = toneColors[tone];
  return <View importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: size / 3, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
    <Text style={{ color: c.fg, fontWeight: '800', fontSize: size * 0.42 }}>{letter}</Text>
  </View>;
}

export function SectionTitle({ children }: { children: string }) {
  return <Text accessibilityRole="header" style={k.section}>{children.toUpperCase()}</Text>;
}

const fieldIcons = { date:CalendarDays, description:Pencil, category:Tag, account:Landmark, reference:Hash, currency:Coins };

export function Field({ label, icon, error, hint, secure, ...input }: TextInputProps & { icon?:keyof typeof fieldIcons; label: string; error?: string | null; hint?: string; secure?: boolean }) {
  const Icon = icon && fieldIcons[icon];
  const [hidden, setHidden] = useState(true);
  const [focused, focus] = useState(false);
  const dark = useContext(Night);
  const s = useStyles();
  return <View style={{ gap: 6 }}>
    <Text style={s.label}>{label}</Text>
    <View style={[k.inputWrap, dark && {backgroundColor:colors.nightField,borderColor:colors.nightMuted},
      input.editable===false && {backgroundColor:dark?colors.nightSurface:colors.softPill}, focused&&k.focus,
      error ? {borderColor:palette.red,borderWidth:2} : null]}>
      {Icon && <View accessible={false} style={{paddingLeft:15}}><Icon size={16} color={dark?colors.nightMuted:colors.muted}/></View>}
      <TextInput accessibilityLabel={label} placeholderTextColor={dark?colors.nightMuted:colors.muted}
        secureTextEntry={secure && hidden} {...input} style={[k.input,dark&&{color:colors.paper},input.style]}
        onFocus={e=>{focus(true);input.onFocus?.(e)}} onBlur={e=>{focus(false);input.onBlur?.(e)}}/>
      {secure && <Pressable accessibilityRole="button" accessibilityLabel={hidden ? 'Show password' : 'Hide password'} hitSlop={12} onPress={() => setHidden(h => !h)} style={k.reveal}>
        <Text style={{ color: dark?colors.paper:palette.green, fontWeight: '700' }}>{hidden ? 'Show' : 'Hide'}</Text>
      </Pressable>}
    </View>
    {error ? <Text accessibilityRole="alert" style={s.error}>⚠ {error}</Text> : hint ? <Text style={[k.hint,dark&&{color:colors.mist}]}>{hint}</Text> : null}
  </View>;
}

export function ListRow({ title, detail, right, onPress, accessibilityHint }: { title: string; detail?: string; right?: ReactNode; onPress?: () => void; accessibilityHint?: string }) {
  const body = <><View style={{ flex: 1, gap: 2 }}><Text style={k.rowTitle}>{title}</Text>{detail ? <Text style={k.rowDetail}>{detail}</Text> : null}</View>{right ?? (onPress ? <Text style={k.chevron}>›</Text> : null)}</>;
  return onPress
    ? <Pressable accessibilityRole="button" accessibilityHint={accessibilityHint} onPress={onPress} style={({ pressed }) => [k.listRow, pressed && { backgroundColor: palette.graySoft }]}>{body}</Pressable>
    : <View style={k.listRow}>{body}</View>;
}

export function Divider() { return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: palette.line, marginLeft: 16 }} />; }

export function Toggle({ label, detail, value, onChange, disabled }: { label: string; detail?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const dark=useContext(Night);
  const offset=useRef(new Animated.Value(value?16:0)).current;
  useEffect(()=>{
    const tween=Animated.timing(offset,{toValue:value?16:0,duration:motion.toggle,useNativeDriver:Platform.OS!=='web'});
    tween.start();
    return ()=>tween.stop();
  },[offset,value]);
  return <Pressable accessibilityRole="switch"   accessibilityState={{ checked: value, disabled }} disabled={disabled} onPress={() => onChange(!value)} style={[k.listRow,dark&&{backgroundColor:colors.mist,borderRadius:14,padding:12}]}>
    <View style={{ flex: 1, gap: 2 }}><Text style={k.rowTitle}>{label}</Text>{detail ? <Text style={k.rowDetail}>{detail}</Text> : null}</View>
    <View style={[k.track,disabled&&{opacity:.45}, value && { backgroundColor: palette.ink,borderColor:palette.ink }]}><Animated.View style={[k.thumb,{transform:[{translateX:offset}]}, value && { width:24,height:24,backgroundColor:palette.lime }]} /></View>
  </Pressable>;
}

/** Bottom sheet for explanations and confirmations. Hardware back closes it. */
export function Sheet({ visible, onClose, title, children, dismissable = true }: { visible: boolean; onClose: () => void; title: string; children: ReactNode; dismissable?: boolean }) {
  return <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={() => { if (dismissable) onClose(); }}>
    <View style={k.scrim}>
      <Pressable accessibilityLabel="Close" style={{ flex: 1 }} onPress={() => { if (dismissable) onClose(); }} />
      <SafeAreaView edges={['bottom']} style={k.sheet}>
        <View style={k.grabber} />
        <Text accessibilityRole="header" style={k.sheetTitle}>{title}</Text>
        <Night.Provider value={false}>
          <ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0}} contentContainerStyle={{gap:12,paddingBottom:8}}>{children}</ScrollView>
        </Night.Provider>
      </SafeAreaView>
    </View>
  </Modal>;
}

export function Bullet({ title, body, tone = 'good' }: { title: string; body: string; tone?: Tone }) {
  return <View style={{ flexDirection: 'row', gap: 12 }}>
    <View style={[k.bulletDot, { backgroundColor: toneColors[tone].fg }]} />
    <View style={{ flex: 1, gap: 2 }}><Text style={k.rowTitle}>{title}</Text><Text style={k.rowDetail}>{body}</Text></View>
  </View>;
}

export const k = StyleSheet.create({
  focus: { boxShadow:'0 0 0 2px #0C231A, 0 0 0 6px #E6FF55' },
  button: { minHeight: size.action, paddingVertical:10, borderRadius: radius.pill, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: palette.green },
  secondary: { backgroundColor: colors.softPill, borderWidth: 1, borderColor: colors.hairline },
  ghost: { backgroundColor: 'transparent' },
  danger: { backgroundColor: colors.washRed },
  buttonText: { ...font.row,textAlign:'center',fontWeight: '700' },
  card: { backgroundColor: palette.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.hairline, padding: 18, gap: 12 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, alignSelf: 'flex-start' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: 12.5, fontWeight: '700' },
  banner: { borderRadius: radius.card, padding: 14, gap: 6, borderWidth: 1 },
  bannerTitle: { fontSize: 15, fontWeight: '700' },
  bannerBody: { fontSize: 14, lineHeight: 20, color: palette.ink },
  section: { fontSize: 12, fontWeight: '700', letterSpacing: 1.4, color: palette.muted, marginTop: 8, marginLeft: 4 },
  label: { fontSize: 14, fontWeight: '600', color: palette.ink },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.fieldLine, backgroundColor: palette.white, borderRadius: radius.field, minHeight: size.action },
  // The wrapper draws the focus ring (forest + lime halo), so the browser's own outline is off.
  input: { ...font.row,minWidth:0,flex: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: palette.ink, outlineWidth: 0 },
  reveal: { paddingHorizontal: 14, paddingVertical: 12 },
  error: { color: palette.red, fontSize: 13.5, lineHeight: 19 },
  hint: { color: palette.muted, fontSize: 13.5, lineHeight: 19 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 12 },
  rowTitle: { ...font.row, fontWeight: '600', color: palette.ink },
  rowDetail: { ...font.meta,fontSize:13,lineHeight:19, color: palette.muted },
  chevron: { fontSize: 24, color: palette.muted, marginTop: -2 },
  track: { width: 52, height: 32, borderRadius: 16, backgroundColor: '#E9EEE7', borderWidth:2, borderColor:'#93A49D', justifyContent:'center',paddingLeft:6 },
  thumb: { width: 16, height: 16, borderRadius: 12, backgroundColor: colors.muted },
  scrim: { flex: 1, backgroundColor: 'rgba(12, 28, 24, 0.45)' },
  sheet: { width:'100%',maxWidth:520,alignSelf:'center',backgroundColor: palette.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 22, paddingTop: 10, paddingBottom: 18, gap: 14, maxHeight: '92%' },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 3, backgroundColor: palette.line, marginBottom: 6 },
  sheetTitle: { ...font.section, color: palette.ink },
  bulletDot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  group: { backgroundColor: palette.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.hairline, overflow: 'hidden' },
});
