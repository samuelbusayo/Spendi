import { useContext, useId, useState, type ReactNode } from 'react';
import { Image, Platform, StyleSheet, Text, View, type TextProps, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors as c, Night, radius, type as font } from './theme';

const art = {
  out: require('../../assets/objects/out.png'),
  in: require('../../assets/objects/in.png'),
  between: require('../../assets/objects/between.png'),
  gist: require('../../assets/objects/gist.png'),
  reached: require('../../assets/objects/reached.png'),
};

export function ObjectIcon({ name, size = 48 }: { name: keyof typeof art; size?: number }) {
  return <Image accessible={false} importantForAccessibility="no" source={art[name]}
    resizeMode="contain" style={{ width: size, height: size }} />;
}

/** Money is already formatted by the ledger. Only change the ink of fractional digits. */
export function Amount({ value, style, dim, ...props }: TextProps & { value: string; dim?: string }) {
  const dark = useContext(Night);
  const split = value.search(/\.\d{2}$/);
  // RN Web ignores adjustsFontSizeToFit. Size long figures to the available column.
  const [width, setWidth] = useState(0);
  const base = StyleSheet.flatten(style)?.fontSize ?? font.hero.fontSize;
  // Short row amounts size their own column. Measuring those would shrink them on every layout.
  const measure = Platform.OS === 'web' && (value.length > 11 || (base >= 20 && value.length > 9));
  const fitted = measure && width ? Math.max(11, Math.min(base, Math.floor(width / (value.length * .61)))) : undefined;
  return <Text onLayout={measure ? e => setWidth(e.nativeEvent.layout.width) : undefined} numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={value}
    style={[font.hero, { color: dark ? c.paper : c.ink, fontVariant: ['tabular-nums'] }, style, fitted ? { fontSize: fitted } : null]} {...props}>
    {split < 0 ? value : <>{value.slice(0, split)}<Text style={{color: dim ?? (dark ? '#B7CFC2' : c.muted)}}>{value.slice(split)}</Text></>}
  </Text>;
}

export function Mist({ landscape = false }: { landscape?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const night = useContext(Night);
  const dark = night && !landscape;
  return <View pointerEvents="none" accessible={false} style={{position:'absolute', top:0, left:0, right:0, height:landscape ? 82 : 154}}>
    <Svg width="100%" height="100%" viewBox="0 0 360 200" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={'sky'+id} x1="0%" x2="0%" y1="0%" y2="100%">
          <Stop offset="0" stopColor={dark ? c.nightSurface : landscape ? c.mist : c.sky}/>
          <Stop offset="1" stopColor={dark ? c.night : c.paper} stopOpacity={landscape?0:1}/>
        </LinearGradient>
        <RadialGradient id={'sun'+id}>
          <Stop offset=".25" stopColor={c.lime}/>
          <Stop offset="1" stopColor={c.lime} stopOpacity={0}/>
        </RadialGradient>
      </Defs>
      <Rect width={360} height={200} fill={'url(#sky'+id+')'}/>
      {!landscape && <Circle cx={324} cy={20} r={76} fill={'url(#sun'+id+')'} opacity={dark ? .13 : .76}/>}
      {landscape && <>
        <Path d="M0 158 Q70 99 177 152 T360 129 V200 H0Z" fill={c.hillMiddle}/>
        <Path d="M0 183 Q92 137 175 173 T360 162 V200 H0Z" fill={c.hillNear}/>
      </>}
    </Svg>
    {landscape && <>
      <View style={{position:'absolute',right:'15%',top:10,width:32,height:32,borderRadius:16,backgroundColor:c.lime}}/>
      <View style={{position:'absolute',left:'16%',bottom:16}}><Svg width={38} height={28}>
        <Path d="M0 28L11 0l11 28ZM17 28l9-21 10 21Z" fill={c.ink}/>
      </Svg></View>
    </>}
  </View>;
}

export function Wash({ tint, children, style }: { tint:string; children:ReactNode; style?:ViewStyle }) {
  const id = 'tile'+useId().replace(/[^a-zA-Z0-9]/g, '');
  return <View style={[{ borderRadius: radius.tile, backgroundColor:c.card, overflow:'hidden', borderWidth:1, borderColor:c.hairline, padding:14, gap:6 },style]}>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs><LinearGradient id={id} x1="0%" x2="100%" y1="0%" y2="100%">
          <Stop offset="0" stopColor={tint}/><Stop offset=".8" stopColor={c.card}/>
        </LinearGradient></Defs>
        <Rect width="100%" height="100%" fill={'url(#'+id+')'}/>
      </Svg>
    </View>
    {children}
  </View>;
}

export function Empty({title,detail,children}:{title:string;detail:string;children?:ReactNode}){
  return <View style={{backgroundColor:c.card,borderRadius:radius.hero,overflow:'hidden',padding:16,paddingTop:96,gap:8}}>
    <Mist landscape/>
    <Text style={[font.section,{textAlign:'center',color:c.ink}]}>{title}</Text>
    <Text style={[font.body,{textAlign:'center',color:c.muted}]}>{detail}</Text>
    {children}
  </View>;
}

export function LimitRing({ spent, limit }: {spent:number;limit:number}) {
  const pct = limit > 0 ? Math.round(100*spent/limit) : 0;
  const ink = spent>limit ? c.bad : c.ink;
  const length = 40*Math.PI;
  return <View accessible accessibilityLabel={pct+'% used'} style={{width:48,height:48,justifyContent:'center',alignItems:'center'}}>
    <Svg width={48} height={48} style={StyleSheet.absoluteFill}>
      <Circle cx={24} cy={24} r={20} fill={c.card} stroke={c.mist} strokeWidth={6}/>
      {spent>0 && <Circle cx={24} cy={24} r={20} stroke={ink} fill="none" strokeWidth={6}
        strokeDasharray={[length*Math.min(pct,100)/100,length]} transform="rotate(-90 24 24)"/>}
    </Svg>
    <Text adjustsFontSizeToFit numberOfLines={1} style={[font.meta,{maxWidth:34,fontSize:10,fontWeight:'800',color:ink}]}>{pct}%</Text>
  </View>;
}
