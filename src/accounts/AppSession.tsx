import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
  googleIdentity?: AuthDeps['googleIdentity'];
  adapters(profileId: string, mailbox?:string): Record<ConnectableSourceKind, IngestionAdapter>;
  newId: () => string;
  randomBytes: (n: number) => Uint8Array;
}

type AccountInfo = {email:string;google?:boolean;first?:string;last?:string;phone?:string};
interface AppSessionValue {
  account: ActiveAccount;
  onboarded: boolean;
  completeOnboarding(): Promise<void>;
  restartOnboarding(): Promise<void>;
  auth: {
    register(email: string, password: string): Promise<void>;
    signIn(email: string, password: string): Promise<AccountInfo>;
    google():Promise<AccountInfo>;
    signOut(): Promise<void>;
    continueAsGuest(): Promise<void>;
    /** Signed-in email profile only. */
    hasRecoveryCode(): Promise<boolean>;
    /** Returns the new code once; show it and ask the user to save it. */
    createRecoveryCode(password: string): Promise<string>;
    changePassword(currentPassword: string, nextPassword: string): Promise<void>;
    /** Signs in on success. Returns the replacement code (null if it could not be saved; the old code then still works). */
    resetPassword(email: string, recoveryCode: string, nextPassword: string): Promise<string | null>;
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
      setOnboarded(restored.kind === 'email' && flag === 'gmail-v2.' + restored.profileId);
      setAccount(restored);
    })().catch(() => { if (live) setStartError(true); });
    return () => { live = false; };
  }, [auth, deps, attempt]);

  const profileId = account?.profileId;
  const mailbox = account?.google ? account.email ?? undefined : undefined;
  const controller = useMemo(() => {
    if (!profileId) return null;
    const adapters = deps.adapters(profileId,mailbox);
    return new SourceSyncController({ profileId, repo, getAdapter: kind => adapters[kind] });
  }, [profileId, mailbox, deps, repo]);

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
    if (!controller || !onboarded) return;
    const lifecycle = new AbortController();
    lastForegroundSync.current = 0;
    void foreground(lifecycle.signal).catch(() => undefined);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void foreground(lifecycle.signal).catch(() => undefined); });
    const timer=setInterval(()=>{
      if(AppState.currentState==='active')void foreground(lifecycle.signal).catch(()=>undefined);
    },AUTO_SYNC_AFTER_MS);
    return () => { clearInterval(timer); lifecycle.abort(); sub.remove(); };
  }, [controller, foreground, onboarded]);

  if (startError || !account || !controller) return <>{fallback({ error: startError, retry: () => setAttempt(n => n + 1) })}</>;

  const bump = () => setLedgerVersion(v => v + 1);
  async function signedIn(active:ActiveAccount, first?:string, last?:string):Promise<AccountInfo>{
    const saved = await preferences.get<Pick<AccountInfo,'first'|'last'|'phone'>>(active.profileId,'journey',{}).catch(()=>null);
    setAccount(active);
    return {email:active.email!, google:active.google, first:saved?.first||first,last:saved?.last||last,phone:saved?.phone};
  }
  const value: AppSessionValue = {
    account, onboarded, controller, sources: sources?.controller === controller ? sources : { sms: null, gmail: null }, ledgerVersion, preferences,
    completeOnboarding: async () => { await deps.secrets.setItem(SECRET_KEYS.onboarded, 'gmail-v2.' + account.profileId).catch(() => undefined); setOnboarded(true); },
    restartOnboarding: async () => { await deps.secrets.deleteItem(SECRET_KEYS.onboarded).catch(() => undefined); setOnboarded(false); },
    auth: {
      register: async (email, password) => setAccount(await auth.register(email, password)),
      signIn: async (email, password) => signedIn(await auth.signIn(email, password)),
      google:async()=>{
        const result=await auth.signInWithGoogle();
        return signedIn(result.account,result.first,result.last);
      },
      signOut: async () => {
        const guest=await auth.signOut();
        if(account.google){
          const {mailLogout}=await import('../capture/gmail/remote');
          await mailLogout(account.profileId,deps.secrets);
        }
        setOnboarded(false);
        setAccount(guest);
      },
      continueAsGuest: async () => { if (account.kind !== 'guest') setAccount(await auth.continueAsGuest()); },
      hasRecoveryCode: () => account.kind === 'email' ? auth.hasRecoveryCode(account.profileId) : Promise.resolve(false),
      createRecoveryCode: password => auth.createRecoveryCode(account.profileId, password),
      changePassword: (current, next) => auth.changePassword(account.profileId, current, next),
      resetPassword: async (email, code, next) => {
        const result = await auth.resetPassword(email, code, next);
        setAccount(result.account);
        return result.recoveryCode;
      },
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
