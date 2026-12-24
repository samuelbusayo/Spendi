import type { LedgerDatabase } from '../db/connection';
import { hashPassword, parseCredential, verifyPassword, DEFAULT_ITERATIONS } from './password';
import { SECRET_KEYS, type SecretStore } from './secretStore';
import { generateRecoveryCode, normalizeRecoveryCode } from './recovery';

export type ProfileKind = 'guest' | 'email';

export type GoogleIdentity = {session?:string;subject:string;email:string;first?:string;last?:string};
export interface ActiveAccount {
  google?: boolean;
  profileId: string;
  kind: ProfileKind;
  email: string | null;
  manualSourceId: string;
}

export class AuthError extends Error {
  constructor(public readonly code: 'invalid_email' | 'weak_password' | 'exists' | 'bad_credentials' | 'bad_recovery' | 'not_email_account' | 'same_password' | 'locked' | 'storage' | 'google', message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface AuthDeps {
  db: LedgerDatabase;
  ledger: { ensureGuest(): Promise<string>; ensureManualSource(profileId: string): Promise<string> };
  secrets: SecretStore;
  googleIdentity?: () => Promise<GoogleIdentity>;
  newId: () => string;
  randomBytes: (n: number) => Uint8Array;
  now?: () => Date;
  iterations?: number;
}

export const MIN_PASSWORD = 8;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 30_000;

export function normalizeEmail(value: string): string { return value.trim().toLowerCase(); }
export function isValidEmail(value: string): boolean {
  const email = normalizeEmail(value);
  return email.length <= 254 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email);
}
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (password.length > 128) return 'Use 128 characters or fewer.';
  if (!/[A-Za-z]/.test(password) || !/[^A-Za-z]/.test(password)) return 'Mix letters with numbers or symbols.';
  return null;
}

/**
 * C1 accounts. Guest is the default and needs no network. Email accounts are
 * optional, separate on-device profiles: records never cross profiles, and
 * signing out returns to the guest ledger. Password hashes live in secure
 * storage; no plaintext password or token touches SQLite or logs.
 *
 * Recovery is offline: an optional one-time recovery code (hash in secure
 * storage) resets a forgotten password. There is no email reset, because no
 * server can send one; without a saved code a forgotten password cannot be reset.
 *
 * A remote identity provider can replace `register`/`signIn` later without
 * changing callers (C2 keeps preference sync opt-in).
 */
export class AuthService {
  private failures = new Map<string, { count: number; until: number }>();
  private now: () => Date;
  constructor(private deps: AuthDeps) { this.now = deps.now ?? (() => new Date()); }

  /** Restores the last active profile, falling back to the guest profile. */
  async restore(): Promise<ActiveAccount> {
    const stored = await this.deps.secrets.getItem(SECRET_KEYS.activeProfile).catch(() => null);
    if (stored) {
      const profile = await this.deps.db.getFirstAsync<{ id: string; kind: ProfileKind; name: string }>('SELECT id, kind, name FROM profiles WHERE id = ?', stored);
      if (profile) return this.activate(profile.id, profile.kind, profile.kind === 'email' ? profile.name : null, false);
    }
    return this.activate(await this.deps.ledger.ensureGuest(), 'guest', null, false);
  }

  async continueAsGuest(): Promise<ActiveAccount> {
    const id = await this.deps.ledger.ensureGuest();
    return this.activate(id, 'guest', null);
  }

  /** A Google subject owns a separate local ledger, even if a password profile uses the same address. */
  async signInWithGoogle() {
    if (!this.deps.googleIdentity) throw new AuthError('google','Google sign-in is unavailable on this device.');
    const identity = await this.deps.googleIdentity();
    const email = normalizeEmail(identity.email);
    if (!identity.subject || !isValidEmail(email)) throw new AuthError('google','Google did not provide a verified identity.');
    // A non-email key keeps password and recovery lookups isolated.
    const key = 'google:' + encodeURIComponent(identity.subject);
    let id = this.deps.newId();
    await this.deps.db.transactionAsync(async tx => {
      const existing = await tx.getFirstAsync<{id:string}>("SELECT id FROM profiles WHERE kind = 'email' AND name = ?", key);
      if (existing) id = existing.id;
      else await tx.runAsync("INSERT INTO profiles(id, name, kind, created_at) VALUES (?,?,'email',?)", id, key, this.now().toISOString());
    });
    if(identity.session)await this.deps.secrets.setItem('spendi.mail.session.'+id,identity.session);
    await this.deps.secrets.setItem('spendi.google.email.'+id,email);
    return {account:await this.activate(id,'email',key),first:identity.first,last:identity.last};
  }

