import { getRandomBytes, randomUUID } from 'expo-crypto';
import { AppSessionProvider, useAppSession } from './src/accounts/AppSession';
import { expoSecretStore } from './src/accounts/expoSecretStore';
import { createDeviceAdapters } from './src/sources/deviceAdapters';
import { SettingsScreen } from './src/ui/settings/SettingsScreen';
import { Onboarding } from './src/ui/onboarding/Onboarding';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { openLocalSession, type LocalSession } from './src/db/open';
import type { AccountRecord, TransactionRecord } from './src/domain/types';
import { activityByCurrency, money } from './src/domain/display';
import { ManualEntry } from './src/ui/ManualEntry';
import { colors, styles as s } from './src/ui/theme';
import { LedgerContext, useLedgerData as useData } from './src/ui/LedgerContext';

type Tabs = { Home: undefined; Transactions: undefined; Plan: undefined; 'AI Chat': undefined; Settings: undefined };
const Tab = createBottomTabNavigator<Tabs>();
const tabSymbols: Record<keyof Tabs, string> = { Home: '⌂', Transactions: '⇄', Plan: '◎', 'AI Chat': '✦', Settings: '⚙' };

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  const { refresh, refreshing, error } = useData();
  return <ScrollView style={s.screen} contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { void refresh().catch(() => undefined); }} />}>
    <Text style={s.eyebrow}>SPENDI / LOCAL LEDGER</Text><Text style={s.title}>{title}</Text>
    {error && <Text accessibilityRole="alert" style={s.error}>{error} Pull down to retry.</Text>}{children}
  </ScrollView>;
}
function AddButton() { const { add } = useData(); return <Pressable accessibilityRole="button" style={s.button} onPress={add}><Text style={s.buttonText}>+ Add transaction</Text></Pressable>; }
function Entry({ row }: { row: TransactionRecord }) {
  return <View style={s.card}><Text style={s.heading}>{row.narration ?? 'Description needed'}</Text>
    <Text style={{ color: colors.ink, fontSize: 19, fontWeight: '600' }}>{row.direction === 'debit' ? '− ' : row.direction === 'credit' ? '+ ' : ''}{money(row.amountKobo, row.currency)}</Text>
    <Text style={s.body}>{row.date} · {row.accountName ?? 'Account unknown'}</Text>
    <Text style={s.body}>{row.status ?? 'Status unknown'} · {row.purpose?.replace('_', ' ') ?? 'Purpose unknown'}{row.category ? ` · ${row.category}` : ''}</Text>
    {!!row.needsReview && <Text style={s.warning}>Needs review · details incomplete</Text>}
  </View>;
}
function Home() {
  const { rows } = useData();
  const groups = activityByCurrency(rows);
  return <Page title="Your money. One story."><Text style={s.body}>A clear record starts with your next transaction.</Text><AddButton />
    <View style={s.card}><Text style={s.heading}>Your ledger</Text><Text style={s.body}>{rows.length} entries · {rows.filter(row => row.needsReview).length} need review</Text><Text style={s.body}>Manual records provide partial coverage. Activity totals are not account balances or a spending allowance.</Text></View>
    {groups.map(group => <View style={s.card} key={group.currency}><Text style={s.heading}>{group.currency} · posted activity</Text><Text style={s.body}>Money in</Text><Text style={s.heading}>{money(group.credit, group.currency)}</Text><Text style={s.body}>Money out</Text><Text style={s.heading}>{money(group.debit, group.currency)}</Text></View>)}
    <Text style={s.heading}>Latest entries</Text>{rows.length ? rows.slice(0, 3).map(row => <Entry key={row.id} row={row} />) : <Text style={s.body}>No transactions yet. Add one to start your local ledger.</Text>}
  </Page>;
}
function Transactions() { const { rows } = useData(); return <Page title="Transactions"><AddButton /><Text style={s.body}>{rows.length} saved entries · newest first</Text>{rows.map(row => <Entry key={row.id} row={row} />)}{!rows.length && <Text style={s.body}>Your entries will appear here after you save them.</Text>}</Page>; }
function Plan() { return <Page title="Make room for what’s next"><View style={s.card}><Text style={s.heading}>Planning is coming next</Text><Text style={s.body}>Goals, bills and daily allowance will build on your ledger. Add transactions to establish your history.</Text></View></Page>; }
function Chat() { return <Page title="Understand your money"><View style={s.card}><Text style={s.heading}>Your offline coach, next</Text><Text style={s.body}>Chat explanations will use your local summary when coaching is implemented. You can already record and review entries offline.</Text></View></Page>; }
function Settings() {
  const { rows, accounts } = useData();
  return <SettingsScreen stats={{ transactions: rows.length, accounts: accounts.length, needsReview: rows.filter(row => row.needsReview).length }} />;
}

