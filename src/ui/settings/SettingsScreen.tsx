import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { useAppSession } from '../../accounts/AppSession';
import { PREF } from '../../settings/preferences';
import { openAppSettings } from '../../sources/androidSmsPermission';
import { SOURCE_COPY, statusLabel } from '../../sources/present';
import { EmailAuthForm, type AuthMode } from '../account/EmailAuthForm';
import { SourceCard } from '../sources/SourceCard';
import { Banner, Bullet, Button, Card, Divider, Glyph, ListRow, Pill, SectionTitle, Sheet, Toggle, k, palette } from '../kit';

export interface LedgerStats { transactions: number; accounts: number; needsReview: number }

function AccountCard({ onAuth }: { onAuth: (mode: AuthMode) => void }) {
  const { account, auth } = useAppSession();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed,setFailed]=useState(false);
  const guest = account.kind === 'guest';
  return <Card>
    <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
      <Glyph letter={guest ? 'G' : (account.email?.[0] ?? '@').toUpperCase()} tone={guest ? 'neutral' : 'good'} size={52} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ fontSize: 18, fontWeight: '700', color: palette.ink }} numberOfLines={1}>{guest ? 'Guest' : account.email}</Text>
        <Pill label={guest ? 'Offline guest' : account.google?'Google account · this phone':'Email account · this phone'} tone={guest ? 'neutral' : 'good'} />
      </View>
    </View>
    <Text style={{ color: palette.muted, fontSize: 14.5, lineHeight: 21 }}>
      {guest
        ? 'Track spending without an account. Create one to keep a separate, password-protected profile on this phone.'
        : 'Your records are kept separately from the guest ledger on this phone. Signing out keeps them safe for next time.'}
    </Text>
    {guest
      ? <View style={{ gap: 8 }}>
          <Button label="Create account" onPress={() => onAuth('register')} />
          <Button label="Sign in" variant="secondary" onPress={() => onAuth('signIn')} />
        </View>
      : <Button label="Sign out" variant="secondary" onPress={() => setConfirm(true)} />}
    {failed&&<Banner tone="bad" title="Could not sign out" body="Please try again."/>}
    <Sheet visible={confirm} dismissable={!busy} onClose={() => { if (!busy) setConfirm(false); }} title="Sign out?">
      <Text style={{ color: palette.muted, fontSize: 15, lineHeight: 22 }}>You’ll return to the guest ledger. This account’s transactions, goals and connected sources stay on this phone and come back when you sign in again.</Text>
      <Button label="Sign out" variant="danger" busy={busy} onPress={() => { setBusy(true); setFailed(false); void auth.signOut().catch(() => setFailed(true)).finally(() => { setBusy(false); setConfirm(false); }); }} />
      <Button label="Cancel" variant="ghost" disabled={busy} onPress={() => setConfirm(false)} />
    </Sheet>
  </Card>;
}

export function PermissionsPanel({ onClose }: { onClose: () => void }) {
  const { sources } = useAppSession();
  const [failed,setFailed]=useState(false);
  return <ScrollView style={{ flex: 1, backgroundColor: palette.paper }} contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
    <Button label="‹ Back to settings" variant="ghost" onPress={onClose} />
    <Text accessibilityRole="header" style={{ fontSize: 26, fontWeight: '800', color: palette.ink, letterSpacing: -0.6 }}>Permissions, explained</Text>
    <View style={{ gap: 18 }}>
      {(['gmail'] as const).map(kind => {
        const view = sources[kind];
        const status = statusLabel(view?.status ?? 'not_connected');
        return <View key={kind} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontSize: 17, fontWeight: '700', color: palette.ink }}>{SOURCE_COPY[kind].name}</Text>
            <Pill label={status.label} tone={status.tone} />
          </View>
          <Bullet title="Reads" body={SOURCE_COPY[kind].reads} />
          <Bullet title="Never" body={SOURCE_COPY[kind].never} />
          <Bullet title="Revoke" body={SOURCE_COPY[kind].revoke} tone="warn" />
        </View>;
      })}
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 17, fontWeight: '700', color: palette.ink }}>Notifications</Text>
        <Bullet title="Used for" body="Future reminders for missing descriptions and goal progress." />
        <Bullet title="If declined" body="Nothing breaks. Reminders stay inside the app’s review inbox." tone="busy" />
      </View>
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 17, fontWeight: '700', color: palette.ink }}>Display over other apps</Text>
        <Bullet title="Used for" body="Optional Home Screen cards. Turn them on in Settings → Notifications." />
        <Bullet title="Never" body="Spendi cannot see or read what is on your screen." />
        <Bullet title="If declined" body="The same reminders stay inside Spendi." tone="busy" />
      </View>
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 17, fontWeight: '700', color: palette.ink }}>Never requested</Text>
        <Text style={{ color: palette.muted, fontSize: 14, lineHeight: 20 }}>Bank logins, card details, contacts, location or the ability to move money.</Text>
      </View>
    </View>
    <Button label="Open Android app settings" variant="secondary" onPress={() => { void openAppSettings().catch(() => setFailed(true)); }} />
    {failed&&<Text accessibilityRole="alert">Open Settings → Apps → Spendi → Permissions on your phone.</Text>}
    <Button label="Done" onPress={onClose} />
  </ScrollView>;
}

