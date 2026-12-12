import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { CameraOff, ImageUp, Keyboard } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Busy } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';

/** Accepts a full label link, a bare token, or a typed Packet ID. */
export const readCode = (text: string) => text.trim().match(/\/p\/([\w-]+)/)?.[1] ?? text.trim();

const config = { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], useBarCodeDetectorIfSupported: true, verbose: false };

function cameraProblem(e: unknown) {
  const s = String(e);
  if (/NotAllowed|Permission/i.test(s)) return 'Camera access is blocked. Allow the camera for this site in your browser settings, then try again.';
  if (/NotFound|no camera|Requested device/i.test(s)) return 'No camera was found on this device.';
  if (/NotReadable|in use/i.test(s)) return 'Another app is using the camera. Close it and try again.';
  if (!window.isSecureContext) return 'The camera only works over HTTPS.';
  return 'The camera could not be started.';
}

export function Scanner({ onFound }: { onFound: (packet: { id: string; code: string }) => void }) {
  const id = `scan${useId().replace(/\W/g, '')}`;
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [hit, setHit] = useState(false);
  const working = useRef(false);
  const last = useRef({ code: '', at: 0 });
  const found = useRef(onFound);
  found.current = onFound;

  const look = async (text: string) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage('');
    try {
      const packet = await api.get<{ id: string; code: string }>('/packets/lookup', { code: readCode(text).slice(0, 200) });
      if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(60);
      setHit(true);
      // Just long enough to see the lock-on before the screen changes.
      await new Promise((ok) => setTimeout(ok, 260));
      found.current(packet);
    } catch (e) {
      setMessage((e as Error).message === 'Packet not found' ? 'That code is not a packet in this lab.' : (e as Error).message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  useEffect(() => {
    const reader = new Html5Qrcode(id, config);
    let closed = false;
    setProblem('');
    const started = reader.start({ facingMode: 'environment' },
      { fps: 12, qrbox: (w, h) => { const s = Math.max(120, Math.floor(Math.min(w, h) * 0.72)); return { width: s, height: s }; } },
      (text) => {
        // The camera reports the same code many times a second.
        if (last.current.code === text && Date.now() - last.current.at < 3000) return;
        last.current = { code: text, at: Date.now() };
        void look(text);
      }, undefined)
      .catch((e) => { if (!closed) setProblem(cameraProblem(e)); });
    return () => {
      closed = true;
      // Wait for start() to settle: stopping mid-start leaves the camera light on.
      void started.then(() => (reader.isScanning ? reader.stop() : undefined)).then(() => reader.clear()).catch(() => {});
    };
  }, [id, attempt]);

  const fromPhoto = async (file: File | undefined) => {
    if (!file) return;
    const holder = Object.assign(document.createElement('div'), { id: `${id}-file`, hidden: true });
    document.body.append(holder);
    try {
      await look(await new Html5Qrcode(holder.id, config).scanFile(file, false));
    } catch {
      setMessage('No QR code was found in that photo.');
    } finally {
      holder.remove();
    }
  };

  return (
    <div className="mx-auto w-full max-w-md space-y-4">
      <div className="relative aspect-square overflow-hidden rounded-md bg-brand">
        <div id={id} className="size-full [&_video]:!h-full [&_video]:!w-full [&_video]:object-cover" />
        {!problem && (
          <div className={`pointer-events-none absolute inset-0 grid place-items-center ${hit ? 'scan-hit' : ''}`} aria-hidden>
            <div className="@container relative aspect-square w-[72%]">
              <div className="scan-corner absolute inset-0">
                {['top-0 left-0 border-t-4 border-l-4', 'top-0 right-0 border-t-4 border-r-4', 'bottom-0 left-0 border-b-4 border-l-4', 'bottom-0 right-0 border-b-4 border-r-4'].map((c) => <span key={c} className={`absolute size-9 rounded-[3px] border-brand-ink ${c}`} />)}
              </div>
              <span className="scan-beam absolute inset-x-2 top-0 h-0.5 bg-brand-red shadow-[0_0_14px_2px_#e11d21]" style={{ '--span': '100cqw' } as React.CSSProperties} />
            </div>
          </div>
        )}
        {problem && (
          <div className="absolute inset-0 grid place-items-center bg-brand p-6 text-center text-sm text-brand-ink">
            <div className="space-y-4"><CameraOff className="mx-auto size-7" aria-hidden /><p>{problem}</p><Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>Try again</Button></div>
          </div>
        )}
      </div>
      <p role="status" className="min-h-5 text-center text-sm">{busy ? 'Looking up the packet…' : message ? <span className="text-destructive">{message}</span> : !problem && 'Point the camera at the QR code on the packet.'}</p>
      <form className="flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (typed.trim()) void look(typed); }}>
        <div className="relative flex-1">
          <Keyboard className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="bg-card pl-8 font-mono" placeholder="PKT-ESP32-001" aria-label="Packet ID" autoCapitalize="characters" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        <Busy busy={busy} variant="outline">Find</Busy>
      </form>
      <label className="flex cursor-pointer items-center justify-center gap-2 py-2 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
        <ImageUp className="size-4" />Read a QR code from a photo
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => { void fromPhoto(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
    </div>
  );
}
