import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type { GoogleAuthorization } from './tokens';

// The app's Android package and signing certificate identify the OAuth client.
// Google Play services owns consent, the token cache and silent renewal.
export const googleAuthorization = Platform.OS === 'android'
  ? requireOptionalNativeModule<GoogleAuthorization>('SpendiGmail')
  : null;
