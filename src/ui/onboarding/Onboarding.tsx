import { useEffect, useState } from 'react';
import { Alert, BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppSession } from '../../accounts/AppSession';
import { EmailAuthForm, type AuthMode } from '../account/EmailAuthForm';
import { SourceCard } from '../sources/SourceCard';
import { statusLabel } from '../../sources/present';
import { Bullet, Button, Card, Glyph, palette } from '../kit';

type Step = 'welcome' | 'account' | 'email' | 'sources' | 'done';
const ORDER: Step[] = ['welcome', 'account', 'sources', 'done'];

function Progress({ step }: { step: Step }) {
  const index = ORDER.indexOf(step === 'email' ? 'account' : step);
  return <View style={{ flexDirection: 'row', gap: 6 }} accessible accessibilityLabel={`Step ${index + 1} of ${ORDER.length}`}>
    {ORDER.map((item, i) => <View key={item} style={{ height: 5, flex: 1, borderRadius: 3, backgroundColor: i <= index ? palette.green : palette.line }} />)}
  </View>;
}

function Choice({ title, body, badge, onPress, letter }: { title: string; body: string; badge?: string; onPress: () => void; letter: string }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${body}`} onPress={onPress}
    style={({ pressed }) => [{ backgroundColor: palette.white, borderRadius: 20, borderWidth: 1, borderColor: badge ? palette.green : palette.line, padding: 16, flexDirection: 'row', gap: 14, alignItems: 'center' }, pressed && { backgroundColor: palette.greenSoft }]}>
    <Glyph letter={letter} tone={badge ? 'good' : 'neutral'} />
    <View style={{ flex: 1, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Text style={{ fontSize: 17, fontWeight: '700', color: palette.ink }}>{title}</Text>
        {badge && <Text style={{ fontSize: 11.5, fontWeight: '800', color: palette.green, backgroundColor: palette.greenSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' }}>{badge}</Text>}
      </View>
      <Text style={{ fontSize: 14, lineHeight: 20, color: palette.muted }}>{body}</Text>
    </View>
    <Text style={{ fontSize: 24, color: palette.muted }}>›</Text>
  </Pressable>;
}

export function Onboarding() {
  const session = useAppSession();
  const [step, setStep] = useState<Step>('welcome');
  const [authMode, setAuthMode] = useState<AuthMode>('register');
  const [finishing, setFinishing] = useState(false);

  const back = () => {
    if (step === 'email') { setStep('account'); return true; }
    const i = ORDER.indexOf(step);
    if (i > 0) { setStep(ORDER[i - 1]!); return true; }
    return false;
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', back);
    return () => sub.remove();
  });

  const finish = async () => { setFinishing(true); await session.completeOnboarding(); };
  const connected = (['sms', 'gmail'] as const).filter(kind => session.sources[kind]?.enabled);

  return <SafeAreaView style={{ flex: 1, backgroundColor: palette.paper }}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingHorizontal: 22, paddingTop: 12, gap: 14, flexDirection: 'row', alignItems: 'center' }}>
        {step !== 'welcome'
          ? <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={14} onPress={back} style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}><Text style={{ color: palette.green, fontWeight: '700', fontSize: 16 }}>‹ Back</Text></Pressable>
          : <View style={{ minHeight: 44 }} />}
        <View style={{ flex: 1 }}><Progress step={step} /></View>
      </View>
      <ScrollView key={step} contentContainerStyle={{ padding: 22, gap: 18, paddingBottom: 40, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        {step === 'welcome' && <>
          <View style={{ gap: 10, marginTop: 24 }}>
            <Text style={{ color: palette.green, fontWeight: '800', letterSpacing: 2, fontSize: 12 }}>SPENDI</Text>
            <Text accessibilityRole="header" style={{ fontSize: 38, lineHeight: 44, fontWeight: '800', color: palette.ink, letterSpacing: -1.2 }}>Your money.{'\n'}One story.</Text>
            <Text style={{ fontSize: 16.5, lineHeight: 24, color: palette.muted }}>See where money goes, what you can spend today and whether you’re on track for your next big bill.</Text>
          </View>
          <Card style={{ gap: 16 }}>
            <Bullet title="Private by default" body="Your records stay on this phone. No bank login, no uploads." />
            <Bullet title="Never moves money" body="Spendi records transactions without access to your bank login." />
            <Bullet title="You stay in control" body="Connect SMS or Gmail only if you want to, and disconnect any time." />
          </Card>
          <View style={{ flex: 1 }} />
          <Button label="Get started" onPress={() => setStep('account')} />
        </>}

        {step === 'account' && <>
          <View style={{ gap: 8 }}>
            <Text accessibilityRole="header" style={{ fontSize: 28, fontWeight: '800', color: palette.ink, letterSpacing: -0.8 }}>How would you like to start?</Text>
            <Text style={{ fontSize: 15.5, lineHeight: 23, color: palette.muted }}>Your ledger works offline either way. You can create an account later in Settings.</Text>
          </View>
          <Choice letter="→" title="Continue as guest" badge="NO SIGN-UP" body="Start right away. Your ledger lives only on this phone."
            onPress={() => { void session.auth.continueAsGuest().then(() => setStep('sources')).catch(() => Alert.alert('Could not switch profiles', 'Please try again.')); }} />
          <Choice letter="@" title="Create an account" body="Keep a separate, password-protected profile on this phone."
            onPress={() => { setAuthMode('register'); setStep('email'); }} />
          <Choice letter="✓" title="I already have an account" body="Sign in to an account created on this phone."
            onPress={() => { setAuthMode('signIn'); setStep('email'); }} />
        </>}

        {step === 'email' && <>
          <Text accessibilityRole="header" style={{ fontSize: 28, fontWeight: '800', color: palette.ink, letterSpacing: -0.8 }}>{authMode === 'register' ? 'Create your account' : 'Welcome back'}</Text>
          <EmailAuthForm initialMode={authMode} onDone={() => setStep('sources')} onCancel={() => setStep('account')} />
        </>}

        {step === 'sources' && <>
          <View style={{ gap: 8 }}>
            <Text accessibilityRole="header" style={{ fontSize: 28, fontWeight: '800', color: palette.ink, letterSpacing: -0.8 }}>Bring in your transactions</Text>
            <Text style={{ fontSize: 15.5, lineHeight: 23, color: palette.muted }}>Optional. Spendi can pick up bank alerts automatically. Each source asks separately, and we explain every permission first.</Text>
          </View>
          <SourceCard kind="sms" view={session.sources.sms} compact />
          <SourceCard kind="gmail" view={session.sources.gmail} compact />
          <Text style={{ fontSize: 13.5, lineHeight: 19, color: palette.muted }}>You can always add transactions by hand.</Text>
          <View style={{ flex: 1 }} />
          <Button label={connected.length ? 'Continue' : 'Skip for now'} variant={connected.length ? 'primary' : 'secondary'} onPress={() => setStep('done')} />
        </>}

        {step === 'done' && <>
          <View style={{ gap: 10, marginTop: 24 }}>
            <Glyph letter="✓" size={64} />
            <Text accessibilityRole="header" style={{ fontSize: 30, fontWeight: '800', color: palette.ink, letterSpacing: -0.8 }}>You’re all set</Text>
          </View>
          <Card style={{ gap: 14 }}>
            <Bullet title={session.account.kind === 'guest' ? 'Guest ledger' : session.account.email ?? 'Email account'}
              body={session.account.kind === 'guest' ? 'Stored on this phone. Add an email account any time in Settings.' : 'Signed in on this phone. Sign out any time in Settings.'} />
            <Bullet title="Sources" tone={connected.length ? 'good' : 'neutral'}
              body={(['sms', 'gmail'] as const).map(kind => `${kind === 'sms' ? 'SMS' : 'Gmail'}: ${statusLabel(session.sources[kind]?.status ?? 'not_connected').label}`).join(' · ') + '. Manage them in Settings.'} />
          </Card>
          <View style={{ flex: 1 }} />
          <Button label="Open Spendi" busy={finishing} onPress={() => { void finish(); }} />
        </>}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
