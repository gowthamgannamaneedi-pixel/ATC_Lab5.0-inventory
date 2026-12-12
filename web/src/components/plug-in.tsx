import { useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Emblem } from './emblem';
import { Circuit } from './iot';

type Mood = 'idle' | 'look' | 'shy' | 'peek' | 'happy' | 'sad';

/** Lab parts wired to the logo. They wake up as the form is filled in. */
function Bench({ mood }: { mood: Mood }) {
  return (
    <svg viewBox="0 0 720 520" aria-hidden className="absolute inset-0 size-full overflow-visible">
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        {['M232 148L196 112H168', 'M488 148L524 112H556', 'M232 372L196 408H150', 'M488 372L524 408H552'].map((d, i) => (
          <g key={d}><path d={d} stroke="#e11d21" strokeWidth="5" /><path className="bench-flow" style={{ '--d': `${i * 0.6}s` } as React.CSSProperties} d={d} pathLength={1} stroke="#fde2b8" strokeWidth="5" /></g>
        ))}
      </g>

      {/* Ultrasonic distance sensor */}
      <g className="bench-part" style={{ '--d': '0s' } as React.CSSProperties}>
        {[0, 1].map((k) => <path key={k} className="bench-echo" style={{ '--d': `${k * 0.35}s` } as React.CSSProperties} d="M30 52Q92 2 154 52" fill="none" stroke="#f7b955" strokeWidth="4" strokeLinecap="round" />)}
        <g stroke="#c9a06c" strokeWidth="5">{[74, 86, 98, 110].map((x) => <path key={x} d={`M${x} 148v16`} />)}</g>
        <rect x="16" y="76" width="152" height="74" rx="5" fill="#1d5c96" />
        {[54, 130].map((x) => <g key={x}><circle cx={x} cy="113" r="30" fill="#cfd4d8" /><circle cx={x} cy="113" r="22" fill="#23282c" /><circle cx={x} cy="113" r="22" fill="none" stroke="#8d969d" strokeWidth="3" strokeDasharray="3 4" /></g>)}
      </g>

      {/* Microcontroller board */}
      <g className="bench-part" style={{ '--d': '.12s' } as React.CSSProperties}>
        <rect x="540" y="78" width="34" height="32" rx="2" fill="#cfd4d8" />
        <rect x="556" y="58" width="148" height="102" rx="6" fill="#0c7f86" />
        <g fill="#12181b"><rect x="586" y="64" width="108" height="10" /><rect x="600" y="144" width="94" height="10" /><rect x="616" y="98" width="72" height="24" rx="2" /></g>
        <g stroke="#cfd4d8" strokeWidth="3">{[624, 636, 648, 660, 672, 682].map((x) => <path key={x} d={`M${x} 93v4M${x} 123v4`} />)}</g>
        <circle className="bench-led" cx="592" cy="98" r="6" fill="#ffd166" /><circle cx="592" cy="120" r="5" fill="#4ad07d" />
      </g>

      {/* Servo */}
      <g className="bench-part" style={{ '--d': '.24s' } as React.CSSProperties}>
        <path d="M30 470Q8 492 30 512" fill="none" stroke="#f08a24" strokeWidth="5" strokeLinecap="round" />
        <rect x="14" y="398" width="152" height="14" rx="2" fill="#174a80" /><rect x="34" y="382" width="112" height="92" rx="5" fill="#2470bd" />
        <rect x="48" y="436" width="84" height="26" rx="2" fill="#f4ead9" /><path d="M58 449h64" stroke="#174a80" strokeWidth="4" strokeDasharray="10 5" />
        <g className="bench-horn"><rect x="102" y="348" width="16" height="66" rx="8" fill="#f7f3ec" /><circle cx="110" cy="404" r="13" fill="#f7f3ec" /><circle cx="110" cy="404" r="4" fill="#5c6166" /></g>
      </g>

      {/* OLED screen with a face */}
      <g className="bench-part" style={{ '--d': '.36s' } as React.CSSProperties}>
        <rect x="552" y="368" width="152" height="126" rx="6" fill="#1b2b52" />
        <g fill="#c9a06c">{[604, 620, 636, 652].map((x) => <circle key={x} cx={x} cy="378" r="4" />)}</g>
        <rect x="562" y="390" width="132" height="94" rx="3" fill="#05070c" />
        <g className={cn('face', `face-${mood}`)} fill="#8fe8ff" stroke="#8fe8ff" strokeLinecap="round" strokeLinejoin="round">
          <g className="face-eyes" stroke="none">
            <rect className="face-eye" x="588" y="410" width="22" height="32" rx="8" /><rect className="face-eye face-eye-r" x="646" y="410" width="22" height="32" rx="8" />
          </g>
          <g className="face-x" fill="none" strokeWidth="6"><path d="M590 416l18 18M608 416l-18 18M648 416l18 18M666 416l-18 18" /></g>
          <path className="face-flat" d="M618 462h20" fill="none" strokeWidth="5" /><path className="face-smile" d="M606 454Q628 478 650 454" fill="none" strokeWidth="5" /><path className="face-frown" d="M608 468Q628 450 648 468" fill="none" strokeWidth="5" />
        </g>
      </g>
    </svg>
  );
}

