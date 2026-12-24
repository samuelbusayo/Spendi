import {managedMail,privacyPolicy} from '../../privacy';
import { useRef, useState } from 'react';
import { Image, Platform, useWindowDimensions, ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { AuthError, isValidEmail, passwordProblem } from '../../accounts/auth';
import { useAppSession } from '../../accounts/AppSession';

function AccountMark({size}:{size:number}){
  return <Image source={require('../../../assets/spendi-logo.jpg')} accessible={false} style={{width:size,height:size,borderRadius:size/2}}/>;
}
export type AuthMode = 'register' | 'signIn';

export type Prefill = {first?:string;last?:string;phone?:string;email?:string;google?:boolean};
function useFormSize(){
  const {height,width,fontScale}=useWindowDimensions();
  const {top,bottom}=useSafeAreaInsets();
  const room=(height-top-bottom)/Math.max(1,fontScale);
  return {compact:room<850,short:room<690,wide:room<520&&width>=540};
}
type FormProps = { onGuest?: () => void; initialMode?: AuthMode; onDone: (data?:Prefill) => void; onCancel?: () => void };
type FormAuth = {
  register: (email: string, password: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<Prefill>;
  google: () => Promise<Prefill>;
  /** Resolves to the replacement recovery code, or null if it could not be saved. */
  resetPassword: (email: string, recoveryCode: string, nextPassword: string) => Promise<string | null>;
};

/** Email account. Works offline: the account lives on this device. */
export function EmailAuthForm(props: FormProps) {
  const { auth } = useAppSession();
  return <AccountForm {...props} auth={auth} />;
}

/** Same screens with simulated actions, for the web design preview. */
export function PreviewAuthForm(props: FormProps) {
  const mockAuth: FormAuth = { register: async () => {}, signIn: async email => ({email}), google:async()=>({first:"Ada",last:"Okafor",email:"ada@example.test",google:true}), resetPassword: async () => 'PREVIEW-0000-0000' };
  return <AccountForm {...props} auth={mockAuth} preview />;
}

function AccountForm({ initialMode = 'register', onDone, onCancel, onGuest, auth, preview = false }: FormProps & { auth: FormAuth; preview?: boolean }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name,setName]=useState('');
  const {short,compact,wide}=useFormSize();
  const [errors, setErrors] = useState<{ email?: string; password?: string; name?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [forgot, setForgot] = useState(false);
  const register = mode === 'register';
  // Google sign-in uses Google Play services. Elsewhere the option stays visible but says where it works.
  const [showPolicy,setPolicy]=useState(false);
  const googleReady = preview || Platform.OS === 'android';

  async function submit() {
    if (busyRef.current) return;
    const next: typeof errors = {};
    if (!isValidEmail(email)) next.email = 'Enter a valid email address.';
    if (register) {
      const problem = passwordProblem(password);
      if (problem) next.password = problem;
      if (!name.trim()) next.name = 'Enter your name.';
    } else if (!password) next.password = 'Enter your password.';
    setErrors(next);
    if (Object.keys(next).length) return;
    busyRef.current = true; setBusy(true);
    try {
      if (register) {
        await auth.register(email,password);
        const [first,...rest]=name.trim().split(/\s+/);
        onDone({first,last:rest.join(' '),email:email.trim()});
      } else onDone(await auth.signIn(email,password));
      setPassword('');
    } catch (error) {
      if (error instanceof AuthError && error.code === 'exists') setErrors({ email: error.message });
      else setErrors({ form: error instanceof AuthError ? error.message : 'Something went wrong. Try again.' });
    } finally { busyRef.current = false; setBusy(false); }
  }

  function switchMode(next: AuthMode) { setMode(next); setErrors({}); setPassword(''); }

  if (forgot) return <RecoveryForm initialEmail={email} auth={auth} preview={preview}
    onBack={() => { setForgot(false); switchMode('signIn'); }} onDone={onDone} />;

  async function google(){
    if(busyRef.current)return;
    busyRef.current=true;setBusy(true);setErrors({});
    try{onDone(await auth.google())}
    catch(error){setErrors({form:error instanceof AuthError?error.message:'Google sign-in could not finish. Check your connection and try again.'})}
    finally{busyRef.current=false;setBusy(false)}
  }
  const gap=short?6:compact?10:14;
  return <Shell onBack={onCancel} busy={busy}
    title={register ? 'Create your account' : 'Welcome back!'}
    subtitle={preview?'Preview only · Use sample details.':Platform.OS==='web'?'Your ledger stays on this device.':'Your ledger stays on this phone.'}>
    <View style={{flexDirection:wide?'row':'column',gap:wide?20:gap,flexGrow:1}}>
    <View style={{gap,...(wide?{flex:1}:{})}}>
      {register&&<AuthField label="Full name" value={name} onChangeText={setName} placeholder="Full name" autoComplete="name" autoCapitalize="words" editable={!busy} error={errors.name}/>}
      <AuthField label="Email address"  value={email} onChangeText={setEmail} placeholder="you@example.com" error={errors.email} editable={!busy} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" />
      <AuthField label="Password" secure value={password} onChangeText={setPassword} placeholder={register ? 'Create a password' : 'Enter your password'} error={errors.password} editable={!busy} autoCapitalize="none" autoComplete={register ? 'new-password' : 'current-password'} />
      {register
        ? <Text style={a.small}>8+ characters with letters and a number or symbol</Text>
        : <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setForgot(true); setErrors({}); }} style={a.forgot}><Text style={[a.link, { color: colors.lime }]}>Forgot password?</Text></Pressable>}
    </View>
    <View style={{gap,justifyContent:'center',...(wide?{flex:1}:{marginTop:'auto'})}}>
      {!!errors.form && <Text accessibilityRole="alert" style={a.error}>{errors.form}</Text>}
      <Primary label={register ? 'Create account' : 'Sign in'} busy={busy} onPress={() => void submit()} />
      <Pressable accessibilityRole="button" disabled={busy||!googleReady} accessibilityState={{disabled:busy||!googleReady}}
        accessibilityHint={googleReady?undefined:'Available in the Android app. Use email here.'} onPress={()=>void google()} style={[a.google,(busy||!googleReady)&&{opacity:0.6}]}>
        <Text style={{color:colors.paper,fontSize:19,fontWeight:'800'}}>G</Text>
        <Text style={a.link}>{register?'Sign up with Google':'Sign in with Google'}</Text>
      </Pressable>
      {managedMail&&!preview&&googleReady&&<>
        <Pressable accessibilityRole="button" style={{minHeight:48,justifyContent:'center'}} onPress={()=>setPolicy(!showPolicy)}>
          <Text style={a.small}>Google shares your identity with Spendi for sign-in. Gmail is optional. {showPolicy?'Hide privacy policy':'View privacy policy'}</Text>
        </Pressable>
        {showPolicy&&<Text style={a.small} selectable>{privacyPolicy}</Text>}
      </>}
      {!googleReady&&<Text style={[a.small,{textAlign:'center'}]}>Google sign-in is available in the Android app. Use email here.</Text>}
    {onGuest && <Pressable accessibilityRole="button" disabled={busy} onPress={onGuest}
      accessibilityHint={preview?'Open the sample ledger':'Open the guest ledger on this device without connecting Gmail'}
      style={{minHeight:48,justifyContent:'center',alignItems:'center'}}>
      <Text style={a.link}>Continue as guest</Text>
    </Pressable>}
    <View style={a.footer}>
      <Text style={a.small}>{register ? 'Already have an account?' : "Don't have an account?"}</Text>
      <Pressable accessibilityRole="button" disabled={busy} style={{ minHeight: 48, justifyContent: 'center' }} onPress={() => switchMode(register ? 'signIn' : 'register')}>
        <Text style={[a.link, { color: colors.lime }]}>{register ? 'Sign in' : 'Sign up'}</Text>
      </Pressable>
    </View>
    </View></View>
  </Shell>;
}