  async register(emailInput: string, password: string): Promise<ActiveAccount> {
    const email = normalizeEmail(emailInput);
    if (!isValidEmail(email)) throw new AuthError('invalid_email', 'Enter a valid email address.');
    const problem = passwordProblem(password);
    if (problem) throw new AuthError('weak_password', problem);
    if (await this.findEmail(email)) throw new AuthError('exists', 'An account with this email already exists on this device. Sign in instead.');
    const id = this.deps.newId();
    const credential = await hashPassword(password, this.deps.randomBytes, this.deps.iterations ?? DEFAULT_ITERATIONS);
    try {
      await this.deps.secrets.setItem(SECRET_KEYS.credential(id), JSON.stringify(credential));
    } catch {
      throw new AuthError('storage', 'Secure storage is unavailable, so the account was not created. You can keep using Spendi as a guest.');
    }
    let duplicate = false;
    try {
      await this.deps.db.transactionAsync(async tx => {
        if (await tx.getFirstAsync("SELECT id FROM profiles WHERE kind = 'email' AND name = ?", email)) { duplicate = true; return; }
        await tx.runAsync("INSERT INTO profiles(id, name, kind, created_at) VALUES (?,?,'email',?)", id, email, this.now().toISOString());
      });
    } catch (error) {
      await this.deps.secrets.deleteItem(SECRET_KEYS.credential(id)).catch(() => undefined);
      throw error;
    }
    if (duplicate) {
      await this.deps.secrets.deleteItem(SECRET_KEYS.credential(id)).catch(() => undefined);
      throw new AuthError('exists', 'An account with this email already exists on this device. Sign in instead.');
    }
    return this.activate(id, 'email', email);
  }

  async signIn(emailInput: string, password: string): Promise<ActiveAccount> {
    const email = normalizeEmail(emailInput);
    const key = `signin:${email}`;
    this.checkLock(key);
    const profile = isValidEmail(email) ? await this.findEmail(email) : null;
    const ok = profile ? await this.passwordMatches(profile.id, password) : false;
    if (!profile || !ok) {
      this.recordFailure(key);
      throw new AuthError('bad_credentials', 'Email or password is incorrect.');
    }
    this.failures.delete(key);
    return this.activate(profile.id, 'email', email);
  }

  /** Whether an email profile has a saved recovery code. Signed-in callers only. */
  async hasRecoveryCode(profileId: string): Promise<boolean> {
    return (await this.deps.secrets.getItem(SECRET_KEYS.recovery(profileId)).catch(() => null)) !== null;
  }

  /**
   * Creates (or replaces) the recovery code for a signed-in email profile after
   * re-checking its password. Returns the plaintext code once; only its hash is
   * stored, and any previous code stops working.
   */
  async createRecoveryCode(profileId: string, password: string): Promise<string> {
    await this.requireEmailProfile(profileId);
    const key = `password:${profileId}`;
    this.checkLock(key);
    if (!(await this.passwordMatches(profileId, password))) {
      this.recordFailure(key);
      throw new AuthError('bad_credentials', 'Password is incorrect.');
    }
    this.failures.delete(key);
    const code = await this.storeRecoveryCode(profileId);
    if (!code) throw new AuthError('storage', 'Secure storage is unavailable, so no recovery code was created.');
    return code;
  }

  /** Changes a signed-in email profile's password. The recovery code is unchanged. */
  async changePassword(profileId: string, currentPassword: string, nextPassword: string): Promise<void> {
    await this.requireEmailProfile(profileId);
    const key = `password:${profileId}`;
    this.checkLock(key);
    if (!(await this.passwordMatches(profileId, currentPassword))) {
      this.recordFailure(key);
      throw new AuthError('bad_credentials', 'Current password is incorrect.');
    }
    this.failures.delete(key);
    const problem = passwordProblem(nextPassword);
    if (problem) throw new AuthError('weak_password', problem);
    if (nextPassword === currentPassword) throw new AuthError('same_password', 'Choose a password you have not just used.');
    await this.storePassword(profileId, nextPassword);
  }

