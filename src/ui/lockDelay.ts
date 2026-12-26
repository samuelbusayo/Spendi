/** How long Spendi may stay in the background before app lock asks for the PIN again. */
export const lockDelays = [
  { seconds: 0, label: 'Immediately' },
  { seconds: 30, label: '30 seconds' },
  { seconds: 60, label: '1 minute' },
  { seconds: 120, label: '2 minutes' },
  { seconds: 300, label: '5 minutes' },
] as const;

/** Unknown or missing values (locks saved before this setting existed) mean "Immediately". */
export function lockDelay(seconds: unknown): number {
  return lockDelays.some(d => d.seconds === seconds) ? seconds as number : 0;
}

export function lockDelayLabel(seconds: unknown): string {
  const value = lockDelay(seconds);
  return lockDelays.find(d => d.seconds === value)!.label;
}

/**
 * True when the app should lock on return. A clock that moved backwards locks too, so changing
 * the phone's time can't stretch the grace period.
 */
export function shouldLock(hiddenAt: number, now: number, seconds: unknown): boolean {
  const elapsed = now - hiddenAt;
  return elapsed < 0 || elapsed >= lockDelay(seconds) * 1000;
}