interface Wire { d: string; x: number; y: number }

/**
 * Signing in as plugging in: the form is a module wired to the logo, one wire per field.
 * A wire goes live when its field is filled. The opening sequence lands its logo on [data-intro-logo].
 */
export function PlugIn({ title, note, live = [], busy = false, error = false, peek = false, children }: {
  title: string; note?: string; live?: boolean[]; busy?: boolean; error?: boolean; peek?: boolean; children: ReactNode;
}) {
  const stage = useRef<HTMLElement>(null);
  const logo = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  const [focus, setFocus] = useState<Mood>('idle');

  useLayoutEffect(() => {
    const measure = () => {
      const o = stage.current!.getBoundingClientRect();
      const l = logo.current!.getBoundingClientRect();
      const c = card.current!.getBoundingClientRect();
      const inputs = [...card.current!.querySelectorAll('input')].slice(0, 2);
      const r = l.width / 2;
      const cx = l.x + r - o.x;
      const cy = l.y + r - o.y;
      const beside = c.x > l.right;
      setWires(inputs.map((el, i) => {
        const off = inputs.length === 1 ? 0 : (i - 0.5) * 2 * (beside ? 18 : 13);
        const reach = Math.sqrt(r * r - off * off) - 2;
        if (!beside) {
          const x = cx + off;
          return { x, y: c.y - o.y, d: `M${x} ${c.y - o.y}V${cy + reach}` };
        }
        const b = el.getBoundingClientRect();
        const [x, y, py] = [c.x - o.x, b.y + b.height / 2 - o.y, cy + off];
        const bend = Math.min(Math.abs(py - y), (x - cx - reach) / 2);
        const turn = x - 26 - i * 18;
        return { x, y, d: `M${x} ${y}H${turn}L${turn - bend} ${y + Math.sign(py - y) * bend}V${py}H${cx + reach}` };
      }));
    };
    const ro = new ResizeObserver(measure);
    for (const el of [stage.current!, card.current!, logo.current!]) ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onFocus = (e: FocusEvent) => {
    const el = e.target;
    if (el instanceof HTMLInputElement) setFocus(el.type === 'email' ? 'look' : 'shy');
  };
  const mood: Mood = error ? 'sad' : busy ? 'happy' : peek && focus === 'shy' ? 'peek' : focus;

  return (
    <main ref={stage} data-intro-panel data-awake={live.some(Boolean) || undefined} data-busy={busy || undefined}
      className="plug relative grid min-h-dvh content-start justify-items-center overflow-hidden bg-brand px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-8 text-brand-ink sm:content-center lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center lg:gap-16 lg:px-16">
      <Circuit w={1400} h={900} count={30} seed={11} className="opacity-70" />
      <svg aria-hidden className="pointer-events-none absolute inset-0 size-full">
        {wires.map((w, i) => (
          <g key={i} fill="none" strokeLinejoin="round" strokeLinecap="round">
            <path d={w.d} stroke="#230405" strokeWidth="11" /><path d={w.d} stroke="#8a2023" strokeWidth="6" />
            <path className={cn('plug-live', live[i] && 'is-live', error && 'is-dead')} d={w.d} pathLength={1} strokeWidth="6" />
            {(busy || live[i]) && !error && <path className="plug-pulse" d={w.d} pathLength={1} stroke="#fff" strokeWidth="6" />}
            <circle cx={w.x} cy={w.y} r="9" fill="#c9a06c" stroke="#230405" strokeWidth="4" />
          </g>
        ))}
      </svg>

      <div className="relative aspect-[720/520] w-full max-w-[25rem] sm:max-w-[32rem] lg:max-w-[44rem]">
        <Bench mood={mood} />
        {/* 340 of 720 wide, centred, matching the bench drawing. */}
        <div ref={logo} data-intro-logo className="absolute top-[17.3%] left-[26.4%] w-[47.2%] rounded-full bg-brand"><Emblem mode="idle" /></div>
      </div>

      <div ref={card} onFocusCapture={onFocus} onBlurCapture={() => setFocus('idle')}
        className="dark plug-card relative mt-5 w-full max-w-md rounded-lg border-2 border-[#8a2023] bg-[#230405] p-5 text-brand-ink sm:p-7 lg:mt-0">
        <p className="font-mono text-sm text-[#f7b955]">5.0 Lab, NIAT x CDU</p>
        <h1 className="mt-1 text-4xl font-bold tracking-tight text-balance sm:text-5xl">{title}</h1>
        {note && <p className="mt-2 text-brand-ink/80">{note}</p>}
        <div className="mt-5">{children}</div>
      </div>
    </main>
  );
}
