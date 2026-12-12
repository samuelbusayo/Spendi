import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { randomUUID } from 'expo-crypto';
import type { LocalSession } from '../db/open';
import { lagosDate, normalizeDate, parseNaira } from '../domain/validation';
import type { AccountRecord, Direction, Purpose } from '../domain/types';
import { styles as s } from './theme';

const purposes: { value: Purpose | null; label: string }[] = [
  { value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' },
  { value: 'fee', label: 'Fee' }, { value: 'own_transfer', label: 'Own transfer' },
  { value: 'loan', label: 'Loan principal' }, { value: 'savings', label: 'Savings' },
  { value: 'refund', label: 'Refund' }, { value: 'reversal', label: 'Reversal' },
  { value: null, label: 'Review later' },
];

export function ManualEntry({ session, accounts, onSaved, onClose }: {
  session: LocalSession;
  accounts: AccountRecord[];
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('NGN');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [accountName, setAccountName] = useState('');
  const [date, setDate] = useState(lagosDate());
  const [direction, setDirection] = useState<Direction>('debit');
  const [purpose, setPurpose] = useState<Purpose | null>('expense');
  const [narration, setNarration] = useState('');
  const [category, setCategory] = useState('');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const [sourceKey] = useState(randomUUID);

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
      const selectedAccount = accountId ?? await session.ledger.createAccount(session.profileId, accountName, currency);
      const result = await session.ledger.saveBatch(session.profileId, [{
        sourceId: session.manualSourceId, sourceKey, accountId: selectedAccount, date,
        direction, amountKobo, currency, status: 'posted', reference: reference.trim() || null,
        narration: narration.trim() || null, purpose, category: category.trim() || null,
      }]);
      if (result.rejected) throw new Error(result.rejections[0]?.reason ?? 'Entry could not be saved.');
      // The commit succeeded. A refresh failure must not invite a second entry.
      await onSaved().catch(() => undefined);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save. Your entry is still here; try again.');
    } finally { savingRef.current = false; setSaving(false); }
  }

  return <Modal visible animationType="slide" onRequestClose={() => { if (!savingRef.current) onClose(); }}><SafeAreaView style={s.screen}><KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <View style={s.row}><Text style={s.heading}>Add a transaction</Text><Pressable accessibilityRole="button" disabled={saving} onPress={onClose}><Text style={s.body}>Cancel</Text></Pressable></View>
      <Text style={s.body}>Record a completed movement. Saved on this device, even offline.</Text>
      <Text style={s.label}>Amount</Text><TextInput accessibilityLabel="Amount" style={s.input} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" editable={!saving} placeholder="Amount in major currency units" />
      <Text style={s.label}>Direction</Text><View style={s.chips}>{(['debit', 'credit'] as const).map(value => <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: direction === value }} style={[s.chip, direction === value && s.selectedChip]} disabled={saving} onPress={() => setDirection(value)}><Text style={s.chipText}>{value === 'debit' ? 'Money out' : 'Money in'}</Text></Pressable>)}</View>
      <Text style={s.label}>Account</Text><View style={s.chips}>{accounts.map(account => <Pressable key={account.id} accessibilityRole="radio" accessibilityState={{ selected: accountId === account.id }} style={[s.chip, accountId === account.id && s.selectedChip]} disabled={saving} onPress={() => { setAccountId(account.id); setCurrency(account.currency); }}><Text style={s.chipText}>{account.name} · {account.currency}</Text></Pressable>)}<Pressable accessibilityRole="button" style={[s.chip, !accountId && s.selectedChip]} disabled={saving} onPress={() => setAccountId(null)}><Text style={s.chipText}>New account</Text></Pressable></View>
      {!accountId && <TextInput accessibilityLabel="New account name" style={s.input} value={accountName} onChangeText={setAccountName} maxLength={100} editable={!saving} placeholder="Account name" />}
      <Text style={s.label}>Currency</Text><TextInput accessibilityLabel="Currency" style={s.input} value={currency} onChangeText={text => setCurrency(text.toUpperCase())} maxLength={3} autoCapitalize="characters" editable={!saving && !accountId} />
      <Text style={s.label}>Date · Africa/Lagos</Text><TextInput accessibilityLabel="Date" style={s.input} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" editable={!saving} />
      <Text style={s.label}>Description (optional)</Text><TextInput accessibilityLabel="Description" style={s.input} value={narration} onChangeText={setNarration} maxLength={2000} editable={!saving} placeholder="What was it for?" />
      <Text style={s.warning}>Entries without a description stay marked for review.</Text>
      <Text style={s.label}>Purpose</Text><View style={s.chips}>{purposes.map(item => <Pressable key={item.label} accessibilityRole="radio" accessibilityState={{ selected: purpose === item.value }} style={[s.chip, purpose === item.value && s.selectedChip]} disabled={saving} onPress={() => setPurpose(item.value)}><Text style={s.chipText}>{item.label}</Text></Pressable>)}</View>
      <Text style={s.label}>Category (optional)</Text><TextInput accessibilityLabel="Category" style={s.input} value={category} onChangeText={setCategory} maxLength={2000} editable={!saving} placeholder="Your category" />
      <Text style={s.label}>Reference (optional)</Text><TextInput accessibilityLabel="Reference" style={s.input} value={reference} onChangeText={setReference} maxLength={2000} editable={!saving} />
      {error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      <Pressable accessibilityRole="button" style={[s.button, saving && { opacity: 0.5 }]} disabled={saving} onPress={save}><Text style={s.buttonText}>{saving ? 'Saving…' : 'Save transaction'}</Text></Pressable>
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView></Modal>;
}
