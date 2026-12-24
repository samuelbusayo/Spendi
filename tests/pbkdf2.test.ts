import test from 'node:test';
import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { createNativePbkdf2, hashPassword, jsPbkdf2, setPbkdf2, verifyPassword, type NativePbkdf2 } from '../src/accounts/password';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
// Stands in for the Android module: a correct PBKDF2-HMAC-SHA256 behind the same hex bridge.
const correct: NativePbkdf2 = { pbkdf2Sha256: async (p, s, c, len) => pbkdf2Sync(Buffer.from(p, 'hex'), Buffer.from(s, 'hex'), c, len, 'sha256').toString('hex') };

test('JavaScript PBKDF2 matches the RFC 7914 PBKDF2-HMAC-SHA256 vector', async () => {
  const out = await jsPbkdf2(new TextEncoder().encode('passwd'), new TextEncoder().encode('salt'), 1);
  assert.equal(hex(out), '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc');
});

test('native PBKDF2 is used when it matches and stored PINs keep verifying', async t => {
  t.after(() => setPbkdf2(jsPbkdf2));
  const stored = await hashPassword('482915', n => randomBytes(n), 1000); // saved before the switch
  let calls = 0;
  setPbkdf2(createNativePbkdf2({ pbkdf2Sha256: async (...a) => { calls++; return correct.pbkdf2Sha256(...a); } }));
  assert.equal(await verifyPassword('482915', stored), true);
  assert.equal(await verifyPassword('000000', stored), false);
  assert.ok(calls >= 3, 'self-check plus both verifications ran natively');
  const fresh = await hashPassword('Passw0rd!', n => randomBytes(n), 1000);
  setPbkdf2(jsPbkdf2);
  assert.equal(await verifyPassword('Passw0rd!', fresh), true, 'native hashes verify in JavaScript');
});

test('a native PBKDF2 that disagrees is never trusted', async t => {
  t.after(() => setPbkdf2(jsPbkdf2));
  const stored = await hashPassword('482915', n => randomBytes(n), 1000);
  setPbkdf2(createNativePbkdf2({ pbkdf2Sha256: async (_p, _s, _c, len) => '00'.repeat(len) }));
  assert.equal(await verifyPassword('482915', stored), true);
});

test('native failures fall back to JavaScript', async t => {
  t.after(() => setPbkdf2(jsPbkdf2));
  const stored = await hashPassword('482915', n => randomBytes(n), 1000);
  setPbkdf2(createNativePbkdf2({ pbkdf2Sha256: async () => { throw new Error('module missing'); } }));
  assert.equal(await verifyPassword('482915', stored), true);
});
