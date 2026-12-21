// Installable web build (PWA) for iPhone, iPad and desktop browsers.
// Runs the same app as Android with the ledger in the browser's private storage (SQLite on OPFS).
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { SpendiRoot } from '../root/SpendiApp';
import { Wordmark } from '../ui/Splash';
import { colors as c, type as font } from '../ui/theme';
import { InstallGuide } from './InstallPanel';
import { InstallNudge } from './InstallNudge';
import { ensureIsolation, holdLedgerLock, persistStorage, registerServiceWorker } from './pwa';

type Gate = 'checking' | 'ready' | 'isolation' | 'busy' | 'unsupported';

const shell = { install: <InstallGuide />, overlay: <InstallNudge /> };

function supported() {
  return typeof Worker === 'function' && typeof WebAssembly === 'object'
    && typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory;
}

async function check(): Promise<Gate> {
  if (!supported()) return 'unsupported';
  const isolation = await ensureIsolation();
  if (isolation === 'reloading') return 'checking';
  if (isolation === 'blocked') return 'isolation';
  if (!await holdLedgerLock()) return 'busy';
  void persistStorage();
  return 'ready';
}

const copy: Record<Exclude<Gate, 'checking' | 'ready'>, [string, string]> = {
  isolation: ['Storage is blocked here', 'Spendi keeps your ledger in private browser storage, which this page could not enable. Reload once. If it keeps happening, open Spendi in Safari or Chrome.'],
  busy: ['Spendi is open elsewhere', 'Your ledger can be open in one tab or window at a time. Close the other one, then try again.'],
  unsupported: ['Update your browser', 'Spendi needs private browser storage. Use iOS 16.4 or later, or a current Chrome, Edge, Firefox or Safari, outside private browsing.'],
};

export default function SpendiWeb() {
  const [gate, setGate] = useState<Gate>('checking');
  const run = useCallback(() => {
    setGate('checking');
    void check().then(setGate).catch(() => setGate('unsupported'));
  }, []);
  useEffect(run, [run]);
  // Isolated pages register the worker for offline use; the isolation check registers it otherwise.
  useEffect(() => { if (gate === 'ready') void registerServiceWorker(); }, [gate]);

  if (gate === 'ready') return <SpendiRoot shell={shell} />;
  return <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: c.night }}>
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 18, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      <Wordmark size={34} />
      {gate === 'checking'
        ? <><ActivityIndicator color={c.lime} /><Text style={[font.body, { color: c.nightMuted }]}>Opening your ledger…</Text></>
        : <>
          <Text accessibilityRole="header" style={[font.headline, { color: c.paper }]}>{copy[gate][0]}</Text>
          <Text style={[font.body, { color: c.nightMuted }]}>{copy[gate][1]} Your saved records have not been changed.</Text>
          <Pressable accessibilityRole="button" onPress={() => gate === 'isolation' ? window.location.reload() : run()}
            style={({ pressed }) => [{ minHeight: 52, borderRadius: 999, backgroundColor: c.lime, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 }, pressed && { transform: [{ scale: 0.97 }] }]}>
            <Text style={[font.row, { color: c.ink, fontWeight: '700' }]}>{gate === 'isolation' ? 'Reload' : 'Try again'}</Text>
          </Pressable>
        </>}
    </View>
  </SafeAreaView></SafeAreaProvider>;
}
