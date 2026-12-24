import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export interface StoredCredential { v: 1; alg: 'pbkdf2-sha256'; iter: number; salt: string; hash: string }

export const DEFAULT_ITERATIONS = 60_000;

/** PBKDF2-HMAC-SHA256 with a 32-byte output. */
export type Pbkdf2 = (password: Uint8Array, salt: Uint8Array, iterations: number) => Promise<Uint8Array>;
export const jsPbkdf2: Pbkdf2 = (password, salt, c) => pbkdf2Async(sha256, password, salt, { c, dkLen: 32 });
let derive: Pbkdf2 = jsPbkdf2;
/** Swap in a faster implementation (Android native). It must return the same bytes as jsPbkdf2. */
export function setPbkdf2(next: Pbkdf2) { derive = next; }
const encode = (password: string) => utf8ToBytes(password.normalize('NFKC'));

export type NativePbkdf2 = { pbkdf2Sha256(passwordHex: string, saltHex: string, iterations: number, length: number): Promise<string> };
/**
 * Wraps a native PBKDF2 (Android: well under a second instead of ~15 s for 60,000 rounds on budget
 * phones). It is used only after it matches the JavaScript result byte for byte, and any native
 * failure falls back to JavaScript, so stored PINs and passwords always verify.
 */
export function createNativePbkdf2(crypto: NativePbkdf2, fallback: Pbkdf2 = jsPbkdf2): Pbkdf2 {
  const call: Pbkdf2 = async (password, salt, c) => hexToBytes(await crypto.pbkdf2Sha256(bytesToHex(password), bytesToHex(salt), c, 32));
  let trusted: Promise<boolean> | null = null;
  const check = async () => {
    const password = utf8ToBytes('spendi-pbkdf2-check'), salt = new Uint8Array(16).fill(7);
    const [a, b] = await Promise.all([call(password, salt, 3), fallback(password, salt, 3)]);
    return a.length === b.length && a.every((x, i) => x === b[i]);
  };
  return async (password, salt, c) => {
    if (!password.length) return fallback(password, salt, c);
    trusted ??= check().catch(() => false);
    if (!await trusted) return fallback(password, salt, c);
    return call(password, salt, c).catch(() => fallback(password, salt, c));
  };
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function hashPassword(password: string, randomBytes: (n: number) => Uint8Array, iterations = DEFAULT_ITERATIONS): Promise<StoredCredential> {
  const salt = randomBytes(16);
  const hash = await derive(encode(password), salt, iterations);
  return { v: 1, alg: 'pbkdf2-sha256', iter: iterations, salt: toHex(salt), hash: toHex(hash) };
}

export async function verifyPassword(password: string, stored: StoredCredential): Promise<boolean> {
  if (stored.v !== 1 || stored.alg !== 'pbkdf2-sha256' || !/^[0-9a-f]+$/.test(stored.salt) || !/^[0-9a-f]{64}$/.test(stored.hash)) return false;
  const hash = await derive(encode(password), fromHex(stored.salt), stored.iter);
  const expected = fromHex(stored.hash);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected[i]! ^ hash[i]!;
  return diff === 0;
}

export function parseCredential(raw: string | null): StoredCredential | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as StoredCredential;
    return value && value.v === 1 && typeof value.hash === 'string' && typeof value.salt === 'string' && Number.isSafeInteger(value.iter) ? value : null;
  } catch { return null; }
}
