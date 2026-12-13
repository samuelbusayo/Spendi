/** Minimal secure key-value storage. The app uses expo-secure-store; tests use memory. */
export interface SecretStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export class MemorySecretStore implements SecretStore {
  readonly values = new Map<string, string>();
  async getItem(key: string) { return this.values.get(key) ?? null; }
  async setItem(key: string, value: string) { this.values.set(key, value); }
  async deleteItem(key: string) { this.values.delete(key); }
}

/** Keys are limited to [A-Za-z0-9._-] by expo-secure-store. */
export const SECRET_KEYS = {
  activeProfile: 'spendi.active_profile',
  onboarded: 'spendi.onboarded',
  credential: (profileId: string) => `spendi.credential.${profileId}`,
  recovery: (profileId: string) => `spendi.recovery.${profileId}`,
} as const;
