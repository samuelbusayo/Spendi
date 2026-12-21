// Browser-only helpers for the installable web build (PWA).
// Everything here is feature-detected: unsupported browsers keep working as a normal website.

type InstallOutcome = 'installed' | 'dismissed' | 'failed';
interface DeferredPrompt extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
type Listener = () => void;

const hasWindow = typeof window !== 'undefined';
let deferred: DeferredPrompt | null = null;
const listeners = new Set<Listener>();
const notify = () => listeners.forEach(fn => fn());

// beforeinstallprompt can fire before React mounts, so capture it when this module loads.
if (hasWindow) {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferred = event as DeferredPrompt;
    notify();
  });
  window.addEventListener('appinstalled', () => { deferred = null; notify(); });
  // iOS zooms the page when a field under 16px gets focus. maximum-scale stops that on iOS,
  // which still lets people pinch to zoom. Other platforms keep the default viewport.
  if (isIOS()) {
    const viewport = document.querySelector('meta[name="viewport"]');
    viewport?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
  }
}

export function isStandalone(): boolean {
  if (!hasWindow) return false;
  return window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** iPhone, iPod and iPad (iPadOS reports itself as a Mac with touch). */
export function isIOS(): boolean {
  if (!hasWindow) return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/**
 * How this browser can install Spendi.
 * - installed: already running from the Home Screen.
 * - prompt: the browser offers an install prompt (navigator.install or beforeinstallprompt).
 * - share: iOS and iPadOS, where Add to Home Screen lives in the Share menu.
 * - none: no install route we can detect; Spendi still works in the browser.
 */
export type InstallRoute = 'installed' | 'prompt' | 'share' | 'none';
const supportsWebInstall = hasWindow && typeof (Navigator.prototype as Navigator & { install?: unknown }).install === 'function';

export function installRoute(): InstallRoute {
  if (isStandalone()) return 'installed';
  if (supportsWebInstall || deferred) return 'prompt';
  if (isIOS()) return 'share';
  return 'none';
}

export function onInstallChange(fn: Listener) {
  listeners.add(fn);
  const media = hasWindow ? window.matchMedia?.('(display-mode: standalone)') : null;
  media?.addEventListener?.('change', fn);
  return () => { listeners.delete(fn); media?.removeEventListener?.('change', fn); };
}

/** Call directly from a press handler: both APIs need transient user activation. */
export async function requestInstall(): Promise<InstallOutcome> {
  try {
    if (supportsWebInstall) {
      await (navigator as Navigator & { install: () => Promise<void> }).install();
      return 'installed';
    }
    const prompt = deferred;
    if (!prompt) return 'failed';
    deferred = null; // single use
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    notify();
    return outcome === 'accepted' ? 'installed' : 'dismissed';
  } catch (error) {
    notify();
    return (error as { name?: string })?.name === 'AbortError' ? 'dismissed' : 'failed';
  }
}

/** Ask the browser to keep the ledger when storage runs low. Installed apps usually get this automatically. */
export async function persistStorage(): Promise<boolean> {
  try {
    const storage = hasWindow ? navigator.storage : undefined;
    if (!storage?.persist) return false;
    return (await storage.persisted?.()) || await storage.persist();
  } catch { return false; }
}

export async function storagePersisted(): Promise<boolean | null> {
  try { return hasWindow && navigator.storage?.persisted ? await navigator.storage.persisted() : null; }
  catch { return null; }
}

const production = process.env.NODE_ENV === 'production';

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!production || !hasWindow || !('serviceWorker' in navigator)) return null;
  try { return await navigator.serviceWorker.register('/sw.js', { scope: '/' }); }
  catch { return null; }
}

/**
 * The local SQLite ledger runs as WebAssembly with SharedArrayBuffer, which needs a
 * cross-origin isolated page. Hosts should send COOP/COEP headers (see web/_headers).
 * Where a host cannot, the service worker adds them; that takes effect after one reload.
 */
export type Isolation = 'ready' | 'reloading' | 'blocked';
const RELOAD_KEY = 'spendi.isolation-reload';

export async function ensureIsolation(): Promise<Isolation> {
  if (!hasWindow) return 'blocked';
  if (globalThis.crossOriginIsolated) { sessionStorage.removeItem(RELOAD_KEY); return 'ready'; }
  const registration = await registerServiceWorker();
  if (!registration || sessionStorage.getItem(RELOAD_KEY)) return 'blocked';
  await navigator.serviceWorker.ready;
  sessionStorage.setItem(RELOAD_KEY, '1');
  window.location.reload();
  return 'reloading';
}

/**
 * The browser database allows one open connection. Holding a Web Lock for the life of
 * the page tells a second tab that Spendi is already open instead of failing later.
 */
export function holdLedgerLock(): Promise<boolean> {
  const locks = hasWindow ? navigator.locks : undefined;
  if (!locks?.request) return Promise.resolve(true);
  return new Promise(resolve => {
    void locks.request('spendi-ledger', { ifAvailable: true }, lock => {
      resolve(!!lock);
      return lock ? new Promise<void>(() => {}) : undefined;
    }).catch(() => resolve(true));
  });
}
