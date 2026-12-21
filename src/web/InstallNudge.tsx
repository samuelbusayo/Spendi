import { useEffect, useState } from 'react';
import { Button, Sheet } from '../ui/kit';
import { InstallGuide, useInstallRoute } from './InstallPanel';

const KEY = 'spendi.install-nudge';
const QUIET_DAYS = 14;

function dismissedRecently() {
  try {
    const at = Number(localStorage.getItem(KEY));
    return Number.isFinite(at) && Date.now() - at < QUIET_DAYS * 86_400_000;
  } catch { return false; }
}

/** One gentle sheet on first visits from a browser that can install Spendi. Settings keeps the same guide. */
export function InstallNudge() {
  const route = useInstallRoute();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if ((route !== 'share' && route !== 'prompt') || dismissedRecently()) { setOpen(false); return; }
    const timer = setTimeout(() => setOpen(true), 600);
    return () => clearTimeout(timer);
  }, [route]);
  const close = () => {
    try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode: show again next time */ }
    setOpen(false);
  };
  return <Sheet visible={open} title="Install Spendi" onClose={close}>
    <InstallGuide compact />
    <Button variant="ghost" label="Not now" onPress={close} />
  </Sheet>;
}
