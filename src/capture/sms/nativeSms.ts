import { PermissionsAndroid, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { PermissionDeniedError, UnavailableError } from '../errors';
import type { SmsInbox, SmsRow } from './smsReader';
import { compact, DEFAULT_SENDER_RULES } from '../senders';

const senders = DEFAULT_SENDER_RULES.flatMap(rule => rule.smsSenders.map(compact));

/** Shape of the Kotlin module in modules/spendi-capture. */
interface SpendiSmsNative {
  hasReadPermission(): boolean;
  readInbox(afterId: number, minDateMs: number, limit: number, senders: string[]): Promise<SmsRow[]>;
  addListener(event: 'onInboxChanged', listener: () => void): { remove(): void };
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<SpendiSmsNative>('SpendiSms') : null;

/** False in Expo Go, iOS and web: the SMS module ships only in Android development/production builds. */
export function smsSupported(): boolean {
  return native !== null;
}

/** Ask for READ_SMS only when the user turns SMS capture on. */
export async function requestSmsPermission(): Promise<'granted' | 'denied' | 'blocked'> {
  if (!native) throw new UnavailableError('SMS capture needs the Android build of Spendi (not Expo Go).');
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS, {
    title: 'Read bank alerts',
    message: 'Spendi reads bank and wallet alert SMS on this device to record transactions. Messages are processed on your phone and are not stored or uploaded.',
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  });
  if (result === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
  return result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
}

export const androidSmsInbox: SmsInbox = {
  async hasReadPermission() {
    return native ? native.hasReadPermission() : false;
  },
  async readInbox(afterId, minDateMs, limit) {
    if (!native) throw new UnavailableError('SMS capture needs the Android build of Spendi (not Expo Go).');
    try {
      return await native.readInbox(afterId, minDateMs, limit, senders);
    } catch (error) {
      if ((error as { code?: string })?.code === 'ERR_SMS_PERMISSION') throw new PermissionDeniedError();
      throw error;
    }
  },
};

/** Fires when the inbox changes (new alert arrives) while the app is running. */
export function watchSmsInbox(onChange: () => void): () => void {
  if (!native) return () => undefined;
  const subscription = native.addListener('onInboxChanged', onChange);
  return () => subscription.remove();
}
