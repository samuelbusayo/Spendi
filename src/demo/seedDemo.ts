import type { LocalSession } from '../db/open';
import type { TransactionCandidate } from '../domain/types';
import { SourceRepository } from '../sources/repository';
import { Preferences } from '../settings/preferences';
import { DEMO_ACCOUNT_NAME, demoRows } from './sampleData';

const SEEDED = 'demo.seeded';
type Local = Pick<LocalSession, 'db' | 'ledger'>;

/**
 * Demo build only. Called when onboarding finishes: writes the sample history
 * into that profile, spread across the bank accounts the user just added,
 * through the normal ledger interface under a dedicated `sample-*` source.
 * Runs once per profile; Gmail stays live alongside it.
 */
export async function seedDemoProfile(local: Local, profileId: string, newId: () => string): Promise<void> {
  const prefs = new Preferences(local.db);
  if (await prefs.get<boolean>(profileId, SEEDED, false)) return;
  await writeSamples(local, profileId, newId);
  await prefs.set(profileId, SEEDED, true);
}

/** "Reset sample data": removes only sample rows (Gmail and manual records stay) and re-seeds with today's dates. */
export async function resetDemoSamples(local: Local, profileId: string, newId: () => string): Promise<void> {
  await new SourceRepository(local.db, newId).resetSamples(profileId);
  await writeSamples(local, profileId, newId);
  await new Preferences(local.db).set(profileId, SEEDED, true);
}

async function writeSamples(local: Local, profileId: string, newId: () => string) {
  let accounts = (await local.ledger.listAccounts(profileId)).filter(a => a.currency === 'NGN').map(a => a.id);
  if (!accounts.length) accounts = [await local.ledger.createAccount(profileId, DEMO_ACCOUNT_NAME, 'NGN')];
  const sourceId = await new SourceRepository(local.db, newId).createSampleSource(profileId);
  const candidates: TransactionCandidate[] = demoRows().map((row, i) => ({
    sourceId, sourceKey: row.key, accountId: accounts[i % accounts.length]!, date: row.date, direction: row.direction, amountKobo: row.amountKobo,
    currency: 'NGN', status: 'posted', reference: null, narration: row.narration, purpose: row.purpose, category: row.category,
  }));
  const result = await local.ledger.saveBatch(profileId, candidates);
  if (result.rejected) throw new Error(`Demo seed rejected ${result.rejected} rows: ${result.rejections[0]?.reason}`);
}