function ActiveLedger({ local }: { local: LocalSession }) {
  const { account } = useAppSession();
  const session = useMemo(() => ({ ...local, profileId: account.profileId, manualSourceId: account.manualSourceId }), [local, account]);
  return <LedgerApp key={account.profileId} session={session} />;
}

function SessionRoot({ local }: { local: LocalSession }) {
  const deps = useMemo(() => ({
    db: local.db, ledger: local.ledger, secrets: expoSecretStore, newId: randomUUID,
    randomBytes: getRandomBytes, adapters: (profileId: string) => createDeviceAdapters(local, profileId),
  }), [local]);
  return <AppSessionProvider deps={deps} fallback={({ error, retry }) => <Opening error={error} start={retry} />}>
    {({ onboarded }) => onboarded ? <ActiveLedger local={local} /> : <Onboarding />}
  </AppSessionProvider>;
}

function LedgerApp({ session }: { session: LocalSession }) {
  const { ledgerVersion } = useAppSession();
  const [rows, setRows] = useState<TransactionRecord[]>([]);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [refreshing, setRefreshing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const [entries, storedAccounts] = await Promise.all([session.ledger.listTransactions(session.profileId), session.ledger.listAccounts(session.profileId)]);
      setRows(entries); setAccounts(storedAccounts); setError(null);
    } catch { setError('Could not refresh the local ledger.'); throw new Error('Could not refresh the ledger. Retry to see your saved entry.'); }
    finally { setRefreshing(false); }
  }, [session]);
  useEffect(() => { void refresh().catch(() => undefined); }, [refresh, ledgerVersion]);
  return <LedgerContext.Provider value={{ session, rows, accounts, refresh, refreshing, error, add: () => setAdding(true) }}>
    <NavigationContainer><Tab.Navigator screenOptions={({ route }) => ({ headerStyle: { backgroundColor: colors.paper }, headerTintColor: colors.ink, tabBarActiveTintColor: colors.green, tabBarStyle: { backgroundColor: '#FFFFFF' }, tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 24 }}>{tabSymbols[route.name]}</Text>, tabBarLabelStyle: { fontSize: 12 } })}>
      <Tab.Screen name="Home" component={Home} /><Tab.Screen name="Transactions" component={Transactions} /><Tab.Screen name="Plan" component={Plan} /><Tab.Screen name="AI Chat" component={Chat} /><Tab.Screen name="Settings" component={Settings} />
    </Tab.Navigator></NavigationContainer>
    {adding && <ManualEntry session={session} accounts={accounts} onSaved={refresh} onClose={() => setAdding(false)} />}
  </LedgerContext.Provider>;
}

export default function App() {
  const [session, setSession] = useState<LocalSession | null>(null);
  const [error, setError] = useState(false);
  const start = useCallback(() => { setError(false); void openLocalSession().then(setSession).catch(() => setError(true)); }, []);
  useEffect(start, [start]);
  return <SafeAreaProvider><StatusBar style="dark" />{session ? <SessionRoot local={session} /> : <Opening error={error} start={start} />}</SafeAreaProvider>;
}

function Opening({ error, start }: { error: boolean; start: () => void }) {
  return <SafeAreaView style={[s.screen, { justifyContent: 'center', padding: 28, gap: 20 }]}><Text style={s.title}>Spendi</Text>{error ? <><Text style={s.error}>Could not open local storage. Your records have not been reset.</Text><Pressable accessibilityRole="button" style={s.button} onPress={start}><Text style={s.buttonText}>Retry</Text></Pressable></> : <><ActivityIndicator color={colors.green} /><Text style={s.body}>Opening your local ledger…</Text></>}</SafeAreaView>;
}
