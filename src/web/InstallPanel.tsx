import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import Share from 'lucide-react-native/icons/share';
import SquarePlus from 'lucide-react-native/icons/square-plus';
import House from 'lucide-react-native/icons/house';
import Check from 'lucide-react-native/icons/check';
import { Button } from '../ui/kit';
import { Wash } from '../ui/Visuals';
import { colors as c, type as font } from '../ui/theme';
import { installRoute, onInstallChange, requestInstall, storagePersisted, type InstallRoute } from './pwa';

export function useInstallRoute(): InstallRoute {
  const [route, setRoute] = useState<InstallRoute>(installRoute);
  useEffect(() => onInstallChange(() => setRoute(installRoute())), []);
  return route;
}

function Step({ n, icon, title, detail }: { n: number; icon: React.ReactNode; title: string; detail?: string }) {
  return <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 48 }}>
    <View accessible={false} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.washSage, alignItems: 'center', justifyContent: 'center' }}>{icon}</View>
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={[font.row, { color: c.ink }]}>{n}. {title}</Text>
      {detail ? <Text style={[font.meta, { color: c.muted }]}>{detail}</Text> : null}
    </View>
  </View>;
}

/** Install guidance for the web build. Shown in Settings and, once, as a sheet on first visit. */
export function InstallGuide({ compact = false }: { compact?: boolean }) {
  const route = useInstallRoute();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => { void storagePersisted().then(setPersisted); }, [route]);

  if (route === 'installed') return <Wash tint={c.washSage}>
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
      <View style={{ backgroundColor: c.good, borderRadius: 14, padding: 4 }}><Check size={16} color={c.card} /></View>
      <Text style={[font.section, { color: c.ink, flex: 1 }]}>Spendi is on your Home Screen</Text>
    </View>
    <Text style={[font.body, { color: c.muted }]}>Your ledger stays in this app on this device. It works offline.{persisted === false ? ' Open Spendi regularly so your browser keeps its storage.' : ''}</Text>
  </Wash>;

  return <View style={{ gap: 12 }}>
    <Wash tint={c.washLime}>
      <Text style={[font.section, { color: c.ink }]}>Add Spendi to your Home Screen</Text>
      <Text style={[font.body, { color: c.muted }]}>It opens full screen, works offline and keeps your ledger on this device.</Text>
      {/* iOS gives Home Screen web apps their own storage, so records made in Safari stay in Safari. */}
      {route === 'share' && <Text style={[font.body, { color: c.ink }]}>Install before you add records. The Home Screen app keeps its own storage, separate from Safari.</Text>}
    </Wash>
    {route === 'share' && <View style={{ backgroundColor: c.card, borderRadius: 18, borderWidth: 1, borderColor: c.hairline, padding: 14, gap: 4 }}>
      <Step n={1} icon={<Share size={18} color={c.ink} />} title="Tap Share" detail="In Safari, it's in the toolbar or the ••• menu." />
      <Step n={2} icon={<SquarePlus size={18} color={c.ink} />} title="Choose Add to Home Screen" detail="Scroll the list if you don't see it." />
      <Step n={3} icon={<House size={18} color={c.ink} />} title="Tap Add, then open Spendi" detail="Leave Open as Web App on." />
    </View>}
    {route === 'prompt' && <>
      <Button label="Install Spendi" busy={busy} onPress={() => {
        setBusy(true); setStatus('');
        // Called straight from the press so the browser sees the user's tap.
        void requestInstall().then(outcome => setStatus(
          outcome === 'installed' ? 'Spendi is installed. Open it from your Home Screen or app list.'
            : outcome === 'dismissed' ? 'Installation cancelled. You can install later from Settings.'
              : 'Installation could not start. Use your browser menu to install Spendi.',
        )).finally(() => setBusy(false));
      }} />
      {!!status && <Text accessibilityRole="alert" style={[font.body, { color: c.ink }]}>{status}</Text>}
    </>}
    {route === 'none' && !compact && <Text style={[font.body, { color: c.muted }]}>This browser doesn't offer installation. Spendi still works here; open it in Safari on iPhone, or Chrome or Edge elsewhere, to install it.</Text>}
  </View>;
}
