import { createContext, useContext } from 'react';
import type { LocalSession } from '../db/open';
import type { AccountRecord, TransactionRecord } from '../domain/types';

export interface LedgerViewData {
  session: LocalSession;
  rows: TransactionRecord[];
  accounts: AccountRecord[];
  refresh: () => Promise<void>;
  refreshing: boolean;
  error: string | null;
  add: () => void;
}

export const LedgerContext = createContext<LedgerViewData | null>(null);
export function useLedgerData(): LedgerViewData {
  const data = useContext(LedgerContext);
  if (!data) throw new Error('Ledger unavailable');
  return data;
}
