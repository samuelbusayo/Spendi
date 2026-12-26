import { requireOptionalNativeModule } from 'expo-modules-core';
import type { OverlayCard, OverlayEvent } from './overlay';

/** granted / denied: "Display over other apps". unsupported: web, or a low-memory phone where Android blocks it. */
export type OverlayAccess = 'granted' | 'denied' | 'unsupported';
/** shown now, waiting for the next unlock, or skipped (no access, call, Do Not Disturb, landscape). */
export type OverlayResult = 'shown' | 'queued' | 'skipped';

interface NativeOverlay {
  access(): OverlayAccess;
  requestAccess(): Promise<void>;
  show(json: string): Promise<OverlayResult>;
  hide(): Promise<void>;
  takeEvents(): string;
}
const native = requireOptionalNativeModule<NativeOverlay>('SpendiOverlay');

export const overlayAccess = (): OverlayAccess => native?.access() ?? 'unsupported';
export const requestOverlayAccess = async () => { await native?.requestAccess(); };
/** `goHome` leaves Spendi first, for the example in settings. */
export const showOverlay = async (card: OverlayCard, options: { profileId: string; before: number; goHome?: boolean }): Promise<OverlayResult> =>
  native ? native.show(JSON.stringify({ ...card, ...options })) : 'skipped';
export const hideOverlay = async () => { await native?.hide(); };

/** Reads and clears what the user did on the card. */
export function takeOverlayEvents(): OverlayEvent[] {
  try { return JSON.parse(native?.takeEvents() ?? '[]') as OverlayEvent[]; } catch { return []; }
}
