import { useContext, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { randomUUID } from 'expo-crypto';
import type { LocalSession } from '../db/open';
import { lagosDate, normalizeDate, parseNaira } from '../domain/validation';
import type { AccountRecord, Direction, Purpose } from '../domain/types';
import { Night, colors as c, useStyles, type as font } from './theme';
import type { EntryMode } from './LedgerContext';
import { Button, Field } from './kit';
import { Mist } from './Visuals';

const purposes: { value: Purpose | null; label: string }[] = [
  { value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' },
  { value: 'fee', label: 'Fee' }, { value: 'own_transfer', label: 'Own transfer' },
  { value: 'loan', label: 'Loan principal' }, { value: 'savings', label: 'Savings' },
  { value: 'refund', label: 'Refund' }, { value: 'reversal', label: 'Reversal' },
  { value: null, label: 'Review later' },
];

type Draft = {
  accountId: string | null; accountName: string; direction: Direction; amountKobo: number;
  currency: string; date: string; reference: string | null; narration: string | null;
  purpose: Purpose | null; category: string | null;
};
type Props = {
  accounts: AccountRecord[];
  initialMode: EntryMode;
  onClose: () => void;
} & ({ session: LocalSession; onSaved: () => Promise<void> } | { preview: (draft: Draft) => void });

export function ManualEntry(props: Props) {
  const { accounts, initialMode, onClose } = props;
  const s = useStyles();
  const dark = useContext(Night);
  const muted = dark ? c.nightMuted : c.muted;
  const preview = 'preview' in props;
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('NGN');
  const [accountId, setAccountId] = useState<string | null>(preview ? accounts[0]?.id ?? null : null);
  const [accountName, setAccountName] = useState('');
  const [date, setDate] = useState(lagosDate());
  const [direction, setDirection] = useState<Direction>(initialMode==='in'?'credit':'debit');
  const [purpose, setPurpose] = useState<Purpose | null>(initialMode==='between'?'own_transfer':initialMode==='in'?'income':'expense');
  const [narration, setNarration] = useState('');
  const [category, setCategory] = useState('');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const [sourceKey] = useState(() => preview ? '' : randomUUID());
  const mode = purpose === 'own_transfer' ? 'between' : direction === 'credit' ? 'in' : 'out';
  function switchMode(next: EntryMode) {
    if (mode === next) return;
    if (next !== 'between') setDirection(next === 'in' ? 'credit' : 'debit');
    setPurpose(next === 'between' ? 'own_transfer' : next === 'in' ? 'income' : 'expense');
  }
  function option(label: string, selected: boolean, press: () => void) {
    return <Pressable key={label} accessibilityRole="radio" accessibilityState={{ checked:selected }} disabled={saving}
      onPress={press} style={[s.chip,{backgroundColor:dark?c.nightSurface:c.card,paddingHorizontal:9},selected && s.selectedChip]}>
      <Text style={[s.chipText,{color:selected||!dark?c.ink:c.mist,fontSize:13}]}>{label}</Text>
    </Pressable>;
  }

  async function save() {
    if (savingRef.current) return;
    const amountKobo = parseNaira(amount);
    if (amountKobo === null) { setError('Enter a positive amount with at most two decimal places.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !normalizeDate(date)) { setError('Enter a valid date as YYYY-MM-DD.'); return; }
    if (!accountId && !accountName.trim()) { setError('Choose an account or enter a new account name.'); return; }
    if (!/^[A-Z]{3}$/.test(currency)) { setError('Enter a three-letter currency code.'); return; }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const draft = {
        direction, amountKobo, currency, date, reference: reference.trim() || null,
        narration: narration.trim() || null, purpose, category: category.trim() || null,
      };
      if ('preview' in props) {
        props.preview({...draft, accountId, accountName:accountName.trim()});
        onClose();
        return;
      }
      const { session, onSaved } = props;
      const selectedAccount = accountId ?? await session.ledger.createAccount(session.profileId, accountName, currency);
      const result = await session.ledger.saveBatch(session.profileId, [{
        ...draft, sourceId: session.manualSourceId, sourceKey, accountId: selectedAccount, status: 'posted',
      }]);
      if (result.rejected) throw new Error(result.rejections[0]?.reason ?? 'Entry could not be saved.');
      // The commit succeeded. A refresh failure must not invite a second entry.
      await onSaved().catch(() => undefined);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save. Your entry is still here; try again.');
    } finally { savingRef.current = false; setSaving(false); }
  }

  return <Modal visible animationType="slide" onRequestClose={() => { if (!savingRef.current) onClose(); }}>
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={{width:'100%',maxWidth:520,alignSelf:'center',paddingBottom:32}} keyboardShouldPersistTaps="handled">
          <View style={{overflow:'hidden',padding:16,gap:4}}>
            <Mist/>
            <View style={s.row}><Text style={[s.heading,{flex:1}]}>Add a record</Text>
              <Button label="Cancel" variant="ghost" disabled={saving} onPress={onClose}/>
            </View>
            <Text style={[s.body,font.meta]}>{preview?'Sample entry · Reloading clears changes.':'Saved on this device, even offline.'}</Text>
          </View>
          <View style={{padding:16,gap:14}}>
            <View style={[s.chips,{justifyContent:'center',gap:5}]} accessibilityRole="radiogroup" accessibilityLabel="Record type">
              {option('Money out',mode==='out',()=>switchMode('out'))}
              {option('Money in',mode==='in',()=>switchMode('in'))}
              {option('Between mine',mode==='between',()=>switchMode('between'))}
            </View>
            {mode==='between'&&<>
              <Text style={s.body}>Record one side of a transfer you already made. It stays out of income and spending.</Text>
              <View style={s.chips}>
                {option('Left this account',direction==='debit',()=>setDirection('debit'))}
                {option('Entered this account',direction==='credit',()=>setDirection('credit'))}
              </View>
            </>}
            <View style={{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6}}>
              <Text style={[font.headline,{color:muted}]}>{currency==='NGN'?'₦':currency}</Text>
              <TextInput accessibilityLabel="Amount" style={[font.hero,{flexShrink:1,minWidth:80,maxWidth:'80%',color:dark?c.paper:c.ink,minHeight:60,fontSize:amount.length>11?22:36,lineHeight:44}]}
                value={amount} onChangeText={setAmount} keyboardType="decimal-pad" editable={!saving} placeholder="0.00" placeholderTextColor={muted}/>
            </View>
            <Text style={s.label}>Account</Text>
            <View style={s.chips}>
              {accounts.map(account => <View key={account.id} style={{maxWidth:'100%'}}>{option(account.name+' · '+account.currency,accountId===account.id,()=>{setAccountId(account.id);setCurrency(account.currency)})}</View>)}
              {option('New account',!accountId,()=>setAccountId(null))}
            </View>
            {!accountId && <Field icon="account" label="New account name" value={accountName} onChangeText={setAccountName} maxLength={100} editable={!saving} placeholder="Account name"/>}
            <Field icon="currency" label="Currency" value={currency} onChangeText={text=>setCurrency(text.toUpperCase())} maxLength={3} autoCapitalize="characters" editable={!saving&&!accountId}/>
            <Field icon="date" label="Date · Africa/Lagos" accessibilityLabel="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" editable={!saving}/>
            <Field icon="description" label="Description (optional)" accessibilityLabel="Description" value={narration} onChangeText={setNarration} maxLength={2000} editable={!saving} placeholder="What was it for?" hint="Entries without a description stay marked for review."/>
            <Text style={s.label}>Purpose</Text>
            <View style={s.chips}>{purposes.map(item=>option(item.label,purpose===item.value,()=>setPurpose(item.value)))}</View>
            <Field icon="category" label="Category (optional)" accessibilityLabel="Category" value={category} onChangeText={setCategory} maxLength={2000} editable={!saving} placeholder="Your category"/>
            <Field icon="reference" label="Reference (optional)" accessibilityLabel="Reference" value={reference} onChangeText={setReference} maxLength={2000} editable={!saving}/>
            <Text style={s.warning}>Draft · Not saved yet</Text>
            {error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
            <Button label={preview?'Add sample':'Save transaction'} busy={saving} onPress={()=>void save()}/>
            <Button label="Discard" variant="ghost" disabled={saving} onPress={onClose}/>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}
