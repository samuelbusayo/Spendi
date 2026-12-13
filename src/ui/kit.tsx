import { useContext,useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Night, colors } from './theme';

/** C1/C6 UI primitives. Mobile-first: 52dp touch targets, single column, high contrast. */
export const palette = {
  ...colors,
  white: '#FFFFFF',
  greenSoft: '#E3F0E6',
  amberSoft: '#F8EED9',
  red: '#A02929',
  redSoft: '#F8E3E1',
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
  const v = k[variant];
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={accessibilityHint}
    accessibilityState={{ disabled: !!inactive, busy: !!busy }} disabled={inactive} onPress={onPress}
    style={({ pressed }) => [k.button, v, dark&&variant==='ghost'&&{backgroundColor:colors.mist}, pressed && { opacity: 0.85 }, inactive && { opacity: 0.5 }, style]}>
    {busy ? <ActivityIndicator color={variant === 'primary' || variant === 'danger' ? palette.white : palette.green} /> :
      <Text style={[k.buttonText, variant === 'primary' || variant === 'danger' ? { color: palette.white } : variant === 'ghost' ? { color: palette.green } : { color: palette.ink }]}>{label}</Text>}
  </Pressable>;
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

export function Field({ label, error, hint, secure, ...input }: TextInputProps & { label: string; error?: string | null; hint?: string; secure?: boolean }) {
  const [hidden, setHidden] = useState(true);
  return <View style={{ gap: 6 }}>
    <Text style={k.label}>{label}</Text>
    <View style={[k.inputWrap, error ? { borderColor: palette.red } : null]}>
      <TextInput accessibilityLabel={label} placeholderTextColor="#8FA19B" style={k.input} secureTextEntry={secure && hidden} {...input} />
      {secure && <Pressable accessibilityRole="button" accessibilityLabel={hidden ? 'Show password' : 'Hide password'} hitSlop={12} onPress={() => setHidden(h => !h)} style={k.reveal}>
        <Text style={{ color: palette.green, fontWeight: '700' }}>{hidden ? 'Show' : 'Hide'}</Text>
      </Pressable>}
    </View>
    {error ? <Text accessibilityRole="alert" style={k.error}>{error}</Text> : hint ? <Text style={k.hint}>{hint}</Text> : null}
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
  return <Pressable accessibilityRole="switch"  accessibilityState={{ checked: value, disabled }} disabled={disabled} onPress={() => onChange(!value)} style={[k.listRow,dark&&{backgroundColor:colors.mist,borderRadius:14,padding:12}]}>
    <View style={{ flex: 1, gap: 2 }}><Text style={k.rowTitle}>{label}</Text>{detail ? <Text style={k.rowDetail}>{detail}</Text> : null}</View>
    <View style={[k.track, value && { backgroundColor: palette.green }]}><View style={[k.thumb, value && { transform: [{ translateX: 20 }] }]} /></View>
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
        {children}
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
  button: { minHeight: 52, borderRadius: 32, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: palette.green },
  secondary: { backgroundColor: palette.white, borderWidth: 1, borderColor: palette.line },
  ghost: { backgroundColor: 'transparent' },
  danger: { backgroundColor: palette.red },
  buttonText: { fontSize: 16, fontWeight: '700' },
  card: { backgroundColor: palette.white, borderRadius: 20, borderWidth: 1, borderColor: palette.line, padding: 18, gap: 12 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, alignSelf: 'flex-start' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: 12.5, fontWeight: '700' },
  banner: { borderRadius: 16, padding: 14, gap: 6, borderWidth: 1 },
  bannerTitle: { fontSize: 15, fontWeight: '700' },
  bannerBody: { fontSize: 14, lineHeight: 20, color: palette.ink },
  section: { fontSize: 12, fontWeight: '700', letterSpacing: 1.4, color: palette.muted, marginTop: 8, marginLeft: 4 },
  label: { fontSize: 14, fontWeight: '600', color: palette.ink },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: palette.line, backgroundColor: palette.white, borderRadius: 14, minHeight: 52 },
  input: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: palette.ink },
  reveal: { paddingHorizontal: 14, paddingVertical: 12 },
  error: { color: palette.red, fontSize: 13.5, lineHeight: 19 },
  hint: { color: palette.muted, fontSize: 13.5, lineHeight: 19 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 12 },
  rowTitle: { fontSize: 16, fontWeight: '600', color: palette.ink },
  rowDetail: { fontSize: 14, lineHeight: 20, color: palette.muted },
  chevron: { fontSize: 24, color: palette.muted, marginTop: -2 },
  track: { width: 48, height: 28, borderRadius: 14, backgroundColor: palette.line, padding: 4 },
  thumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: palette.white },
  scrim: { flex: 1, backgroundColor: 'rgba(12, 28, 24, 0.45)' },
  sheet: { backgroundColor: palette.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 22, paddingTop: 10, paddingBottom: 18, gap: 14, maxHeight: '92%' },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: palette.line, marginBottom: 6 },
  sheetTitle: { fontSize: 22, fontWeight: '700', color: palette.ink, letterSpacing: -0.4 },
  bulletDot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  group: { backgroundColor: palette.white, borderRadius: 20, borderWidth: 1, borderColor: palette.line, overflow: 'hidden' },
});