/** Offline recovery: the one-time recovery code saved when the account was set up. */
function RecoveryForm({ initialEmail, auth, preview, onBack, onDone }: { initialEmail: string; auth: FormAuth; preview: boolean; onBack: () => void; onDone: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ email?: string; code?: string; password?: string; confirm?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState<string | null | undefined>(undefined);

  async function submit() {
    if (busy) return;
    const next: typeof errors = {};
    if (!isValidEmail(email)) next.email = 'Enter a valid email address.';
    if (!code.trim()) next.code = 'Enter your recovery code.';
    const problem = passwordProblem(password);
    if (problem) next.password = problem;
    if (confirm !== password) next.confirm = 'Passwords do not match.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      setNewCode(await auth.resetPassword(email, code, password));
      setPassword(''); setConfirm(''); setCode('');
    } catch (error) {
      setErrors({ form: error instanceof AuthError ? error.message : 'Something went wrong. Try again.' });
    } finally { setBusy(false); }
  }

  if (newCode !== undefined) return <Shell onBack={onBack} busy={false} title="Password updated" subtitle={preview ? 'Simulated in this design preview.' : Platform.OS === 'web' ? 'You are signed in on this device.' : 'You are signed in on this phone.'}>
    <View style={a.notice}>
      <Text style={a.label}>Your new recovery code</Text>
      {newCode
        ? <Text selectable style={a.code}>{newCode}</Text>
        : <Text style={a.small}>A new code could not be saved. Your previous code still works.</Text>}
      <Text style={a.small}>Your old code no longer works. Write the new one down and keep it somewhere safe. It is the only way back in if you forget your password.</Text>
    </View>
    <View style={{marginTop:'auto'}}><Primary label="Continue to Spendi" busy={false} onPress={onDone} /></View>
  </Shell>;

  return <Shell onBack={onBack} busy={busy} title="Forgot password?" subtitle="Reset it with the recovery code you saved when you created your account.">
    <View style={{ gap: 17 }}>
      <AuthField label="Email address" value={email} onChangeText={setEmail} placeholder="you@example.com" error={errors.email} editable={!busy} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" />
      <AuthField label="Recovery code" value={code} onChangeText={setCode} placeholder="XXXX-XXXX-XXXX" error={errors.code} editable={!busy} autoCapitalize="characters" autoCorrect={false} />
      <AuthField label="New password" secure value={password} onChangeText={setPassword} placeholder="Create a new password" error={errors.password} editable={!busy} autoCapitalize="none" autoComplete="new-password" />
      <AuthField label="Confirm new password" secure value={confirm} onChangeText={setConfirm} placeholder="Enter it again" error={errors.confirm} editable={!busy} autoComplete="new-password" />
      {!!errors.form && <Text accessibilityRole="alert" style={a.error}>{errors.form}</Text>}
      <Primary label="Reset password" busy={busy} onPress={() => void submit()} />
      <View style={a.notice}>
        <Text style={a.label}>No recovery code?</Text>
        <Text style={a.small}>Accounts live only on this phone, so Spendi cannot email you a reset link. Without the code, you can create a separate profile.</Text>
      </View>
    </View>
    <View style={a.footer}>
      <Text style={a.small}>Remember your password?</Text>
      <Pressable accessibilityRole="button" disabled={busy} style={{ minHeight: 48, justifyContent: 'center' }} onPress={onBack}><Text style={[a.link, { color: colors.lime }]}>Sign in</Text></Pressable>
    </View>
  </Shell>;
}

