import {AuthError,type GoogleIdentity} from '../../accounts/auth';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type { GoogleAuthorization } from './tokens';

// The app's Android package and signing certificate identify the OAuth client.
// Google Play services owns consent, the token cache and silent renewal.
export const googleAuthorization = Platform.OS === 'android'
  ? requireOptionalNativeModule<GoogleAuthorization & {signIn?:(clientId:string)=>Promise<GoogleIdentity>}>('SpendiGmail')
  : null;

export async function googleIdentity():Promise<GoogleIdentity>{
  const clientId=process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if(!googleAuthorization?.signIn || !clientId)throw new AuthError('google','Google sign-in isn’t configured for this build. Use email to continue.');
  try{return await googleAuthorization.signIn(clientId)}
  catch{throw new AuthError('google','Google sign-in didn’t finish. Choose an account and try again.')}
}
