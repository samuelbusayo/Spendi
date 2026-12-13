import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MessageCircleMore from 'lucide-react-native/icons/message-circle-more';
import SendHorizontal from 'lucide-react-native/icons/send-horizontal';
import Sparkles from 'lucide-react-native/icons/sparkles';
import X from 'lucide-react-native/icons/x';
import { defaultConfig, fetchReply, usableEndpoint } from '../../insights/client';
import { useJourney } from '../Journey';
import type { BriefDigest, ChatTurn, GistTone, LifestyleFacts, Story } from '../../insights/types';
import { colors as c } from '../theme';

/** Floating "Ask Spendi" button and the chat it opens. Conversation stays in memory. */
interface Props { facts: LifestyleFacts; story: Story; history: BriefDigest[]; tone: GistTone; useAi: boolean }
type Message = ChatTurn & { id: string; source?: 'ai' | 'offline' };

const STARTERS: Record<GistTone, string[]> = {
  pidgin: ['Break down my spending', 'Why my top category high like this?', 'Compare am with before', 'Which day I dey spend pass?', 'How I fit save more?'],
  english: ['Break down my spending', 'Why is my top category so high?', 'Compare with before', 'Which day do I spend most?', 'How can I save more?'],
};

export function GistChatButton(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Ask Spendi about your insights" onPress={() => setOpen(true)}
      style={({ pressed }) => [{ position: 'absolute', right: 18, bottom: 104, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingLeft: 16, paddingRight: 20,
        borderRadius: 28, backgroundColor: c.ink, borderWidth: 2, borderColor: c.lime, boxShadow: '0 8px 24px rgba(12,35,26,.28)', elevation: 6 } as object, pressed && { opacity: 0.9 }]}>
      <MessageCircleMore size={22} color={c.lime} strokeWidth={2.2} />
      <Text style={{ color: c.paper, fontWeight: '800', fontSize: 15 }}>Ask Spendi</Text>
    </Pressable>
    {open && <GistChat {...props} close={() => setOpen(false)} />}
  </>;
}

