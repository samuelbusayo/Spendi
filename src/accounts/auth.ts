import type { LedgerDatabase } from '../db/connection';
import { hashPassword, parseCredential, verifyPassword, DEFAULT_ITERATIONS } from './password';
import { SECRET_KEYS, type SecretStore } from './secretStore';

export type ProfileKind = 'guest' | 'email';

export interface ActiveAccount {
  profileId: string;
  kind: ProfileKind;
  email: string | null;
  manualSourceId: string;
}

export class AuthError extends Error {
  constructor(public readonly code: 'invalid_email' | 'weak_password' | 'exists' | 'bad_credentials' | 'locked' | 'storage', message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface AuthDeps {
  db: LedgerDatabase;
  ledger: { ensureGuest(): Promise<string>; ensureManualSource(profileId: string): Promise<string> };
  secrets: SecretStore;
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
    const lock = this.failures.get(email);
    const nowMs = this.now().getTime();
    if (lock && lock.until > nowMs) {
      throw new AuthError('locked', `Too many attempts. Try again in ${Math.ceil((lock.until - nowMs) / 1000)} seconds.`);
    }
    const profile = isValidEmail(email) ? await this.findEmail(email) : null;
    const credential = profile ? parseCredential(await this.deps.secrets.getItem(SECRET_KEYS.credential(profile.id)).catch(() => null)) : null;
    const ok = credential ? await verifyPassword(password, credential) : false;
    if (!profile || !ok) {
      const lockExpired = lock !== undefined && lock.until !== 0 && lock.until <= nowMs;
      const count = (lockExpired ? 0 : lock?.count ?? 0) + 1;
      this.failures.set(email, { count, until: count >= MAX_ATTEMPTS ? nowMs + LOCK_MS : 0 });
      throw new AuthError('bad_credentials', 'Email or password is incorrect.');
    }
    this.failures.delete(email);
    return this.activate(profile.id, 'email', email);
  }

  /** Email records stay on this device under their own profile. */
  signOut(): Promise<ActiveAccount> { return this.continueAsGuest(); }

  async deviceAccounts(): Promise<{ profileId: string; email: string }[]> {
    const rows = await this.deps.db.getAllAsync<{ id: string; name: string }>("SELECT id, name FROM profiles WHERE kind = 'email' ORDER BY created_at");
    return rows.map(row => ({ profileId: row.id, email: row.name }));
  }

  private findEmail(email: string) {
    return this.deps.db.getFirstAsync<{ id: string }>("SELECT id FROM profiles WHERE kind = 'email' AND name = ?", email);
  }

  private async activate(profileId: string, kind: ProfileKind, email: string | null, persist = true): Promise<ActiveAccount> {
    const manualSourceId = await this.deps.ledger.ensureManualSource(profileId);
    if (persist) {
      try { await this.deps.secrets.setItem(SECRET_KEYS.activeProfile, profileId); }
      catch {
        if (kind !== 'guest') throw new AuthError('storage', 'Could not save the session. Please sign in again.');
        await this.deps.secrets.deleteItem(SECRET_KEYS.activeProfile);
      }
    }
    return { profileId, kind, email, manualSourceId };
  }
}
