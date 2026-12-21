import { createContext, useContext } from 'react';
import type { LocalSession } from '../db/open';
import type { AccountRecord, LinkSuggestion, TransactionRecord } from '../domain/types';

export type EntryMode = 'out' | 'in' | 'between';

export interface LedgerViewData {
  session: LocalSession;
  rows: TransactionRecord[];
  categoryOptions?:string[];
  transferName?:string;
  balances?: import("../engine/safeToSpend").AccountBalance[];
  links?: LinkSuggestion[];
  accounts: AccountRecord[];
  refresh: () => Promise<void>;
  refreshing: boolean;
  error: string | null;
  add: (mode?: EntryMode) => void;
}

export const LedgerContext = createContext<LedgerViewData | null>(null);
export function useLedgerData(): LedgerViewData {
  const data = useContext(LedgerContext);
  if (!data) throw new Error('Ledger unavailable');
  return data;
}
