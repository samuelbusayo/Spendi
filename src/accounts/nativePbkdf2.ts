import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { createNativePbkdf2, setPbkdf2, type NativePbkdf2 } from './password';

// Imported once at startup. On Android, PINs, passwords and recovery codes use native PBKDF2.
const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativePbkdf2>('SpendiCrypto') : null;
if (native) setPbkdf2(createNativePbkdf2(native));
