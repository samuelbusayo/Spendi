import {managedMail,processing} from '../../privacy';
import {Privacy} from '../Privacy';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useAppSession } from '../../accounts/AppSession';
import { openAppSettings } from '../../sources/androidSmsPermission';
import { ACTION_LABEL, formatSyncTime, presentSource, SOURCE_COPY, type SourceAction } from '../../sources/present';
import type { ConnectableSourceKind, SourceView } from '../../sources/types';
import { Banner, Bullet, Button, Card, Glyph, Pill, Sheet, Toggle, palette } from '../kit';

/** Explains a permission before the OS/OAuth prompt so the request is never a surprise. */
export function PermissionSheet({ kind, visible, onAllow, onClose }: { kind: ConnectableSourceKind; visible: boolean; onAllow: () => void; onClose: () => void }) {
  const [agreed,agree]=useState(false);
  const copy = SOURCE_COPY[kind];
  return <Sheet visible={visible} onClose={onClose} title={`Connect ${copy.name}`}>
    <ScrollView contentContainerStyle={{ gap: 16 }} style={{ flexGrow: 0 }}>
      <Text style={{ color: palette.muted, fontSize: 15, lineHeight: 22 }}>
        {kind === 'sms'
          ? 'Android will ask to let Spendi read SMS. Here is exactly what that means.'
          : managedMail?'Connecting replaces your current Gmail connection across devices. Return after consent.':'Google will ask you to allow read-only Gmail access. Here is exactly what that means.'}
      </Text>
      <Bullet title="What Spendi reads" body={copy.reads} />
      <Bullet title="What Spendi never does" body={copy.never} />
      <Bullet title="Where data lives" body={kind==="gmail"&&managedMail?processing:"Transactions are saved on this phone. Spendi never moves money."} tone="busy" />
      <Privacy/>
      <Bullet title="Changing your mind" body={copy.revoke} tone="warn" />
      {kind === 'sms' && <Text style={{ color: palette.muted, fontSize: 13, lineHeight: 19 }}>If you decline, Spendi keeps working with manual entries.</Text>}
    </ScrollView>
    <Toggle label="I understand this access" detail="I can disconnect at any time." value={agreed} onChange={agree}/>
    <Button disabled={!agreed} label={kind === 'sms' ? 'Continue to Android permission' : 'Continue to Google sign-in'} onPress={()=>{agree(false);onAllow()}} />
    <Button label="Not now" variant="ghost" onPress={()=>{agree(false);onClose()}} />
  </Sheet>;
}

function ConfirmSheet({ kind, mode, visible, recordCount, onConfirm, onClose }: {
  kind: ConnectableSourceKind; mode: 'disconnect' | 'reset'; visible: boolean; recordCount: number;
  onConfirm: (removeRecords: boolean) => Promise<void>; onClose: () => void;
}) {
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = SOURCE_COPY[kind].short;
  const disconnect = mode === 'disconnect';
  return <Sheet visible={visible} onClose={() => { if (!busy) onClose(); }} dismissable={!busy} title={disconnect ? `Disconnect ${name}?` : `Reset ${name} sync?`}>
    <Text style={{ color: palette.muted, fontSize: 15, lineHeight: 22 }}>
      {disconnect
        ? `Spendi stops reading ${name} immediately${kind === 'gmail' ? ' and requests disconnection. Check your Google Account connections to revoke access' : ''}. You can reconnect later; it will rescan recent alerts.`
        : `Spendi forgets where it stopped and rescans recent ${name} alerts. Transactions already saved are recognised and not duplicated.`}
    </Text>
    {recordCount > 0 && <View style={{ backgroundColor: palette.white, borderRadius: 16, borderWidth: 1, borderColor: palette.line }}>
      <Toggle label={`Also remove ${recordCount} imported ${recordCount === 1 ? 'record' : 'records'}`} value={remove} onChange={setRemove} disabled={busy}
        detail={`Deletes transactions found only through ${name}, including edits you made to them. Transactions confirmed by another source stay.`} />
    </View>}
    <Button label={disconnect ? 'Disconnect' : 'Reset & rescan'} variant={disconnect || remove ? 'danger' : 'primary'} busy={busy}
      onPress={() => { setBusy(true); void onConfirm(remove).finally(() => { setBusy(false); setRemove(false); }); }} />
    <Button label="Cancel" variant="ghost" disabled={busy} onPress={onClose} />
  </Sheet>;
}

