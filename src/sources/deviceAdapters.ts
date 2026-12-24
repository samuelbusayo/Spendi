import {mailEnabled,remoteSource} from '../capture/gmail/remote';
import {Preferences} from '../settings/preferences';
import {bankKey, registeredScope, type Registration} from '../capture/registeredBanks';
import {TransientError} from '../capture/errors';
import { randomUUID } from 'expo-crypto';
import type { LocalSession } from '../db/open';
import { expoSecretStore } from '../accounts/expoSecretStore';
import { ConsentRequiredError } from '../capture/errors';
import { DEFAULT_SENDER_RULES, gmailSenderQuery } from '../capture/senders';
import { GmailReader } from '../capture/gmail/gmailReader';
import { GmailClient } from '../capture/gmail/gmailClient';
import { googleAuthorization } from '../capture/gmail/googleAuth';
import { GmailTokenManager } from '../capture/gmail/tokens';
import { captureAdapter } from './captureBridge';
import { unavailableAdapter } from './registry';

export function createDeviceAdapters({ db, ledger }: LocalSession, profileId: string, mailbox?:string) {
  const common = {
    db, ledger, newId: randomUUID,
    detector: { senderRules: DEFAULT_SENDER_RULES, defaultCurrency: 'NGN', allowUnverifiedSenders: false },
  };
  const window = { lookbackDays: 30, pageSize: 50 };
  const sms = unavailableAdapter('sms', 'Gmail is the only automatic source.');
  const key = 'spendi.gmail.mailbox.' + profileId;
  if (!googleAuthorization) {
    const gmail = unavailableAdapter('gmail', 'Gmail requires the Android build with Google Play services.');
    gmail.revokeAccess = async () => { await expoSecretStore.deleteItem(key); throw new Error('Remove access at Google'); };
    return { sms, gmail };
  }
  if(mailEnabled){
    if(!mailbox)return {sms,gmail:unavailableAdapter('gmail','Sign in with Google to connect Gmail. Manual entry and statement imports remain available.')};
    const remote=remoteSource(profileId,expoSecretStore);
    return {sms,gmail:captureAdapter({...common,...remote,channel:'gmail',accountScope:async()=>{
      const entries=await new Preferences(db).get<Registration[]>(profileId,bankKey,[]);
      const {rules,resolve}=registeredScope(entries);
      if(!rules.length)throw new TransientError('Add a bank account before connecting Gmail.');
      return {rules,resolveAccount:async hint=>resolve(hint)};
    }})};
  }
  const tokens = new GmailTokenManager(expoSecretStore, googleAuthorization, key, mailbox);
  const gmail = captureAdapter({
    ...common, channel: 'gmail',
    accountScope: async () => {
      const entries=await new Preferences(db).get<Registration[]>(profileId,bankKey,[]);
      const {rules,resolve}=registeredScope(entries);
      if(!rules.length)throw new TransientError('Add a bank account before connecting Gmail.');
      return {rules,resolveAccount:async hint=>resolve(hint)};
    },
    reader: (_, signal, detector) => new GmailReader(new GmailClient(tokens, fetch, undefined, signal), {
      ...window, senderQuery: gmailSenderQuery(detector.senderRules!), mailboxKey: tokens.mailboxKey,
    }),
    access: {
      unsupportedReason: () => null,
      check: async () => {
        try { await tokens.check(); return 'granted'; }
        catch (error) {
          if (error instanceof ConsentRequiredError) return 'expired';
          throw error;
        }
      },
      request: async () => {
        try {
          await tokens.connect(token => new GmailClient({ getAccessToken: async () => token }, fetch).profileEmail());
          return 'granted';
        } catch (error) {
          if (error instanceof ConsentRequiredError) return 'denied';
          throw error;
        }
      },
      revoke: () => tokens.revoke(),
    },
  });
  return { sms, gmail };
}
