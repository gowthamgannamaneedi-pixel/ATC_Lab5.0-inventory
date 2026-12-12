import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/components/ui/button';

/** Offers a new version instead of reloading under someone who is mid-form. */
export function UpdatePrompt() {
  const { needRefresh: [ready], updateServiceWorker } = useRegisterSW({
    onRegisteredSW: (_url, reg) => { if (reg) setInterval(() => void reg.update().catch(() => {}), 60 * 60_000); },
  });
  if (!ready) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-3 border-b bg-muted px-4 py-2 text-sm">
      A new version is ready.<Button size="sm" onClick={() => void updateServiceWorker(true)}>Update</Button>
    </div>
  );
}

interface InstallEvent extends Event { prompt: () => Promise<void> }
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as InstallEvent;
  listeners.forEach((l) => l());
});

export function InstallApp() {
  const [, refresh] = useState(0);
  useEffect(() => {
    const l = () => refresh((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  if (window.matchMedia('(display-mode: standalone)').matches) return <p className="text-sm text-muted-foreground">The app is installed on this device.</p>;
  if (deferred) return <Button variant="outline" onClick={() => { void deferred?.prompt(); deferred = null; refresh((n) => n + 1); }}>Install app</Button>;
  return (
    <p className="text-sm text-muted-foreground">
      {/iphone|ipad/i.test(navigator.userAgent) ? 'In Safari, tap Share, then Add to Home Screen.' : 'Open your browser menu and choose Install app or Add to Home screen.'}
    </p>
  );
}
