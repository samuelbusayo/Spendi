import type { SecretStore } from './secretStore';

/**
 * Browser preview only. localStorage is NOT secure storage; it exists so the
 * UI can be inspected on the web. Android builds use expo-secure-store.
 */
const prefix = 'spendi-preview:';
export const expoSecretStore: SecretStore = {
  getItem: async key => globalThis.localStorage?.getItem(prefix + key) ?? null,
  setItem: async (key, value) => { globalThis.localStorage?.setItem(prefix + key, value); },
  deleteItem: async key => { globalThis.localStorage?.removeItem(prefix + key); },
};
