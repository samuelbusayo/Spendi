import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { watchSmsInbox } from '../capture/sms/nativeSms';
import { AppState } from 'react-native';
import type { LedgerDatabase } from '../db/connection';
import { AuthService, type ActiveAccount, type AuthDeps } from './auth';
import { SECRET_KEYS, type SecretStore } from './secretStore';
import { SourceRepository } from '../sources/repository';
import { SourceSyncController, type ActionOutcome } from '../sources/controller';
import { CONNECTABLE_SOURCES } from '../sources/registry';
import type { ConnectableSourceKind, SourceView, IngestionAdapter } from '../sources/types';
import { Preferences } from '../settings/preferences';

export interface AppSessionDeps {
  db: LedgerDatabase;
  ledger: AuthDeps['ledger'];
  secrets: SecretStore;
  adapters(profileId: string): Record<ConnectableSourceKind, IngestionAdapter>;
  newId: () => string;
  randomBytes: (n: number) => Uint8Array;
}

interface AppSessionValue {
  account: ActiveAccount;
  onboarded: boolean;
  completeOnboarding(): Promise<void>;
  restartOnboarding(): Promise<void>;
  auth: {
    register(email: string, password: string): Promise<void>;
    signIn(email: string, password: string): Promise<void>;
    signOut(): Promise<void>;
    continueAsGuest(): Promise<void>;
  };
  sources: Record<ConnectableSourceKind, SourceView | null>;
  controller: SourceSyncController;
  runSource(kind: ConnectableSourceKind, action: 'connect' | 'sync' | 'retry'): Promise<ActionOutcome>;
  disconnectSource(kind: ConnectableSourceKind, removeRecords: boolean): Promise<{ removed: number; revokeFailed: boolean }>;
  resetSource(kind: ConnectableSourceKind, removeRecords: boolean): Promise<{ removed: number; outcome: ActionOutcome | null }>;
  resetSamples(): Promise<number>;
  countSourceRecords(sourceId: string): Promise<number>;
  /** Increments whenever source activity may have changed ledger rows. */
  ledgerVersion: number;
  preferences: Preferences;
}

const Ctx = createContext<AppSessionValue | null>(null);
export function useAppSession(): AppSessionValue {
  const value = useContext(Ctx);
  if (!value) throw new Error('App session unavailable');
  return value;
}

const AUTO_SYNC_AFTER_MS = 5 * 60_000;

