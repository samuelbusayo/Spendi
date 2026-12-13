import {createContext,useContext} from 'react';
import { StyleSheet } from 'react-native';

export const colors = { lime: '#E6FF55', mist: '#E5F3E8', ink: '#0C231A', muted: '#60766F', green: '#0C231A', paper: '#FEFDFC', line: '#DCE4D9', amber: '#8B5B14' };
export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 24, gap: 18, paddingBottom: 40 },
  eyebrow: { color: colors.green, fontSize: 12, fontWeight: '700', letterSpacing: 2 },
  title: { fontSize: 32, fontWeight: '700', color: colors.ink, letterSpacing: -1 },
  heading: { fontSize: 20, fontWeight: '600', color: colors.ink },
  body: { fontSize: 15, lineHeight: 23, color: colors.muted },
  card: { backgroundColor: '#FFFFFF', padding: 20, borderRadius: 18, gap: 10, borderWidth: 1, borderColor: colors.line },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  button: { backgroundColor: colors.green, padding: 16, borderRadius: 32, alignItems: 'center' },
  buttonText: { color: 'white', fontWeight: '700', fontSize: 16 },
  input: { borderWidth: 1, borderColor: colors.line, backgroundColor: 'white', borderRadius: 10, padding: 14, fontSize: 16, color: colors.ink },
  label: { color: colors.ink, fontWeight: '600', marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.line, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, backgroundColor: 'white' },
  selectedChip: { backgroundColor: '#E6FF55', borderColor: colors.green },
  chipText: { color: colors.ink, fontSize: 14 },
  warning: { color: colors.amber, fontSize: 13, lineHeight: 20 },
  error: { color: '#A02929', fontSize: 14, lineHeight: 21 },
});

export const Night = createContext(false);
export const nightCanvas = '#07140E';
export const nightSurface = '#173427';
const nightText = {color:colors.paper};
const darkStyles = {
  ...styles,
  screen:{...styles.screen,backgroundColor:nightCanvas},
  card:{...styles.card,backgroundColor:nightSurface,borderColor:'#365143'},
  body:{...styles.body,color:'#CFE3D3'},
  title:{...styles.title,...nightText},
  heading:{...styles.heading,...nightText},
  label:{...styles.label,...nightText},
  warning:{...styles.warning,color:'#FFD18B'},
  error:{...styles.error,color:'#FFA9A9'},
};
export const useStyles=()=>useContext(Night)?darkStyles:styles;
