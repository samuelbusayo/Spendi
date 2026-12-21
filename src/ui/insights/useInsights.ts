import { useNetworkState } from 'expo-network';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lagosDate } from '../../domain/validation';
import { defaultConfig, fetchStory, offlineReason, usableEndpoint } from '../../insights/client';
import { buildFacts } from '../../insights/facts';
import { offlineStory } from '../../insights/narrator';
import { digests, makeBrief, MemoryBriefStore, type BriefStore } from '../../insights/store';
import type { InsightBrief, InsightScope, Story } from '../../insights/types';
import { useJourney } from '../Journey';
import { useLedgerData } from '../LedgerContext';

/** Web preview keeps gists in memory only; they reset on reload like the sample data. */
const previewStore = new MemoryBriefStore();
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export interface Displayed { story: Story; source: 'ai' | 'offline'; model: string | null; note: string | null; brief: InsightBrief | null; stale: boolean }

export function useInsights(scope: InsightScope) {
  const { rows, links = [], session, refreshing } = useLedgerData();
  const { profile } = useJourney();
  const tone = profile.gistTone;
  const config = useMemo(defaultConfig, []);
  const aiAvailable = !!session && !!usableEndpoint(config.endpoint);
  const network = useNetworkState();
  const online = network.isConnected === true && network.isInternetReachable !== false;
  const useAi = aiAvailable && profile.aiStories && online;
  const today = lagosDate();
  const facts = useMemo(() => buildFacts({ rows, links, scope, asOf: today, plans: profile.plans }), [rows, links, scope, today, profile.plans]);
  const store: BriefStore = session?.briefs ?? previewStore;
  const profileId = session?.profileId ?? 'preview';

  const [briefs, setBriefs] = useState<InsightBrief[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const attempted = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    store.list(profileId).then(list => { if (active) { setBriefs(list); setLoaded(true); } })
      .catch(() => { if (active) { setError('Could not read your gist history.'); setLoaded(true); } });
    return () => { active = false; };
  }, [store, profileId]);

  // Today's gist for this scope and tone, if one was made.
  const latest = briefs.find(brief => brief.scope === scope && brief.tone === tone && brief.to === facts.period.to) ?? null;
  const history = useMemo(() => digests(briefs, facts), [briefs, facts]);
  const hasActivity = facts.totals.spent.kobo > 0 || facts.totals.earned.kobo > 0;

  const generate = useCallback(async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const result = await fetchStory(facts, tone, history, config, useAi);
      const brief = makeBrief({ id: newId(), createdAt: new Date().toISOString(), facts, story: result.story, tone,
        source: result.source, model: result.source === 'ai' ? result.model : null });
      setNote(result.source === 'offline' && result.reason !== 'ai_off' ? offlineReason(result.reason) : null);
      if (hasActivity) {
        await store.save(profileId, brief).catch(() => setError('This gist could not be saved to your history.'));
        setBriefs(list => [brief, ...list.filter(item => item.id !== brief.id)]);
      }
    } finally {
      setBusy(false);
    }
  }, [busy, facts, tone, history, config, useAi, hasActivity, store, profileId]);

  // One automatic gist per day, scope and tone, once the ledger has loaded.
  useEffect(() => {
    const key = `${scope}:${tone}:${facts.period.to}:${useAi}`;
    if (!loaded || refreshing || busy || !hasActivity || attempted.current.has(key)) return;
    if (latest && (!useAi || latest.source === 'ai')) return;
    attempted.current.add(key);
    void generate();
  }, [loaded, refreshing, latest, busy, hasActivity, scope, tone, facts.period.to, useAi, generate]);

  // Retry a failed AI gist once when connectivity or consent returns.
  const wasAi = useRef(useAi);
  useEffect(() => {
    if (!useAi && wasAi.current) attempted.current.clear();
    wasAi.current = useAi;
  }, [useAi]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = useMemo(() => offlineStory(facts, tone, history), [facts, tone, history]);
  const displayed: Displayed = latest
    ? { story: latest.story, source: latest.source, model: latest.model, note, brief: latest, stale: latest.metrics.spentKobo !== facts.totals.spent.kobo || latest.metrics.earnedKobo !== facts.totals.earned.kobo }
    : { story: preview, source: 'offline', model: null, note, brief: null, stale: false };

  return { facts, briefs, history, displayed, busy, error, generate, aiAvailable, online, useAi, tone, loaded };
}
