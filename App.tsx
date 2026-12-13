import {scheduleMailReview} from './src/notify/background';
import {googleIdentity} from './src/capture/gmail/googleAuth';
import {requireOptionalNativeModule} from 'expo-modules-core';
import {summarizePeriod} from './src/engine/analytics';
import {startOfMonth} from './src/engine/dates';
import {amount} from './src/ui/Money';
import { getRandomBytes, randomUUID } from 'expo-crypto';
import { AppSessionProvider, useAppSession } from './src/accounts/AppSession';
import { expoSecretStore } from './src/accounts/expoSecretStore';
import { createDeviceAdapters } from './src/sources/deviceAdapters';
import { PermissionsPanel, SettingsScreen } from './src/ui/settings/SettingsScreen';
import {Onboarding} from './src/ui/onboarding/Onboarding';
import {bankLabel,registerBanks,bankKey,type Registration} from './src/capture/registeredBanks';
import { Dashboard } from './src/ui/Dashboard';
import { defaults,type Profile } from './src/ui/Journey';
import { Splash } from './src/ui/Splash';
import { SourceCard } from './src/ui/sources/SourceCard';
import { statusLabel } from './src/sources/present';
import { DeviceLock,Security } from './src/ui/DeviceLock';
import { Statement } from './src/ui/Statement';
import { lagosDate } from './src/domain/validation';
import { onReviewTap,prepareNotifications } from './src/notify/deliver';
import { APP_VARIANT } from './src/variant';
import { resetDemoSamples, seedDemoProfile } from './src/demo/seedDemo';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { defaultConfig } from './src/insights/client';
import { aiRanker } from './src/insights/classifyClient';
import { ActivityIndicator, Pressable, Text } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { openLocalSession, type LocalSession } from './src/db/open';
import type { AccountRecord, TransactionRecord, LinkSuggestion } from './src/domain/types';
import { ManualEntry } from './src/ui/ManualEntry';
import { colors, styles as s } from './src/ui/theme';
import { LedgerContext } from './src/ui/LedgerContext';

const widget=requireOptionalNativeModule<{publish:(text:string)=>void}>('SpendiWidget');
function EntryGate({local}:{local:LocalSession}){
  const app=useAppSession();
  const [accepted,enter]=useState<string|null>(null);
  const id=app.account.profileId;
  useEffect(()=>{if(app.onboarded)enter(null)},[app.onboarded]);
  if(app.onboarded||accepted===id)return <ActiveLedger local={local} leave={()=>enter(null)}/>;
  return <Onboarding connect={async(details,entries)=>{
    if(app.account.kind!=='email')throw new Error('Please sign in to your Spendi profile first.');
    try{
      const existing=await app.preferences.get(id,'journey',defaults);
      const registered=await Promise.all(entries.map(async e=>({...e,id:await local.ledger.createAccount(id,bankLabel(e),'NGN')})));
      await registerBanks(local.db,id,registered);
      await app.preferences.set(id,'journey',{...existing,...details});
    }catch{throw new Error('Could not save your profile and bank settings. Try again.')}
    // Demo build: the user still walks through onboarding; their profile then opens with sample history.
    if(APP_VARIANT==='demo')await seedDemoProfile(local,id,randomUUID).catch(()=>{throw new Error('Could not load the demo data. Try again.')});
    const outcome=await app.runSource('gmail','connect').catch(()=>null);
    // Gmail cannot run on this platform (e.g. iOS): continue; the Gmail card shows it as unavailable.
    // Demo build: a failed connection never blocks the walkthrough; the card shows the real status and can retry.
    if(!outcome?.ok&&outcome?.status!=='unavailable'&&APP_VARIANT!=='demo')throw new Error(outcome?.message??'Gmail could not connect. Check your connection and try again.');
    enter(id);
  }}/>;
}

function ActiveLedger({ local,leave }: { local: LocalSession;leave:()=>void }) {
  const { account } = useAppSession();
  const session = useMemo(() => ({ ...local, profileId: account.profileId, manualSourceId: account.manualSourceId }), [local, account]);
  return <LedgerApp key={account.profileId} session={session} leave={leave} />;
}

