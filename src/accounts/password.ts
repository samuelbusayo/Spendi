import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

export interface StoredCredential { v: 1; alg: 'pbkdf2-sha256'; iter: number; salt: string; hash: string }

export const DEFAULT_ITERATIONS = 60_000;

const toHex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function hashPassword(password: string, randomBytes: (n: number) => Uint8Array, iterations = DEFAULT_ITERATIONS): Promise<StoredCredential> {
  const salt = randomBytes(16);
  const hash = await pbkdf2Async(sha256, password.normalize('NFKC'), salt, { c: iterations, dkLen: 32 });
  return { v: 1, alg: 'pbkdf2-sha256', iter: iterations, salt: toHex(salt), hash: toHex(hash) };
}

export async function verifyPassword(password: string, stored: StoredCredential): Promise<boolean> {
  if (stored.v !== 1 || stored.alg !== 'pbkdf2-sha256' || !/^[0-9a-f]+$/.test(stored.salt) || !/^[0-9a-f]{64}$/.test(stored.hash)) return false;
  const hash = await pbkdf2Async(sha256, password.normalize('NFKC'), fromHex(stored.salt), { c: stored.iter, dkLen: 32 });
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