export function AppSessionProvider({ deps, fallback, children }: {
  deps: AppSessionDeps;
  fallback: (state: { error: boolean; retry: () => void }) => ReactNode;
  children: (state: { account: ActiveAccount; onboarded: boolean }) => ReactNode;
}) {
  const auth = useMemo(() => new AuthService(deps), [deps]);
  const repo = useMemo(() => new SourceRepository(deps.db, deps.newId), [deps]);
  const preferences = useMemo(() => new Preferences(deps.db), [deps]);
  const [account, setAccount] = useState<ActiveAccount | null>(null);
  const [onboarded, setOnboarded] = useState(false);
  const [sources, setSources] = useState<{ sms: SourceView; gmail: SourceView; controller: SourceSyncController } | null>(null);
  const [ledgerVersion, setLedgerVersion] = useState(0);
  const [startError, setStartError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setStartError(false);
    (async () => {
      const [restored, flag] = await Promise.all([auth.restore(), deps.secrets.getItem(SECRET_KEYS.onboarded).catch(() => null)]);
      if (!live) return;
      setOnboarded(flag === '1');
      setAccount(restored);
    })().catch(() => { if (live) setStartError(true); });
    return () => { live = false; };
  }, [auth, deps, attempt]);

  const profileId = account?.profileId;
  const controller = useMemo(() => {
    if (!profileId) return null;
    const adapters = deps.adapters(profileId);
    return new SourceSyncController({ profileId, repo, getAdapter: kind => adapters[kind] });
  }, [profileId, deps, repo]);

  useEffect(() => {
    if (!controller) return;
    let revision = 0;
    const reload = async () => {
      const current = ++revision;
      try {
        const [sms, gmail] = await Promise.all([controller.view('sms'), controller.view('gmail')]);
        if (current === revision) setSources({ sms, gmail, controller });
      } catch {
        if (current === revision) setStartError(true);
      }
    };
    void reload();
    const unsubscribe = controller.subscribe(() => { void reload(); });
    const onSaved = controller.onNewTransactions(() => setLedgerVersion(v => v + 1));
    return () => { revision++; unsubscribe(); onSaved(); controller.cancel(); };
  }, [controller, attempt]);

  // Foreground: detect revoked permissions first (stops reads), then resume stale connected sources.
  const lastForegroundSync = useRef(0);
  const foreground = useCallback(async (signal: AbortSignal) => {
    if (!controller) return;
    await controller.refreshAccess().catch(() => undefined);
    const refreshMail = Date.now() - lastForegroundSync.current >= AUTO_SYNC_AFTER_MS;
    if (refreshMail) lastForegroundSync.current = Date.now();
    let changed = false;
    for (const kind of CONNECTABLE_SOURCES) {
      if (kind === 'gmail' && !refreshMail) continue;
      const view = await controller.view(kind);
      if (!signal.aborted && view.enabled && view.status === 'connected') {
        const outcome = await controller.sync(kind).catch(() => null);
        changed ||= Boolean(outcome?.ok);
      }
    }
    if (changed) setLedgerVersion(v => v + 1);
  }, [controller]);

  useEffect(() => {
    if (!controller) return;
    const lifecycle = new AbortController();
    lastForegroundSync.current = 0;
    void foreground(lifecycle.signal).catch(() => undefined);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void foreground(lifecycle.signal).catch(() => undefined); });
    return () => { lifecycle.abort(); sub.remove(); };
  }, [controller, foreground]);

  const smsEnabled = sources?.controller === controller && sources?.sms.enabled;
  useEffect(() => {
    if (!controller || !smsEnabled) return;
    let stopped = false;
    let scheduled = false;
    const stop = watchSmsInbox(async () => {
      if (scheduled || AppState.currentState !== 'active') return;
      scheduled = true;
      // An insertion can follow the active scan's final query but precede its commit.
      if (controller.isBusy('sms')) await controller.sync('sms').catch(() => undefined);
      scheduled = false;
      if (!stopped && AppState.currentState === 'active') await controller.sync('sms').catch(() => undefined);
    });
    return () => { stopped = true; stop(); };
  }, [controller, smsEnabled]);

  if (startError || !account || !controller) return <>{fallback({ error: startError, retry: () => setAttempt(n => n + 1) })}</>;

  const bump = () => setLedgerVersion(v => v + 1);
  const value: AppSessionValue = {
    account, onboarded, controller, sources: sources?.controller === controller ? sources : { sms: null, gmail: null }, ledgerVersion, preferences,
    completeOnboarding: async () => { await deps.secrets.setItem(SECRET_KEYS.onboarded, '1').catch(() => undefined); setOnboarded(true); },
    restartOnboarding: async () => { await deps.secrets.deleteItem(SECRET_KEYS.onboarded).catch(() => undefined); setOnboarded(false); },
    auth: {
      register: async (email, password) => setAccount(await auth.register(email, password)),
      signIn: async (email, password) => setAccount(await auth.signIn(email, password)),
      signOut: async () => setAccount(await auth.signOut()),
      continueAsGuest: async () => { if (account.kind !== 'guest') setAccount(await auth.continueAsGuest()); },
    },
    runSource: async (kind, action) => {
      const outcome = await controller[action](kind);
      bump();
      return outcome;
    },
    disconnectSource: async (kind, removeRecords) => {
      const result = await controller.disconnect(kind, { removeRecords });
      bump();
      return result;
    },
    resetSamples: async () => {
      const removed = await repo.resetSamples(account.profileId);
      bump();
      return removed;
    },
    countSourceRecords: sourceId => repo.countRecords(account.profileId, sourceId),
    resetSource: async (kind, removeRecords) => {
      const result = await controller.reset(kind, { removeRecords });
      bump();
      return result;
    },
  };
  return <Ctx.Provider value={value}>{children({ account, onboarded })}</Ctx.Provider>;
}