function GistChat({ facts, story, history, tone, useAi, close }: Props & { close: () => void }) {
  const config = useRef(defaultConfig()).current;
  const { save, profile } = useJourney();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const canUseAi = !!usableEndpoint(config.endpoint);
  const greeting = tone === 'pidgin'
    ? `${story.headline}. Wetin you wan make I explain? Ask me anything about ${facts.period.label}.`
    : `${story.headline}. What would you like explained? Ask me anything about ${facts.period.label}.`;
  const [messages, setMessages] = useState<Message[]>([{ id: 'hello', role: 'assistant', text: greeting }]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); }, [messages, busy]);

  async function send(text: string) {
    const question = text.trim().slice(0, 500);
    if (!question || busy) return;
    const next: Message[] = [...messages, { id: `u${Date.now()}`, role: 'user', text: question }];
    setMessages(next); setDraft(''); setBusy(true);
    try {
      const turns = next.filter(message => message.id !== 'hello').map(({ role, text: body }) => ({ role, text: body }));
      const reply = await fetchReply({ facts, story, history, turns, tone }, config, useAi);
      setMessages(list => [...list, { id: `a${Date.now()}`, role: 'assistant', text: reply.text, source: reply.source }]);
    } catch {
      setMessages(list => [...list, { id: `e${Date.now()}`, role: 'assistant', text: 'Something went wrong. Please try again.', source: 'offline' }]);
    } finally {
      setBusy(false);
    }
  }

  return <Modal visible animationType="slide" onRequestClose={close}>
    <SafeAreaView style={{ flex: 1, backgroundColor: '#F6F8F3' }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: c.line, backgroundColor: c.paper }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.ink, alignItems: 'center', justifyContent: 'center' }}><Sparkles size={20} color={c.lime} /></View>
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={{ color: c.ink, fontWeight: '800', fontSize: 18 }}>Spendi Gist</Text>
            <Text style={{ color: c.muted, fontSize: 12.5 }}>{useAi ? 'AI online' : profile.aiStories && canUseAi ? 'Offline · AI resumes when connected' : 'Offline answers'} · {facts.period.label}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close chat" onPress={close} hitSlop={8}
            style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: c.mist }}><X size={22} color={c.ink} /></Pressable>
        </View>
        {!profile.aiStories && canUseAi && <View style={{ margin: 12, marginBottom: 0, padding: 14, gap: 8, borderRadius: 18, backgroundColor: c.paper, borderWidth: 1, borderColor: c.line }}>
          <Text style={{ color: c.ink, fontWeight: '700', fontSize: 15 }}>Answers are offline</Text>
          <Text style={{ color: c.muted, fontSize: 13, lineHeight: 18 }}>Allow automatic AI stories and chat when online. Spendi sends chat messages, spending summaries, known merchant names and recent gists to its AI service (OpenAI). Avoid typing private details. Offline answers work without internet. You can turn AI off in Insights.</Text>
          <Pressable accessibilityRole="button" disabled={saving} onPress={async () => {
              setSaving(true);
              setFailed(!await save({ aiStories: true }));
              setSaving(false);
            }}
            style={{ alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 24, backgroundColor: c.lime }}>
            <Text style={{ color: c.ink, fontWeight: '800' }}>Allow automatic AI</Text>
          </Pressable>
          {failed && <Text accessibilityRole="alert">Could not save your choice. Try again.</Text>}
        </View>}
        <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
          {messages.map(message => <Bubble key={message.id} message={message} />)}
          {busy && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', backgroundColor: c.paper, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: c.line }}>
            <ActivityIndicator color={c.ink} size="small" /><Text style={{ color: c.muted }}>{tone === 'pidgin' ? 'Gist dey come…' : 'Thinking…'}</Text></View>}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 8 }} style={{ flexGrow: 0 }}>
          {STARTERS[tone].map(item => <Pressable key={item} accessibilityRole="button" disabled={busy} onPress={() => void send(item)}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: c.ink, backgroundColor: c.paper, opacity: busy ? 0.5 : 1 }}>
            <Text style={{ color: c.ink, fontWeight: '600', fontSize: 13.5 }}>{item}</Text></Pressable>)}
        </ScrollView>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 16, paddingBottom: 12, paddingTop: 4 }}>
          <TextInput accessibilityLabel="Ask about your insights" value={draft} onChangeText={setDraft} placeholder={tone === 'pidgin' ? 'Ask me anything…' : 'Ask about your money…'}
            placeholderTextColor="#8FA19B" multiline maxLength={500} onSubmitEditing={() => void send(draft)} blurOnSubmit
            style={{ flex: 1, minHeight: 52, maxHeight: 120, borderRadius: 26, borderWidth: 1, borderColor: c.line, backgroundColor: c.paper, paddingHorizontal: 18, paddingVertical: 14, fontSize: 16, color: c.ink }} />
          <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={!draft.trim() || busy} onPress={() => void send(draft)}
            style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.lime, borderWidth: 1.5, borderColor: c.ink, alignItems: 'center', justifyContent: 'center', opacity: !draft.trim() || busy ? 0.5 : 1 }}>
            <SendHorizontal size={22} color={c.ink} />
          </Pressable>
        </View>
        <Text style={{ color: c.muted, fontSize: 11.5, textAlign: 'center', paddingBottom: 8, paddingHorizontal: 16 }}>Spendi reads records only. It can’t move money. Check important decisions yourself.</Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}

function Bubble({ message }: { message: Message }) {
  const mine = message.role === 'user';
  return <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '86%', gap: 4 }}>
    <View style={{ backgroundColor: mine ? c.ink : c.paper, borderRadius: 20, borderBottomRightRadius: mine ? 6 : 20, borderBottomLeftRadius: mine ? 20 : 6,
      paddingHorizontal: 16, paddingVertical: 12, borderWidth: mine ? 0 : 1, borderColor: c.line }}>
      <Text selectable style={{ color: mine ? c.paper : c.ink, fontSize: 15.5, lineHeight: 22 }}>{message.text}</Text>
    </View>
    {message.source === 'offline' && <Text style={{ color: c.muted, fontSize: 11.5, marginLeft: 6 }}>Offline answer</Text>}
  </View>;
}