function Shell({ title, subtitle, onBack, busy, children }: { title: string; subtitle: string; onBack?: () => void; busy: boolean; children: React.ReactNode }) {
  const {compact,short,wide}=useFormSize();
  return <View style={[a.surface,{maxWidth:wide?860:480,paddingHorizontal:compact?16:24,paddingVertical:short?8:compact?16:24,gap:short?6:compact?12:18,justifyContent:'center'}]}>
    <View pointerEvents="none" style={a.glow} />
    <View pointerEvents="none" style={a.arc} />
    {compact?<View style={{alignItems:'center',gap:short?4:8}}>
      <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
        {onBack&&<Pressable accessibilityRole="button" accessibilityLabel="Back" disabled={busy} onPress={onBack} style={a.circle}><Text style={a.arrow}>←</Text></Pressable>}
        <AccountMark size={short?36:48}/><Text style={a.wordmark}>spendi</Text>
        {wide&&<Text style={[a.title,{fontSize:21,marginTop:0}]}>{title}</Text>}
      </View>
      {!wide&&<Text accessibilityRole="header" style={[a.title,{fontSize:short?23:26,marginTop:0}]}>{title}</Text>}
      <Text style={a.subtitle}>{subtitle}</Text>
    </View>:<>
    <View style={a.top}>
      {onBack
        ? <Pressable accessibilityRole="button" accessibilityLabel="Back" disabled={busy} onPress={onBack} style={a.circle}><Text style={a.arrow}>←</Text></Pressable>
        : <View style={{ width: 48 }} />}
      <Text style={a.wordmark}>spendi</Text>
      <View style={{ width: 48 }} />
    </View>
    <View style={a.brand}>
      <View style={a.logoRing}><AccountMark size={72} /></View>
      <Text accessibilityRole="header" style={a.title}>{title}</Text>
      <Text style={a.subtitle}>{subtitle}</Text>
    </View>
    </>}
    {children}
  </View>;
}

