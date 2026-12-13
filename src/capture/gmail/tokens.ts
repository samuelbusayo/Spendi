import type { SecretStore } from '../../accounts/secretStore';
import { ConsentRequiredError, TransientError } from '../errors';
import { sha256Hex } from '../hash';

export interface GoogleAuthorization {
  authorize(email: string | null, interactive: boolean): Promise<string>;
  clearToken(token: string): Promise<void>;
  revoke(email: string): Promise<void>;
}

/** Profile-scoped mailbox binding. Only Play services caches tokens across sessions. */
export class GmailTokenManager {
  private token: string | null = null;
  private email: string | null = null;

  constructor(private store: SecretStore, private oauth: GoogleAuthorization, private key: string, private readonly selectedEmail?:string) {}

  private async authorize(email: string | null, interactive: boolean): Promise<string> {
    try {
      return await this.oauth.authorize(email, interactive);
    } catch (error) {
      if ((error as { code?: string })?.code === 'ERR_GMAIL_CONSENT') throw new ConsentRequiredError();
      throw new TransientError('Google authorization failed. Check Google Play services, OAuth setup and connectivity.');
    }
  }

  /** The only interactive path. Bind the selected mailbox before reading any messages. */
  async connect(getEmail: (token: string) => Promise<string>): Promise<void> {
    const previous = await this.store.getItem(this.key);
    const target = this.selectedEmail ?? previous;
    const token = await this.authorize(target, true);
    const email = (await getEmail(token)).trim().toLowerCase();
    if (!email || (target && target !== email)) throw new ConsentRequiredError();
    await this.store.setItem(this.key, email);
    this.email = email;
    this.token = token;
  }

  async check(): Promise<void> {
    this.token = null;
    this.email = await this.store.getItem(this.key);
    if (!this.email || (this.selectedEmail && this.email !== this.selectedEmail)) throw new ConsentRequiredError();
    this.token = await this.authorize(this.email, false);
  }

  get mailboxKey(): string {
    if (!this.email) throw new ConsentRequiredError();
    return sha256Hex(this.email);
  }

  async getAccessToken(force = false): Promise<string> {
    if (!this.email || !this.token) throw new ConsentRequiredError();
    if (force) {
      const old = this.token;
      this.token = null;
      try { await this.oauth.clearToken(old); }
      catch { throw new TransientError('Could not renew Gmail access. Retry when online.'); }
      this.token = await this.authorize(this.email, false);
    }
    return this.token;
  }

  async revoke(): Promise<void> {
    this.token = null;
    this.email = null;
    const email = await this.store.getItem(this.key);
    await this.store.deleteItem(this.key);
    if (email) await this.oauth.revoke(email);
  }
}
