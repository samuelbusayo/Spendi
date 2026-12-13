import {AuthError,type GoogleIdentity} from '../../accounts/auth';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type { GoogleAuthorization } from './tokens';

// The app's Android package and signing certificate identify the OAuth client.
// Google Play services owns consent, the token cache and silent renewal.
export const googleAuthorization = Platform.OS === 'android'
  ? requireOptionalNativeModule<GoogleAuthorization & {signIn?:()=>Promise<GoogleIdentity>}>('SpendiGmail')
  : null;

export async function googleIdentity(): Promise<GoogleIdentity> {
  if (!googleAuthorization?.signIn) throw new AuthError('google', 'Google sign-in requires the Android app.');
  try {
    return await googleAuthorization.signIn();
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'ERR_GMAIL_CONSENT') throw new AuthError('google', 'Google sign-in was cancelled or access was denied. Try again to choose an account.');
    if (code === 'ERR_GOOGLE_NETWORK') throw new AuthError('google', 'Could not reach Google. Check your internet connection and retry.');
    if (code === 'ERR_GOOGLE_PROFILE') throw new AuthError('google', 'Choose a Google account with a verified email address.');
    throw new AuthError('google', 'Google sign-in is unavailable. Check Google Play services or sign in with email.');
  }
}
