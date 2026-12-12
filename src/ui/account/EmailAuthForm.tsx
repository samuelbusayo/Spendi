import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { AuthError, isValidEmail, passwordProblem } from '../../accounts/auth';
import { useAppSession } from '../../accounts/AppSession';
import { Banner, Button, Field, palette } from '../kit';

export type AuthMode = 'register' | 'signIn';

/** Optional email account. Works offline: the account lives on this device. */
export function EmailAuthForm({ initialMode = 'register', onDone, onCancel }: { initialMode?: AuthMode; onDone: () => void; onCancel?: () => void }) {
  const { auth } = useAppSession();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; confirm?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const register = mode === 'register';

  async function submit() {
    if (busyRef.current) return;
    const next: typeof errors = {};
    if (!isValidEmail(email)) next.email = 'Enter a valid email address.';
    if (register) {
      const problem = passwordProblem(password);
      if (problem) next.password = problem;
      if (confirm !== password) next.confirm = 'Passwords do not match.';
    } else if (!password) next.password = 'Enter your password.';
    setErrors(next);
    if (Object.keys(next).length) return;
    busyRef.current = true; setBusy(true);
    try {
      if (register) await auth.register(email, password); else await auth.signIn(email, password);
      setPassword(''); setConfirm('');
      onDone();
    } catch (error) {
      if (error instanceof AuthError && error.code === 'exists') setErrors({ email: error.message });
      else setErrors({ form: error instanceof AuthError ? error.message : 'Something went wrong. Try again.' });
    } finally { busyRef.current = false; setBusy(false); }
  }

  function switchMode(next: AuthMode) { setMode(next); setErrors({}); setConfirm(''); }

  return <View style={{ gap: 16 }}>
    <View style={{ flexDirection: 'row', backgroundColor: palette.graySoft, borderRadius: 14, padding: 4 }} accessibilityRole="tablist">
      {(['register', 'signIn'] as const).map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: mode === value }} disabled={busy}
        onPress={() => switchMode(value)} style={{ flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === value ? palette.white : 'transparent' }}>
        <Text style={{ fontWeight: '700', color: mode === value ? palette.ink : palette.muted }}>{value === 'register' ? 'Create account' : 'Sign in'}</Text>
      </Pressable>)}
    </View>
    <Field label="Email" value={email} onChangeText={setEmail} error={errors.email} editable={!busy}
      autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" inputMode="email" returnKeyType="next" placeholder="you@example.com" />
    <Field label="Password" secure value={password} onChangeText={setPassword} error={errors.password} editable={!busy}
      autoCapitalize="none" autoCorrect={false} autoComplete={register ? 'new-password' : 'current-password'} textContentType={register ? 'newPassword' : 'password'}
      hint={register ? 'At least 8 characters, mixing letters with numbers or symbols.' : undefined} returnKeyType={register ? 'next' : 'go'} onSubmitEditing={register ? undefined : () => { void submit(); }} />
    {register && <Field label="Confirm password" secure value={confirm} onChangeText={setConfirm} error={errors.confirm} editable={!busy}
      autoCapitalize="none" autoCorrect={false} autoComplete="new-password" returnKeyType="go" onSubmitEditing={() => { void submit(); }} />}
    {errors.form && <Banner tone="bad" title={register ? 'Account not created' : 'Could not sign in'} body={errors.form} />}
    <Text style={{ color: palette.muted, fontSize: 13.5, lineHeight: 19 }}>
      {register
        ? 'Your account and its records stay on this phone — no internet needed. Guest records remain in the guest profile and are not merged.'
        : 'Signing in switches to that account’s records on this phone. Sign out any time to return to the guest ledger.'}
    </Text>
    <Button label={register ? 'Create account' : 'Sign in'} busy={busy} onPress={() => { void submit(); }} />
    {onCancel && <Button label="Cancel" variant="ghost" disabled={busy} onPress={onCancel} />}
  </View>;
}