/** C1 + C6 settings: account, sources, privacy and local data. */
export function SettingsScreen({ stats }: { stats: LedgerStats }) {
  const session = useAppSession();
  const { account, sources, preferences } = session;
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [permissions, setPermissions] = useState(false);
  const [hideAmounts, setHideAmounts] = useState(true);
  const [reset, setReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void preferences.get(account.profileId, PREF.hideNotificationAmounts, true).then(value => { if (live) setHideAmounts(value); }).catch(() => undefined);
    return () => { live = false; };
  }, [preferences, account.profileId]);

  if (permissions) return <PermissionsPanel onClose={() => setPermissions(false)} />;
  const attention = (['gmail'] as const).filter(kind => ['revoked', 'expired', 'error'].includes(sources[kind]?.status ?? ''));

  return <ScrollView style={{ flex: 1, backgroundColor: palette.paper }} contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 48 }}>
    <View style={{ gap: 4, marginBottom: 4 }}>
      <Text style={{ color: palette.green, fontWeight: '800', letterSpacing: 2, fontSize: 12 }}>SETTINGS</Text>
      <Text accessibilityRole="header" style={{ fontSize: 30, fontWeight: '800', color: palette.ink, letterSpacing: -0.8 }}>You’re in control</Text>
    </View>
    {notice && <Banner tone="good" title={notice} />}
    {attention.length > 0 && <Banner tone="warn" title="A source needs attention"
      body={attention.map(kind => `${SOURCE_COPY[kind].short}: ${statusLabel(sources[kind]!.status).label}`).join(' · ') + '. Records already saved are safe.'} />}

    <SectionTitle>Account</SectionTitle>
    <AccountCard onAuth={setAuthMode} />

    <SectionTitle>Data sources</SectionTitle>

    <SourceCard kind="gmail" view={sources.gmail} />
    <View style={k.group}>
      <ListRow title="Manual entries" detail="Always on. Add a transaction from Home." right={<Pill label="On" tone="good" />} />
    </View>

    <SectionTitle>Privacy</SectionTitle>
    <View style={k.group}>
      <Toggle label="Hide amounts on lock screen" detail="Notifications say “New transaction to review” without showing money." value={hideAmounts}
        onChange={value => { setHideAmounts(value); void preferences.set(account.profileId, PREF.hideNotificationAmounts, value).catch(() => setHideAmounts(!value)); }} />
      <Divider />
      <ListRow title="Permissions, explained" detail="What each permission reads, never reads, and how to revoke it." onPress={() => setPermissions(true)} />
    </View>

    <SectionTitle>Your data</SectionTitle>
    <View style={k.group}>
      <ListRow title="Stored on this phone" detail={`${stats.transactions} transactions · ${stats.accounts} accounts · ${stats.needsReview} to review`} />
      <Divider />
      <ListRow title="Time zone" detail="Africa/Lagos" />
      <Divider />
      <ListRow title="Reset sample data" detail="Remove sample imports from this profile. Keep personal entries and live connections."
        onPress={()=>{setResetError(false);setReset(true)}}/>
      <Sheet visible={reset} dismissable={!resetting} title="Reset sample data?" onClose={()=>setReset(false)}>
        <Text style={k.rowDetail}>Only transactions supported solely by sample imports will be deleted, including any edits to them.</Text>
        {resetError&&<Banner tone="bad" title="Could not reset samples" body="Your records were kept. Please try again."/>}
        <Button label="Reset samples" variant="danger" busy={resetting} onPress={async()=>{
          setResetting(true);setResetError(false);
          try{
            const count=await session.resetSamples();
            setNotice(count?`Removed ${count} sample transactions.`:'No sample-only transactions to remove.');
            setReset(false);
          }catch{setResetError(true)}finally{setResetting(false)}
        }}/>
        <Button label="Cancel" variant="ghost" disabled={resetting} onPress={()=>setReset(false)}/>
      </Sheet>
      <Divider />
      <ListRow title="Backups"  detail="Not available yet. Uninstalling Spendi or clearing its storage deletes local records." />
    </View>

    <SectionTitle>About</SectionTitle>
    <View style={k.group}>
      <ListRow title="Replay introduction" detail="See the welcome and connection steps again." onPress={() => { void session.restartOnboarding(); }} />
      <Divider />
      <ListRow title="Spendi never moves money" detail="No bank logins or payment access. Insights are calculated here. Optional AI uses summaries, known merchant names and recent gists. Chat also sends your messages." />
    </View>

    <Sheet visible={authMode !== null} onClose={() => setAuthMode(null)} title={authMode === 'signIn' ? 'Sign in' : 'Create account'}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          {authMode && <EmailAuthForm initialMode={authMode} onCancel={() => setAuthMode(null)}
            onDone={() => { setAuthMode(null); setNotice('Signed in. You’re now viewing this account’s records.'); }} />}
        </ScrollView>
      </KeyboardAvoidingView>
    </Sheet>
  </ScrollView>;
}