function SessionRoot({ local }: { local: LocalSession }) {
  const deps = useMemo(() => ({
    db: local.db, ledger: local.ledger, secrets: expoSecretStore, newId: randomUUID,
    randomBytes: getRandomBytes, googleIdentity, adapters: (profileId: string, mailbox?:string) => createDeviceAdapters(local, profileId,mailbox),
  }), [local]);
  return <AppSessionProvider deps={deps} fallback={({ error, retry }) => <Opening error={error} start={retry} />}>
    {()=> <EntryGate local={local}/>}
  </AppSessionProvider>;
}

function LedgerApp({ session,leave }: { session: LocalSession;leave:()=>void }) {
  const app=useAppSession();
  const {ledgerVersion,account,preferences}=app;
  const [profile,loaded]=useState<Profile|null>(null);
  const [balances,setBalances]=useState<import('./src/engine/safeToSpend').AccountBalance[]>([]);
  const [links,setLinks]=useState<LinkSuggestion[]>([]);
  const [failure,fail]=useState(false);
  const load=useCallback(()=>{
    fail(false);
    void preferences.get(session.profileId,'journey',defaults).then(v=>loaded({...defaults,...v})).catch(()=>fail(true));
  },[session,preferences]);
  useEffect(load,[load]);
  const [rows, setRows] = useState<TransactionRecord[]>([]);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [refreshing, setRefreshing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const sorting=useRef(false);
  /** AI sorting runs after the ledger shows, so a slow network never holds up the screen. */
  const sortWithAi=useCallback(async()=>{
    if(sorting.current)return;
    sorting.current=true;
    try{
      const prefs=await preferences.get(session.profileId,'journey',defaults);
      const ranker=prefs.aiSort?aiRanker(defaultConfig()):null;
      if(!ranker)return;
      const resolved=await session.ledger.classifyOlderGmail(session.profileId,ranker);
      if(resolved.size)setRows(await session.ledger.listTransactions(session.profileId));
    }catch{/* rows stay unclassified and are retried on the next refresh */}
    finally{sorting.current=false}
  },[session,preferences]);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await session.ledger.classifyOlderGmail(session.profileId);
      const [entries, storedAccounts, savedLinks,snapshots] = await Promise.all([session.ledger.listTransactions(session.profileId), session.ledger.listAccounts(session.profileId),session.ledger.listLinks(session.profileId),session.db.getAllAsync<import('./src/engine/safeToSpend').AccountBalance>('SELECT id,name,currency,balance_kobo AS balanceKobo,balance_as_of AS balanceAsOf FROM accounts WHERE profile_id=?',session.profileId)]);
      setLinks(savedLinks);setBalances(snapshots);
      setRows(entries); setAccounts(storedAccounts); setError(null);
    } catch { setError('Could not refresh the local ledger.'); throw new Error('Could not refresh the ledger. Retry to see your saved entry.'); }
    finally { setRefreshing(false); }
    void sortWithAi();
  }, [session,sortWithAi]);
  useEffect(() => { void refresh().catch(() => undefined); }, [refresh, ledgerVersion]);
  const [reviewRequest,requestReview]=useState<{id:string|null}|null>(null);
  const [noticeVersion,bumpNotices]=useState(0);
  useEffect(()=>{
    if(!app.onboarded)return;
    void scheduleMailReview().catch(()=>setError('Background checks unavailable. Refresh to check for bank alerts.'));
    return onReviewTap(noticeId=>{
      void session.notifications.inbox.reviewTarget(session.profileId,noticeId).then(async target=>{
        if(!target)return;
        requestReview({id:target.transactionId});
        await session.notifications.inbox.markRead(session.profileId,noticeId);
        bumpNotices(v=>v+1);
      }).catch(()=>setError('Could not open this reminder.'));
    });
  },[session,app.onboarded]);
  useEffect(()=>{
    if(!rows.length||!app.onboarded)return;
    void session.notifications.run(session.profileId,lagosDate(),[],rows).then(result=>{if(result.added.length)bumpNotices(v=>v+1)}).catch(()=>setError('Could not update notifications.'));
  },[rows,session,app.onboarded]);
  useEffect(()=>{
    if(!profile||refreshing||!app.onboarded||error)return;
    const today=lagosDate();
    const sum=summarizePeriod(rows,links,'NGN',startOfMonth(today),today);
    widget?.publish(profile.mask?'Monthly spending · ••••':today+' · Month to date\n'+amount(sum.spentKobo,'NGN')+' spent');
    return ()=>widget?.publish('Open Spendi');
  },[profile,rows,links,refreshing,error,app.onboarded]);
  if(!profile)return <Opening error={failure} start={load}/>;
  return <LedgerContext.Provider value={{session,rows,accounts,links,balances,refresh,refreshing,error,add:()=>setAdding(true)}}>
    <Dashboard reviewRequest={reviewRequest} noticeVersion={noticeVersion} identity={account.email??(APP_VARIANT==='demo'?'Demo profile':'Guest')} initial={profile} persist={async v=>{await preferences.set(session.profileId,'journey',v);loaded(v)}}
      setup={app.onboarded?undefined:()=>{void app.completeOnboarding()}}
      exit={()=>{void app.auth.signOut().then(()=>app.restartOnboarding()).then(leave).catch(()=>setError('Could not sign out.'))}}
      reset={APP_VARIANT==='demo'?()=>{void resetDemoSamples(session,session.profileId,randomUUID).then(refresh).catch(()=>setError('Could not reset sample data.'))}:undefined}
      createAccount={async entry=>{
        if(app.controller.isBusy('gmail'))throw new Error('Sync in progress.');
        const prev=await preferences.get<Registration[]>(session.profileId,bankKey,[]);
        const id=await session.ledger.createAccount(session.profileId,bankLabel(entry),'NGN');
        if(!prev.some(e=>e.id===id))await registerBanks(session.db,session.profileId,[...prev,{...entry,id}]);
        await refresh();
        if(app.sources.gmail?.enabled)void app.runSource('gmail','sync').catch(()=>setError('Could not sync Gmail.'));
      }}
      gmail={statusLabel(app.sources.gmail?.status??'not_connected').label}
      source={<SourceCard kind="gmail" view={app.sources.gmail}/>} security={<Security/>}
      widget={!!widget} statement={<Statement/>} askNotifications={()=>prepareNotifications(true)}
      permissions={close=><PermissionsPanel onClose={close}/>}
      device={<SettingsScreen stats={{transactions:rows.length,accounts:accounts.length,needsReview:rows.filter(r=>r.needsReview).length}}/>}/>
    {adding && <ManualEntry session={session} accounts={accounts} onSaved={refresh} onClose={() => setAdding(false)} />}
  </LedgerContext.Provider>;
}

export default function App() {
  const [splash,show]=useState(true);
  const [session, setSession] = useState<LocalSession | null>(null);
  const [error, setError] = useState(false);
  const start = useCallback(() => {
    setError(false);
    void openLocalSession()
      .then(setSession).catch(() => setError(true));
  }, []);
  useEffect(start, [start]);
  return <SafeAreaProvider><StatusBar style={splash?'light':'dark'} />{splash?<Splash onDone={()=>show(false)}/>:<DeviceLock>{session ? <SessionRoot local={session} /> : <Opening error={error} start={start} />}</DeviceLock>}</SafeAreaProvider>;
}

function Opening({ error, start }: { error: boolean; start: () => void }) {
  return <SafeAreaView style={[s.screen, { justifyContent: 'center', padding: 28, gap: 20 }]}><Text style={s.title}>Spendi</Text>{error ? <><Text style={s.error}>Could not open local storage. Your records have not been reset.</Text><Pressable accessibilityRole="button" style={s.button} onPress={start}><Text style={s.buttonText}>Retry</Text></Pressable></> : <><ActivityIndicator color={colors.green} /><Text style={s.body}>Opening your local ledger…</Text></>}</SafeAreaView>;
}
