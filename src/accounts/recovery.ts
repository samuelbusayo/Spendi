/**
 * Offline recovery codes for on-device email accounts.
 *
 * Spendi has no server that can send reset emails, so recovery is a one-time
 * code the user saves when they create it. Only a salted PBKDF2 hash is kept
 * in secure storage; the plaintext code is returned once and never stored.
 *
 * Format: 20 Crockford base32 symbols (100 bits) shown as four groups of five.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const RECOVERY_CODE_LENGTH = 20;

export function generateRecoveryCode(randomBytes: (n: number) => Uint8Array): string {
  const bytes = randomBytes(RECOVERY_CODE_LENGTH);
  if (bytes.length < RECOVERY_CODE_LENGTH) throw new Error('Not enough random bytes');
  // 256 is a multiple of 32, so masking keeps every symbol equally likely.
  let raw = '';
  for (let i = 0; i < RECOVERY_CODE_LENGTH; i++) raw += ALPHABET[bytes[i]! & 31];
  return raw.match(/.{5}/g)!.join('-');
}

/**
 * Accepts the code as typed: any case, spaces or hyphens, and the usual
 * look-alikes (O→0, I/L→1). Returns null when the result cannot be a code.
 */
export function normalizeRecoveryCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (raw.length !== RECOVERY_CODE_LENGTH) return null;
  for (const ch of raw) if (!ALPHABET.includes(ch)) return null;
  return raw;
}