export function SourceCard({ kind, view, compact }: { kind: ConnectableSourceKind; view: SourceView | null; compact?: boolean }) {
  const session = useAppSession();
  const [explain, setExplain] = useState(false);
  const [confirm, setConfirm] = useState<'disconnect' | 'reset' | null>(null);
  const [recordCount, setRecordCount] = useState(0);
  const [message, setMessage] = useState<{ tone: 'good' | 'warn' | 'bad'; text: string } | null>(null);
  const [pending, setPending] = useState<SourceAction | null>(null);
  const copy = SOURCE_COPY[kind];

  if (!view) return <Card><Text style={{ color: palette.muted }}>Loading {copy.name}…</Text></Card>;
  const p = presentSource(view);
  const busy = pending !== null || view.status === 'syncing' || view.status === 'connecting';

  async function run(action: 'connect' | 'sync' | 'retry') {
    setPending(action); setMessage(null);
    try {
      const outcome = await session.runSource(kind, action);
      if (!outcome.ok && outcome.status === 'not_connected') setMessage({ tone: 'warn', text: outcome.message });
    } catch {
      setMessage({ tone: 'bad', text: 'Something went wrong. Your saved records are safe.' });
    } finally { setPending(null); }
  }

  async function openConfirm(mode: 'disconnect' | 'reset') {
    const sourceId = view?.sourceId;
    setRecordCount(sourceId ? await session.countSourceRecords(sourceId).catch(() => 0) : 0);
    setConfirm(mode);
  }

  function act(action: SourceAction) {
    switch (action) {
      case 'connect': case 'reconnect':
        setExplain(true); return;
      case 'sync': void run('sync'); return;
      case 'retry': if (view?.enabled) void run('retry'); else setExplain(true); return;
      case 'open_settings':
        void openAppSettings().catch(() => setMessage({ tone: 'warn', text: 'Open Settings › Apps › Spendi › Permissions to allow access.' }));
        return;
      case 'disconnect': case 'reset': void openConfirm(action); return;
    }
  }

  const synced = formatSyncTime(view.lastSyncAt);
  return <Card>
    <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
      <Glyph letter={kind === 'sms' ? 'S' : 'G'} tone={p.tone === 'good' ? 'good' : p.tone === 'bad' ? 'bad' : p.tone === 'warn' ? 'warn' : 'neutral'} />
      <View style={{ flex: 1, gap: 6 }}>
        <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: '700', color: palette.ink }}>{copy.name}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Pill label={view.status === 'syncing' || pending === 'sync' || pending === 'retry' ? 'Syncing' : pending === 'connect' ? 'Waiting for permission' : p.label} tone={pending ? 'busy' : p.tone} />
          {view.simulated && <Pill label="Simulated" tone="warn" />}
        </View>
      </View>
    </View>
    <Text style={{ color: palette.ink, fontSize: 14.5, lineHeight: 21 }}>{p.detail}</Text>
    {!compact && view.status !== 'unavailable' && (view.lastSyncAt || view.lastAttemptAt) && <View style={{ gap: 2 }}>
      <Text style={{ color: palette.muted, fontSize: 13 }}>Last successful sync · {synced}</Text>
      {view.status === 'error' && view.lastAttemptAt && <Text style={{ color: palette.muted, fontSize: 13 }}>Last attempt · {formatSyncTime(view.lastAttemptAt)}</Text>}
    </View>}
    {message && <Banner tone={message.tone} title={message.tone === 'bad' ? 'Not completed' : 'Heads up'} body={message.text} />}
    {(p.primary || (!compact && p.secondary.length > 0)) && <View style={{ gap: 8 }}>
      {p.primary && <Button label={ACTION_LABEL[p.primary]} busy={pending !== null && pending !== 'connect'} disabled={busy} onPress={() => act(p.primary!)} />}
      {!compact && p.secondary.length > 0 && <View style={{ flexDirection: 'row', gap: 8 }}>
        {p.secondary.map(action => <Button key={action} style={{ flex: 1 }} variant="secondary" label={ACTION_LABEL[action]} disabled={pending !== null && action !== 'disconnect'} onPress={() => act(action)} />)}
      </View>}
    </View>}
    <PermissionSheet kind={kind} visible={explain} onClose={() => setExplain(false)} onAllow={() => { setExplain(false); void run('connect'); }} />
    {confirm && <ConfirmSheet kind={kind} mode={confirm} visible recordCount={recordCount} onClose={() => setConfirm(null)}
      onConfirm={async remove => {
        try {
          if (confirm === 'disconnect') {
            const result = await session.disconnectSource(kind, remove);
            setMessage(result.revokeFailed
              ? { tone: 'warn', text: `Spendi stopped reading ${copy.short}, but could not confirm disconnection. Remove the connection in your Google Account and retry.` }
              : { tone: 'good', text: `${copy.short} disconnected${result.removed ? ` and ${result.removed} imported records removed` : ''}.` });
          } else {
            const result = await session.resetSource(kind, remove);
            setMessage({ tone: result.outcome && !result.outcome.ok ? 'warn' : 'good', text: result.outcome && !result.outcome.ok ? result.outcome.message : `Sync reset${result.removed ? `, ${result.removed} records removed` : ''}. Recent alerts were rescanned.` });
          }
        } catch {
          setMessage({ tone: 'bad', text: 'Could not finish. Check the source status and try again.' });
        } finally { setConfirm(null); }
      }} />}
  </Card>;
}
