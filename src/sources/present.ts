import {managedMail,disclosure} from '../privacy';
import type { ConnectableSourceKind, SourceStatus, SourceView } from './types';
import { accessMessage } from './controller';

export type Tone = 'neutral' | 'good' | 'busy' | 'warn' | 'bad';
export type SourceAction = 'connect' | 'sync' | 'retry' | 'open_settings' | 'reconnect' | 'disconnect' | 'reset';

export const SOURCE_COPY: Record<ConnectableSourceKind, { name: string; short: string; reads: string; never: string; revoke: string }> = {
  sms: {
    name: 'SMS bank alerts',
    short: 'SMS',
    reads: 'Android grants access to the SMS inbox. Spendi checks recent senders on this phone and looks for transactions in messages from supported banks and wallets. The first scan covers 30 days.',
    never: 'Personal conversations, OTP codes and promotions are skipped. Message text is never stored, uploaded or logged — only the transaction details.',
    revoke: 'Turn SMS off here, or remove the permission in Android Settings › Apps › Spendi › Permissions. Spendi stops reading immediately.',
  },
  gmail: {
    name: 'Gmail alerts',
    short: 'Gmail',
    reads: managedMail?disclosure:'Google grants read-only access to the mailbox. Spendi checks the mailbox address and searches for alerts from supported banks and wallets, even with a blank subject. The first scan covers 30 days.',
    never: managedMail?'Spendi never sends, edits or deletes mail or downloads attachments.':'Spendi cannot send, delete or change email. It keeps transaction details on this phone and skips attachments. Google Play services handles authorization.',
    revoke: managedMail?'Disconnect here and remove Composio in your Google Account connections.':'Disconnect here to revoke access, or remove Spendi from your Google Account › Security › Third-party access.',
  },
};

const LABEL: Record<SourceStatus, { label: string; tone: Tone }> = {
  not_connected: { label: 'Not connected', tone: 'neutral' },
  connecting: { label: 'Waiting for permission', tone: 'busy' },
  connected: { label: 'Connected', tone: 'good' },
  syncing: { label: 'Syncing', tone: 'busy' },
  error: { label: 'Sync failed', tone: 'bad' },
  denied: { label: 'Permission denied', tone: 'warn' },
  blocked: { label: 'Blocked in settings', tone: 'warn' },
  revoked: { label: 'Access revoked', tone: 'warn' },
  expired: { label: 'Sign-in expired', tone: 'warn' },
  unavailable: { label: 'Unavailable', tone: 'neutral' },
};

export function statusLabel(status: SourceStatus) { return LABEL[status]; }

export interface SourcePresentation {
  label: string;
  tone: Tone;
  detail: string;
  primary: SourceAction | null;
  secondary: SourceAction[];
}

export function presentSource(view: SourceView): SourcePresentation {
  const { label, tone } = LABEL[view.status];
  const name = SOURCE_COPY[view.kind].short;
  const base = { label, tone };
  switch (view.status) {
    case 'unavailable':
      return { ...base, detail: view.unsupportedReason ?? accessMessage(view.kind, 'unavailable'), primary: null, secondary: view.sourceId ? ['disconnect'] : [] };
    case 'not_connected':
      return { ...base, detail: view.kind === 'sms' ? 'Capture bank alerts from your SMS inbox automatically.' : 'Capture transaction emails from selected banks.', primary: 'connect', secondary: [] };
    case 'connecting':
      return { ...base, detail: 'Respond to the permission prompt to continue.', primary: null, secondary: [] };
    case 'syncing':
      return { ...base, detail: `Reading new ${name} alerts…`, primary: null, secondary: ['disconnect'] };
    case 'connected':
      return { ...base, detail: summaryLine(view), primary: 'sync', secondary: ['reset', 'disconnect'] };
    case 'error':
      return { ...base, detail: `${view.lastError ?? 'Something went wrong.'} Saved records are safe; the next sync resumes where the last one finished.`, primary: 'retry', secondary: ['reset', 'disconnect'] };
    case 'denied':
      return { ...base, detail: accessMessage(view.kind, 'denied'), primary: 'connect', secondary: [] };
    case 'blocked':
      return { ...base, detail: accessMessage(view.kind, 'blocked'), primary: 'open_settings', secondary: [] };
    case 'revoked':
      return { ...base, detail: accessMessage(view.kind, 'revoked'), primary: 'reconnect', secondary: ['disconnect'] };
    case 'expired':
      return { ...base, detail: accessMessage(view.kind, 'expired'), primary: 'reconnect', secondary: ['disconnect'] };
  }
}

function summaryLine(view: SourceView): string {
  const r = view.lastResult;
  if (!r) return view.lastSyncAt ? 'Up to date.' : 'Connected. First scan pending.';
  const parts: string[] = [];
  parts.push(r.added === 1 ? '1 new transaction' : `${r.added} new transactions`);
  if (r.matched) parts.push(`${r.matched} already saved`);
  if (r.review) parts.push(`${r.review} to review`);
  if (r.ignored) parts.push(`${r.ignored} non-transaction messages skipped`);
  if (r.rejected) parts.push(`${r.rejected} could not be read`);
  return `Last sync: ${parts.join(' · ')}.`;
}

export const ACTION_LABEL: Record<SourceAction, string> = {
  connect: 'Connect',
  sync: 'Sync now',
  retry: 'Retry',
  open_settings: 'Open Android settings',
  reconnect: 'Reconnect',
  disconnect: 'Disconnect',
  reset: 'Reset & rescan',
};

const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hour12: false });
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short' });
const KEY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Human sync time in Africa/Lagos: "Just now", "12 min ago", "Today, 14:05", "Yesterday, 09:30", "3 Dec, 18:00". */
export function formatSyncTime(iso: string | null, now = new Date()): string {
  if (!iso) return 'Never';
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return 'Unknown';
  const seconds = Math.round((now.getTime() - at.getTime()) / 1000);
  if (seconds >= 0 && seconds < 60) return 'Just now';
  if (seconds >= 0 && seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  const day = KEY.format(at);
  const today = KEY.format(now);
  const yesterday = KEY.format(new Date(now.getTime() - 86_400_000));
  const time = TIME.format(at);
  if (day === today) return `Today, ${time}`;
  if (day === yesterday) return `Yesterday, ${time}`;
  return `${DAY.format(at)}, ${time}`;
}