function Primary({ label, busy, onPress }: { label: string; busy: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ busy, disabled: busy }} onPress={onPress}
    style={({ pressed }) => [a.primary, { opacity: busy || pressed ? 0.7 : 1 }]}>
    {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={a.primaryText}>{label}  →</Text>}
  </Pressable>;
}

function AuthField({ label, secure, error, ...props }: TextInputProps & { label: string; secure?: boolean; error?: string }) {
  const [visible, setVisible] = useState(false);
  const {short,compact}=useFormSize();
  return <View style={{ gap: compact?4:8 }}>
    {!short&&<Text style={a.label}>{label}</Text>}
    <View style={[a.inputWrap, !!error && { borderColor: '#FFB5AC' }]}>
      <TextInput {...props} placeholder={short?label:props.placeholder} accessibilityLabel={label} placeholderTextColor="#7D8A80" secureTextEntry={secure && !visible} style={[a.input,short&&{minHeight:46,paddingVertical:9}]} />
      {secure && <Pressable accessibilityRole="button" accessibilityLabel={visible ? 'Hide password' : 'Show password'} onPress={() => setVisible(!visible)} style={{ minWidth: 56, minHeight: 46, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={a.small}>{visible ? 'Hide' : 'Show'}</Text>
      </Pressable>}
    </View>
    {!!error && <Text accessibilityRole="alert" style={a.error}>{error}</Text>}
  </View>;
}

const a = StyleSheet.create({
  surface: { backgroundColor: '#07140E', padding: 24, gap: 20, overflow: 'hidden', width: '100%', maxWidth: 480, alignSelf: 'center', flexGrow: 1 },
  glow: { position: 'absolute', top: -180, right: -120, width: 420, height: 360, borderRadius: 220, backgroundColor: '#2C420B', opacity: 0.5 },
  arc: { position: 'absolute', top: -520, right: -330, width: 720, height: 720, borderRadius: 360, borderWidth: 1.5, borderColor: colors.lime, opacity: 0.45 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  circle: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: '#33453A', alignItems: 'center', justifyContent: 'center' },
  arrow: { color: colors.paper, fontSize: 22 },
  wordmark: { fontFamily:'Manrope', color: colors.paper, fontSize: 22, fontWeight: '700', letterSpacing: -1 },
  brand: { alignItems: 'center', gap: 10, paddingVertical: 6 },
  logoRing: { width: 78, height: 78, borderRadius: 39, borderWidth: 1, borderColor: colors.lime, backgroundColor: '#0C231A', alignItems: 'center', justifyContent: 'center', shadowColor: colors.lime, shadowOpacity: 0.35, shadowRadius: 22 },
  title: { fontFamily:'Manrope', color: colors.paper, fontSize: 28, fontWeight: '700', letterSpacing: -0.9, textAlign: 'center', marginTop: 8 },
  subtitle: { fontFamily:'Manrope', color: '#AFB9AD', fontSize: 14, lineHeight: 21, textAlign: 'center', maxWidth: 300 },
  label: { fontFamily:'Manrope', color: colors.paper, fontSize: 14, fontWeight: '600' },
  inputWrap: { borderRadius: 30, borderWidth: 1, borderColor: '#2F3F34', backgroundColor: '#0A1912', flexDirection: 'row', alignItems: 'center' },
  input: { fontFamily:'Manrope', flex: 1, minWidth: 0, minHeight: 52, padding: 14, color: colors.paper, fontSize: 15 },
  small: { fontFamily:'Manrope', color: '#A3AEA2', fontSize: 12, lineHeight: 18 },
  link: { fontFamily:'Manrope', color: colors.paper, fontSize: 13, fontWeight: '700' },
  forgot: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-end' },
  primary: { minHeight: 52, borderRadius: 30, backgroundColor: colors.lime, alignItems: 'center', justifyContent: 'center', padding: 14 },
  primaryText: { fontFamily:'Manrope', color: colors.ink, fontSize: 16, fontWeight: '800' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 14, marginVertical: 2 },
  line: { height: 1, flex: 1, backgroundColor: '#24332A' },
  google: { borderWidth: 1, borderColor: '#2F3F34', borderRadius: 30, minHeight: 48, flexDirection: 'row', gap: 12, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0A1912' },
  notice: { borderWidth: 1, borderColor: '#2F3F34', borderRadius: 18, padding: 16, gap: 8, backgroundColor: '#0B1C14' },
  code: { color: colors.lime, fontSize: 20, fontWeight: '800', letterSpacing: 1.5 },
  error: { fontFamily:'Manrope', color: '#FFB5AC', fontSize: 13, lineHeight: 20 },
  footer: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', marginTop: 0 },
});
