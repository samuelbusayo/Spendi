import {createContext,useContext} from 'react';
import { StyleSheet } from 'react-native';

export const colors = {
  lime: '#E6FF55', mist: '#E5F3E8', ink: '#0C231A', muted: '#536B61', green: '#0C231A',
  paper: '#FEFDFC', line: '#DCE4D9', amber: '#8B5B14',
  card: '#FFFFFF',
  hairline: 'rgba(12,35,26,0.08)',
  fieldLine: 'rgba(12,35,26,0.14)',
  good: '#1C8A3A',          // money in, synced, reached
  bad: '#A02929',           // over limit, failed sync, delete
  softPill: '#F5F7F4',      // secondary pill, locked field
  washLime: '#F6FFD0',
  washSage: '#EDF6EE',
  sky: '#F6FAF6',
  hillFar: '#E6F3E6',
  hillMiddle: '#D3EAD8',
  hillNear: '#B8DCC4',
  washRed: '#F8E3E1',       // only for problems
  washAmber: '#FBEFD9',     // only for warnings
  night: '#07140E',
  nightSurface: '#173427',
  nightField: '#0F2219',
  nightLine: '#24453A',
  nightMuted: '#8FA89B',
};

export const radius = { field: 999, pill: 999, card: 18, hero: 22, sheet: 28, tile: 18 };
export const space = { tight: 8, group: 12, section: 24, screen: 20 };   // screen padding 20 on 360 dp phones
export const size = { touch: 48, action: 52, iconButton: 44, avatar: 40 };

export const type = {
  hero:     { fontFamily: 'Manrope', fontWeight: '800', fontSize: 34, lineHeight: 38, letterSpacing: -1 },
  title:    { fontFamily: 'Manrope', fontWeight: '700', fontSize: 32, lineHeight: 38, letterSpacing: -1 },
  headline: { fontFamily: 'Manrope', fontWeight: '700', fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
  section:  { fontFamily: 'Manrope', fontWeight: '700', fontSize: 18, lineHeight: 24, letterSpacing: -0.2 },
  row:      { fontFamily: 'Manrope', fontWeight: '600', fontSize: 15, lineHeight: 20 },
  body:     { fontFamily: 'Manrope', fontWeight: '500', fontSize: 15, lineHeight: 23 },
  meta:     { fontFamily: 'Manrope', fontWeight: '500', fontSize: 12, lineHeight: 16 },
  eyebrow:  { fontFamily: 'Manrope', fontWeight: '800', fontSize: 11, lineHeight: 14, letterSpacing: 1.5, textTransform: 'uppercase' },
} as const;

export const motion = { quick: 160, toggle: 180, sheet: 260, easing: 'cubic-bezier(.2,.8,.2,1)' };

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.screen, gap: 16, paddingBottom: 40 },
  eyebrow: { ...type.eyebrow, color: colors.muted },
  title: { ...type.title, color: colors.ink },
  heading: { ...type.section, color: colors.ink },
  body: { ...type.body, color: colors.muted },
  card: { backgroundColor: colors.card, padding: 16, borderRadius: radius.card, gap: 10, borderWidth: 1, borderColor: colors.hairline },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  button: { minHeight: size.action, backgroundColor: colors.ink, padding: 14, borderRadius: radius.pill, alignItems: 'center', justifyContent:'center' },
  buttonText: { ...type.row, color: colors.paper, fontWeight: '700' },
  input: { ...type.row, color: colors.ink, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.fieldLine, borderRadius: radius.field, paddingHorizontal: 16, paddingVertical: 12, minHeight: size.action },
  label: { ...type.row, color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.tight },
  chip: { minHeight: size.touch, maxWidth:'100%', justifyContent:'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.fieldLine },
  selectedChip: { backgroundColor: colors.lime, borderColor: colors.ink },
  chipText: { ...type.row, color: colors.ink, fontSize: 14 },
  warning: { ...type.meta, color: colors.amber, fontSize: 13, lineHeight: 19 },
  error: { ...type.meta, color: colors.bad, fontSize: 14, lineHeight: 20 },
});

export const Night = createContext(false);
export const nightCanvas = colors.night;
export const nightSurface = colors.nightSurface;
const nightText = {color:colors.paper};
const darkStyles = {
  ...styles,
  screen:{...styles.screen,backgroundColor:nightCanvas},
  card:{...styles.card,backgroundColor:nightSurface,borderColor:'#365143'},
  body:{...styles.body,color:'#CFE3D3'},
  eyebrow:{...styles.eyebrow,color:colors.mist},
  input:{...styles.input,backgroundColor:colors.nightField,color:colors.paper,borderColor:colors.nightMuted},
  title:{...styles.title,...nightText},
  heading:{...styles.heading,...nightText},
  label:{...styles.label,...nightText},
  warning:{...styles.warning,color:'#FFD18B'},
  error:{...styles.error,color:'#FFA9A9'},
};
export const useStyles=()=>useContext(Night)?darkStyles:styles;