  /**
   * Resets a forgotten password with the account's recovery code, then signs in.
   * The used code is replaced by a new one, returned once for the user to save.
   * `recoveryCode` is null only if secure storage refused the new code; the old
   * code then remains the valid one.
   */
  async resetPassword(emailInput: string, recoveryCodeInput: string, nextPassword: string): Promise<{ account: ActiveAccount; recoveryCode: string | null }> {
    const email = normalizeEmail(emailInput);
    const key = `recovery:${email}`;
    this.checkLock(key);
    const problem = passwordProblem(nextPassword);
    if (problem) throw new AuthError('weak_password', problem);
    const profile = isValidEmail(email) ? await this.findEmail(email) : null;
    const code = normalizeRecoveryCode(recoveryCodeInput);
    const stored = profile ? parseCredential(await this.deps.secrets.getItem(SECRET_KEYS.recovery(profile.id)).catch(() => null)) : null;
    const ok = stored && code ? await verifyPassword(code, stored) : false;
    if (!profile || !ok) {
      this.recordFailure(key);
      throw new AuthError('bad_recovery', 'Email or recovery code is incorrect.');
    }
    this.failures.delete(key);
    this.failures.delete(`signin:${email}`);
    this.failures.delete(`password:${profile.id}`);
    await this.storePassword(profile.id, nextPassword);
    const recoveryCode = await this.storeRecoveryCode(profile.id);
    return { account: await this.activate(profile.id, 'email', email), recoveryCode };
  }

  /** Email records stay on this device under their own profile. */
  signOut(): Promise<ActiveAccount> { return this.continueAsGuest(); }

  async deviceAccounts(): Promise<{ profileId: string; email: string }[]> {
    const rows = await this.deps.db.getAllAsync<{ id: string; name: string }>("SELECT id, name FROM profiles WHERE kind = 'email' ORDER BY created_at");
    return rows.filter(row=>isValidEmail(row.name)).map(row => ({ profileId: row.id, email: row.name }));
  }

  private checkLock(key: string) {
    const lock = this.failures.get(key);
    const nowMs = this.now().getTime();
    if (lock && lock.until > nowMs) {
      throw new AuthError('locked', `Too many attempts. Try again in ${Math.ceil((lock.until - nowMs) / 1000)} seconds.`);
    }
  }

  private recordFailure(key: string) {
    const lock = this.failures.get(key);
    const nowMs = this.now().getTime();
    const lockExpired = lock !== undefined && lock.until !== 0 && lock.until <= nowMs;
    const count = (lockExpired ? 0 : lock?.count ?? 0) + 1;
    this.failures.set(key, { count, until: count >= MAX_ATTEMPTS ? nowMs + LOCK_MS : 0 });
  }

  private async passwordMatches(profileId: string, password: string): Promise<boolean> {
    const credential = parseCredential(await this.deps.secrets.getItem(SECRET_KEYS.credential(profileId)).catch(() => null));
    return credential ? verifyPassword(password, credential) : false;
  }

  private async requireEmailProfile(profileId: string) {
    const row = await this.deps.db.getFirstAsync<{ kind: ProfileKind }>('SELECT kind FROM profiles WHERE id = ?', profileId);
    if (row?.kind !== 'email') throw new AuthError('not_email_account', 'Guest profiles have no password. Create an email account first.');
  }

  private async storePassword(profileId: string, password: string) {
    const credential = await hashPassword(password, this.deps.randomBytes, this.deps.iterations ?? DEFAULT_ITERATIONS);
    try { await this.deps.secrets.setItem(SECRET_KEYS.credential(profileId), JSON.stringify(credential)); }
    catch { throw new AuthError('storage', 'Secure storage is unavailable, so the password was not changed.'); }
  }

  /** Returns the new plaintext code, or null if secure storage refused it (the old code stays). */
  private async storeRecoveryCode(profileId: string): Promise<string | null> {
    const code = generateRecoveryCode(this.deps.randomBytes);
    const hash = await hashPassword(normalizeRecoveryCode(code)!, this.deps.randomBytes, this.deps.iterations ?? DEFAULT_ITERATIONS);
    try { await this.deps.secrets.setItem(SECRET_KEYS.recovery(profileId), JSON.stringify(hash)); return code; }
    catch { return null; }
  }

  private findEmail(email: string) {
    return this.deps.db.getFirstAsync<{ id: string }>("SELECT id FROM profiles WHERE kind = 'email' AND name = ?", email);
  }

  private async activate(profileId: string, kind: ProfileKind, email: string | null, persist = true): Promise<ActiveAccount> {
    const google = kind==='email' && email?.startsWith('google:');
    if (google) {
      email = await this.deps.secrets.getItem('spendi.google.email.'+profileId);
      if (!email) throw new AuthError('storage','Google profile unavailable. Try again.');
    }
    const manualSourceId = await this.deps.ledger.ensureManualSource(profileId);
    if (persist) {
      try { await this.deps.secrets.setItem(SECRET_KEYS.activeProfile, profileId); }
      catch {
        if (kind !== 'guest') throw new AuthError('storage', 'Could not save the session. Please sign in again.');
        await this.deps.secrets.deleteItem(SECRET_KEYS.activeProfile);
      }
    }
    return { profileId, kind, email, manualSourceId, ...(google?{google:true}:{}) };
  }
}
