import { randomUUID } from 'expo-crypto';
import type { LocalSession } from '../db/open';
import { expoSecretStore } from '../accounts/expoSecretStore';
import { ConsentRequiredError } from '../capture/errors';
import { DEFAULT_SENDER_RULES, gmailSenderQuery } from '../capture/senders';
import { androidSmsInbox, requestSmsPermission, smsSupported } from '../capture/sms/nativeSms';
import { SmsReader } from '../capture/sms/smsReader';
import { GmailReader } from '../capture/gmail/gmailReader';
import { GmailClient } from '../capture/gmail/gmailClient';
import { googleAuthorization } from '../capture/gmail/googleAuth';
import { GmailTokenManager } from '../capture/gmail/tokens';
import { captureAdapter } from './captureBridge';
import { unavailableAdapter } from './registry';

export function createDeviceAdapters({ db, ledger }: LocalSession, profileId: string) {
  const common = {
    db, ledger, newId: randomUUID,
    detector: { senderRules: DEFAULT_SENDER_RULES, defaultCurrency: 'NGN', allowUnverifiedSenders: false },
  };
  const window = { lookbackDays: 30, pageSize: 50 };
  const sms = captureAdapter({
    ...common, channel: 'sms', reader: () => new SmsReader(androidSmsInbox, window),
    access: {
      unsupportedReason: () => smsSupported() ? null : 'SMS requires an Android build with inbox access. You can still add entries manually.',
      check: async () => await androidSmsInbox.hasReadPermission() ? 'granted' : 'denied',
      request: requestSmsPermission, revoke: async () => {},
    },
  });

  const key = 'spendi.gmail.mailbox.' + profileId;
  if (!googleAuthorization) {
    const gmail = unavailableAdapter('gmail', 'Gmail requires the Android build with Google Play services.');
    gmail.revokeAccess = async () => { await expoSecretStore.deleteItem(key); throw new Error('Remove access at Google'); };
    return { sms, gmail };
  }
  const tokens = new GmailTokenManager(expoSecretStore, googleAuthorization, key);
  const gmail = captureAdapter({
    ...common, channel: 'gmail',
    reader: (_, signal) => new GmailReader(new GmailClient(tokens, fetch, undefined, signal), {
      ...window, senderQuery: gmailSenderQuery(common.detector.senderRules), mailboxKey: tokens.mailboxKey,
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
