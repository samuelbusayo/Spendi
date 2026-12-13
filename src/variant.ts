/**
 * Build variant. `scripts/build-android.mjs` rewrites this line before bundling;
 * keep it as the committed default ('live').
 * - live: real user; data comes only from the user (manual, Gmail, imports).
 * - demo: investor demo; seeds labelled sample history on first launch.
 */
export const APP_VARIANT: 'live' | 'demo' = 'live';
