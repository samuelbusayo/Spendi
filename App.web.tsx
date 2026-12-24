// Web entry. Two targets share this file:
// - Design preview (default, `npm run web`): in-memory mock data only. No database, auth or source services.
// - Installable web app (EXPO_PUBLIC_SPENDI_TARGET=pwa, `npm run web:build`): the real app with browser storage. See src/web.
import './preview.css';
import SpendiWeb from './src/web/SpendiWeb';
import { useContext, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {Onboarding,type Details} from './src/ui/onboarding/Onboarding';
import {bankLabel} from './src/capture/registeredBanks';
import { ManualEntry } from './src/ui/ManualEntry';
import { LedgerContext, type EntryMode } from './src/ui/LedgerContext';
import { Dashboard } from './src/ui/Dashboard';
import { defaults, useJourney, cash, LockStepDone } from './src/ui/Journey';
import { Splash } from './src/ui/Splash';
import { Button, Toggle } from './src/ui/kit';
import { colors, styles as s, useStyles } from './src/ui/theme';
import { lagosDate } from './src/domain/validation';
import { DEMO_ACCOUNT_NAME, demoRows } from './src/demo/sampleData';
import type { TransactionRecord } from './src/domain/types';
import type { LocalSession } from './src/db/open';

const sampleAccounts = [{ id: 'demo-bank', name: DEMO_ACCOUNT_NAME, currency: 'NGN' }];

function sample(): TransactionRecord[] {
  return demoRows().map(row => ({
    id: row.key, accountId: 'demo-bank', accountName: DEMO_ACCOUNT_NAME, date: row.date,
    userEdited: 0, deferredUntil: null, classifiedBy: row.key.startsWith('past-') ? 'system_rule' : null,
    narration: row.narration, direction: row.direction, purpose: row.purpose, amountKobo: row.amountKobo, category: row.category,
    currency: 'NGN', status: 'posted', reference: null, needsReview: row.narration ? 0 : 1,
  }));
}
function PreviewStatement({onImport,imported}:{onImport:()=>void;imported:boolean}){
  const {close}=useJourney();
  const [show,select]=useState(false);
  const [checked,confirm]=useState(false);
  const styles=useStyles();
  return <>
    <Text style={styles.body}>Try a sample CSV. No files will be read from your device.</Text>
    {imported?<Text style={styles.heading}>Sample statement saved.</Text>:!show?<Button label="Choose sample statement" onPress={()=>select(true)}/>:<>
      <View style={styles.card}>
        <Text style={styles.heading}>Sample statement</Text>
        <Text style={styles.body}>{lagosDate()} · 1 entry</Text>
        <Toggle label="Market groceries" detail={'Debit · '+cash(830000)} value={checked} onChange={confirm}/>
      </View>
      <Text style={styles.body}>Check that these entries are outside your existing records. Similar payments count separately.</Text>
      <Button label="Save selected entries" disabled={!checked} onPress={onImport}/>
    </>}
    <Button label="Done" variant="secondary" onPress={close}/>
  </>
}
function PreviewSecurity(){
 const [enabled,set]=useState(false);
 const styles=useStyles();
 const done=useContext(LockStepDone);
 return <><View style={styles.card}><Text style={styles.heading}>Biometric unlock</Text>
 <Text style={styles.body}>Simulated controls only. On Android, set a six-digit PIN before enabling biometric unlock.</Text></View>
 <View style={[styles.card,{marginTop:'auto'}]}>
 <Toggle label="Biometric unlock · demo" detail={enabled?'Enabled in preview only':'Use your fingerprint to open Spendi'} value={enabled} onChange={set}/>
 </View>{done&&<Button label="Continue" onPress={done}/>}</>
}

function PreviewApp() {
  const { height } = useWindowDimensions();
  const [stage, setStage] = useState<'splash' | 'auth' | 'app'>('splash');
  const [accounts,setAccounts]=useState(sampleAccounts);
  const [details,setDetails]=useState<Details>({first:'',last:'',phone:'',referral:''});
  const [setup,showSetup]=useState(true);
  const [connected,connect]=useState(false);
  const [agreed,agree]=useState(false);
  const [revision,reset]=useState(0);
  const [rows, setRows] = useState(sample);
  const [adding, setAdding] = useState<EntryMode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const bg = stage === 'splash' ? '#07140E' : colors.paper;

  return <SafeAreaProvider style={{ height, flex: 1, minHeight: 0, overflow: 'hidden' }}>
    <SafeAreaView style={{ flex: 1, minHeight: 0, backgroundColor: bg }}>
      {stage === 'splash' && <Splash onDone={() => setStage('auth')} />}
      {stage === 'auth' && <Onboarding preview onGuest={()=>{
        setAccounts(sampleAccounts);setRows(sample());setDetails({first:'Guest',last:'',phone:'',referral:''});
        connect(false);agree(false);showSetup(false);setStage('app');
      }} connect={async(person,entries)=>{
        const banks=entries.map((e,i)=>({id:'demo-bank-'+i,name:bankLabel(e),currency:'NGN'}));
        const seeded=sample().map((row,i)=>({...row,accountId:banks[i%banks.length]!.id,accountName:banks[i%banks.length]!.name}));
        setAccounts(banks);setRows(seeded);setDetails(person);connect(true);agree(true);showSetup(true);setStage('app');
      }}/>}
      {stage === 'app' && <LedgerContext.Provider value={{ session: null as unknown as LocalSession, rows, accounts, refresh: async () => {}, refreshing: false, error: null, add: (mode="out") => setAdding(mode) }}>
        <Dashboard key={revision} identity="Sample profile" initial={{...defaults,...details}}
          setup={setup?()=>showSetup(false):undefined} exit={()=>{showSetup(true);setStage('auth')}}
          reset={()=>{setRows(sample().map((row,i)=>({...row,accountId:accounts[i%accounts.length]!.id,accountName:accounts[i%accounts.length]!.name})));reset(x=>x+1);setNotice('Sample data restored.')}}
          gmail={connected?'Simulated':'Preview only'}
          source={<View style={s.card}><Text style={s.heading}>Gmail · preview</Text><Text style={s.body}>No inbox is accessed. This demo uses sample transactions only.</Text>
          {!connected&&<Button label={agreed?'✓ Read-only access understood':'Acknowledge read-only access'} variant="secondary" onPress={()=>agree(!agreed)}/>}
          <Button disabled={!connected&&!agreed} label={connected?'Disconnect demo':'Simulate Google consent'} onPress={()=>{connect(!connected);agree(false)}}/></View>}
          security={<PreviewSecurity/>}
          statement={<PreviewStatement imported={rows.some(r=>r.id==='statement-sample')} onImport={()=>setRows(old=>[{...sample()[1]!,accountId:accounts[0]!.id,accountName:accounts[0]!.name,id:'statement-sample',narration:'Market groceries',amountKobo:830000},...old])}/>}
          createAccount={async entry=>setAccounts(old=>[...old,{name:bankLabel(entry),currency:'NGN',id:'sample-'+Date.now()}])}>
          {adding && <ManualEntry initialMode={adding} accounts={accounts} onClose={()=>setAdding(null)} preview={draft=>{
            const account = accounts.find(a=>a.id===draft.accountId) ?? {
              id:'sample-'+Date.now(), name:draft.accountName, currency:draft.currency,
            };
            if (!draft.accountId) setAccounts(old=>[...old,account]);
            const row: TransactionRecord = {
              ...draft, id:'demo-'+Date.now(), accountId:account.id, accountName:account.name, status:'posted',
              userEdited:0, classifiedBy:null, deferredUntil:null,
              needsReview:!draft.narration || !draft.purpose || (draft.purpose==='expense'&&!draft.category) ? 1 : 0,
            };
            setRows(old=>[row,...old].sort((a,b)=>b.date.localeCompare(a.date)));
          }}/>}
        </Dashboard>
      </LedgerContext.Provider>}

      {notice && <Pressable accessibilityRole="alert" onPress={() => setNotice(null)} style={{ position: 'absolute', left: 16, right: 16, bottom: 92, backgroundColor: colors.ink, borderRadius: 18, padding: 16 }}>
        <Text style={{ color: colors.paper, fontSize: 14 }}>{notice}  <Text style={{ color: colors.lime, fontWeight: '800' }}>OK</Text></Text>
      </Pressable>}

    </SafeAreaView>
  </SafeAreaProvider>;
}

export default process.env.EXPO_PUBLIC_SPENDI_TARGET === 'pwa' ? SpendiWeb : PreviewApp;
