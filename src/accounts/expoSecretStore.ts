import * as SecureStore from 'expo-secure-store';
import type { SecretStore } from './secretStore';

const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const expoSecretStore: SecretStore = {
  getItem: key => SecureStore.getItemAsync(key, options),
  setItem: (key, value) => SecureStore.setItemAsync(key, value, options),
  deleteItem: key => SecureStore.deleteItemAsync(key, options),
};
