import { useEffect, useRef, useState } from 'react';
import { Platform, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

/** Spendi's two-leaf mark, drawn with views so it can take any colour. */
export function LogoMark({ size = 56, color = colors.lime }: { size?: number; color?: string }) {
  const leaf = { width: size, height: size * 0.47, backgroundColor: color, borderTopLeftRadius: size * 0.6, borderBottomRightRadius: size * 0.6 };
  return <View importantForAccessibility="no-hide-descendants" style={{ gap: size * 0.06 }}>
    <View style={leaf} /><View style={leaf} />
  </View>;
}

export function Wordmark({ size = 56, color = colors.paper, mark = colors.lime }: { size?: number; color?: string; mark?: string }) {
  return <View accessible accessibilityLabel="Spendi" style={{ flexDirection: 'row', alignItems: 'center', gap: size * 0.28 }}>
    <LogoMark size={size} color={mark} />
    <Text style={{ fontFamily:'Manrope', color, fontSize: size * 0.95, fontWeight: '700', letterSpacing: -size * 0.04 }}>spendi</Text>
  </View>;
}

const slides = [
  ['Your bank apps hold the numbers.', 'Spendi tells the story behind them.'],
  ['Every naira in and out,', 'gathered into one clear picture.'],
  ['See where your money goes,', 'then decide what comes next.'],
];

/** Dark launch screen with soft lime arcs. Advances on its own or on tap. */
export function Splash({ onDone }: { onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const fade = useRef(new Animated.Value(0)).current;
  const done = useRef(false);
  const finish = () => { if (!done.current) { done.current = true; onDone(); } };

  useEffect(() => {
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 450, useNativeDriver: Platform.OS !== 'web' }).start();
    const timer = setTimeout(() => index < slides.length - 1 ? setIndex(index + 1) : finish(), 2400);
    return () => clearTimeout(timer);
  }, [index]);

  const [line1, line2] = slides[index]!;
  return <Pressable accessibilityRole="button" accessibilityLabel="Continue to Spendi" onPress={finish} style={sp.screen}>
    <View pointerEvents="none" style={[sp.arc, { top: -420, right: -260 }]} />
    <View pointerEvents="none" style={[sp.arc, { top: -380, right: -320, opacity: 0.35 }]} />
    <View pointerEvents="none" style={[sp.glow, { top: -120, right: -80 }]} />
    <View pointerEvents="none" style={[sp.arc, { bottom: -440, left: -200 }]} />
    <View pointerEvents="none" style={[sp.arc, { bottom: -470, left: -120, opacity: 0.35 }]} />
    <View pointerEvents="none" style={[sp.glow, { bottom: -140, left: 40 }]} />
    <View style={sp.center}>
      <Wordmark size={60} />
      <Animated.View style={{ opacity: fade, gap: 4, marginTop: 34 }}>
        <Text style={sp.line}>{line1}</Text>
        <Text style={[sp.line, { color: colors.lime }]}>{line2}</Text>
      </Animated.View>
    </View>
    <View style={sp.dots}>
      {slides.map((_, i) => <View key={i} style={[sp.dot, i === index && sp.active]} />)}
    </View>
  </Pressable>;
}

const sp = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#07140E', overflow: 'hidden', justifyContent: 'center' },
  arc: { position: 'absolute', width: 760, height: 760, borderRadius: 380, borderWidth: 2, borderColor: colors.lime, opacity: 0.7 },
  glow: { position: 'absolute', width: 260, height: 260, borderRadius: 130, backgroundColor: '#3E5A10', opacity: 0.35 },
  center: { paddingHorizontal: 32, alignItems: 'center' },
  line: { fontFamily:'Manrope', color: colors.paper, fontSize: 17, fontWeight: '600', lineHeight: 25, textAlign: 'center' },
  dots: { position: 'absolute', bottom: 48, alignSelf: 'center', flexDirection: 'row', gap: 8 },
  dot: { width: 22, height: 5, borderRadius: 3, backgroundColor: '#2F4A3B' },
  active: { width: 28, backgroundColor: colors.lime },
});
