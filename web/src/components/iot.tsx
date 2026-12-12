import { useIsFetching } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { num } from '@/lib/format';
import { cn } from '@/lib/utils';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const delay = (s: number) => ({ '--d': `${s.toFixed(2)}s` }) as React.CSSProperties;

// --- Printed-circuit backdrop ----------------------------------------------
/** Routes traces the way a board does: straight runs joined by 45° bends. Seeded, so a surface always looks the same. */
function route(w: number, h: number, count: number, seed: number) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: count }, (_, i) => {
    let x = Math.round(((i + rnd()) / count) * w / 12) * 12;
    let y = rnd() < 0.5 ? -10 : Math.round(rnd() * h * 0.6);
    const start = [x, y] as const;
    let d = `M${x} ${y}`;
    for (let k = 0; k < 5 && y < h; k++) {
      y += 40 + Math.round(rnd() * 8) * 18;
      d += `V${y}`;
      const bend = (rnd() < 0.5 ? -1 : 1) * (12 + Math.round(rnd() * 4) * 12);
      x += bend;
      y += Math.abs(bend);
      d += `L${x} ${y}`;
    }
    return { d, start, end: [x, y] as const };
  });
}

export function Circuit({ w = 240, h = 900, count = 9, seed = 7, className }: { w?: number; h?: number; count?: number; seed?: number; className?: string }) {
  const traces = useMemo(() => route(w, h, count, seed), [w, h, count, seed]);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice" aria-hidden className={cn('pointer-events-none absolute inset-0 size-full', className)}>
      {traces.map((t, i) => (
        <g key={i} fill="none" strokeWidth="1.5">
          <path d={t.d} stroke="#e11d21" strokeOpacity=".2" />
          <circle cx={t.start[0]} cy={t.start[1]} r="3.5" stroke="#e11d21" strokeOpacity=".35" />
          <circle cx={t.end[0]} cy={t.end[1]} r="3.5" stroke="#e11d21" strokeOpacity=".35" />
          <path className="iot-drift" style={delay((i * 1.7) % 9)} d={t.d} pathLength={1} stroke="#fde2b8" strokeWidth="2" strokeLinecap="round" />
        </g>
      ))}
    </svg>
  );
}

// --- Figures that settle into place -----------------------------------------
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(() => (still() ? value : 0));
  const from = useRef(shown);
  useEffect(() => {
    if (still()) return setShown(value);
    const a = from.current;
    const t0 = performance.now();
    let id = requestAnimationFrame(function tick(t) {
      const k = Math.min(1, (t - t0) / 650);
      const v = Math.round(a + (value - a) * (1 - (1 - k) ** 3));
      from.current = v;
      setShown(v);
      if (k < 1) id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [value]);
  // Screen readers get the real figure, not the frames in between.
  return <><span aria-hidden>{num(shown)}</span><span className="sr-only">{num(value)}</span></>;
}

/** A signal runs along the header whenever the app is talking to the server. */
export function SignalBar() {
  const busy = useIsFetching() > 0;
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (busy) return setOn(true);
    const t = setTimeout(() => setOn(false), 700);
    return () => clearTimeout(t);
  }, [busy]);
  return <div aria-hidden className={cn('iot-signal', on && 'iot-signal-on')} />;
}

// --- The lab as a network ---------------------------------------------------
export interface NetNode { id: string; name: string; available: number; issued: number; low: boolean }

const wideQuery = matchMedia('(min-width: 768px)');
const useWide = () => useSyncExternalStore((cb) => { wideQuery.addEventListener('change', cb); return () => wideQuery.removeEventListener('change', cb); }, () => wideQuery.matches);

/**
 * Real components as chips wired to the logo. Pulses leave the logo where stock is with
 * students and arrive where it is in the lab; an amber light means the chip is below its minimum.
 */
export function LabNetwork({ nodes }: { nodes: NetNode[] }) {
  const navigate = useNavigate();
  const wide = useWide();
  const [W, H, cw, ch] = wide ? [1000, 300, 216, 58] : [380, 400, 158, 56];
  const list = nodes.slice(0, 6);
  const left = list.filter((_, i) => i % 2 === 0);
  const right = list.filter((_, i) => i % 2 === 1);
  const cx = W / 2;
  const cy = wide ? H / 2 : 239;
  const r = wide ? 82 : 68;
  const place = (side: NetNode[], isLeft: boolean) => side.map((n, i) => {
    const pad = wide ? 22 : 8;
    const x = isLeft ? pad : W - pad - cw;
    const gap = (H - 2 * pad - ch) / Math.max(1, side.length - 1);
    // On a phone the first two rows sit above the logo and the third below it.
    const y = !wide ? [pad + 6, 92, H - pad - 6 - ch][i]! : side.length === 1 ? cy - ch / 2 : pad + gap * i;
    const px = isLeft ? x + cw : x;
    const py = y + ch / 2;
    const port = wide ? { x: cx + (isLeft ? -1 : 1) * (r - 3), y: cy - 16 + i * 16 } : { x: cx + (isLeft ? -1 : 1) * [7, 16, 7][i]!, y: py < cy ? cy - r + 3 : cy + r - 3 };
    const dir = isLeft ? 1 : -1;
    const dy = port.y - py;
    const bend = wide ? Math.min(Math.abs(dy), 110) : 0;
    const d = wide
      ? `M${px} ${py}H${px + dir * (50 + i * 22)}L${px + dir * (50 + i * 22 + bend)} ${py + Math.sign(dy) * bend}V${port.y}H${port.x}`
      : `M${px} ${py}H${port.x}V${port.y}`;
    return { n, x, y, d, px, py, i: i * 2 + (isLeft ? 0 : 1) };
  });
  const placed = [...place(left, true), ...place(right, false)];
  const short = (s: string) => (s.length > (wide ? 25 : 18) ? s.slice(0, wide ? 24 : 17).trimEnd() + '…' : s);
  return (
    <div className="relative overflow-hidden rounded-md bg-brand">
      <Circuit w={W} h={H} count={wide ? 18 : 8} seed={23} className="opacity-60" />
      <svg viewBox={`0 0 ${W} ${H}`} className="relative block w-full" role="group" aria-label="Lab stock network">
        {placed.map(({ n, d, i }) => (
          <g key={n.id} fill="none" strokeLinejoin="round" strokeLinecap="round">
            <path className="iot-wire" style={delay(i * 0.07)} d={d} pathLength={1} stroke="#e11d21" strokeWidth="2.5" />
            {n.available > 0 && <path className="iot-in" style={delay(1 + i * 0.55)} d={d} pathLength={1} stroke="#e8a93a" strokeWidth="3.5" />}
            {n.issued > 0 && <path className="iot-out" style={delay(1.9 + i * 0.55)} d={d} pathLength={1} stroke="#fde2b8" strokeWidth="3.5" />}
          </g>
        ))}
        <g>
          {[0, 1].map((k) => <circle key={k} className="iot-ping" style={delay(k * 1.6)} cx={cx} cy={cy} r={r} fill="none" stroke="#e11d21" strokeWidth="2" />)}
          <image href="/logo.svg" x={cx - r} y={cy - r} width={r * 2} height={r * 2} />
        </g>
        {placed.map(({ n, x, y, px, py, i }) => (
          <a key={n.id} href={`/components/${n.id}`} className="iot-chip" style={delay(0.15 + i * 0.07)} onClick={(e) => { e.preventDefault(); navigate(`/components/${n.id}`); }}
            aria-label={`${n.name}: ${n.available} available, ${n.issued} with students${n.low ? ', below minimum' : ''}`}>
            {/* Pins, like an IC package */}
            <g stroke="#b98b62" strokeWidth="3">{[0.14, 0.32, 0.5, 0.68, 0.86].map((k) => <g key={k}><path d={`M${x + cw * k} ${y - 5}v6`} /><path d={`M${x + cw * k} ${y + ch - 1}v6`} /></g>)}</g>
            <rect className="iot-chip-body" x={x} y={y} width={cw} height={ch} rx="4" fill="#230405" stroke="#7d2022" strokeWidth="1.5" />
            <circle cx={px} cy={py} r="4.5" fill="#490a0b" stroke="#e11d21" strokeWidth="2.5" />
            <circle className={n.issued > 0 || n.low ? 'iot-blink' : undefined} style={delay(i * 0.3)} cx={x + 14} cy={y + 17} r="4" fill={n.low ? '#ffb224' : '#4ad07d'} />
            <text x={x + 25} y={y + 21.5} fill="#fde2b8" fontSize="13" fontWeight="500">{short(n.name)}</text>
            <text x={x + 25} y={y + 42} fill="#fde2b8" fontSize="12.5"><tspan fontWeight="600">{num(n.available)}</tspan><tspan fillOpacity=".75"> in lab</tspan>{n.issued > 0 && <><tspan dx="9" fontWeight="600">{num(n.issued)}</tspan><tspan fillOpacity=".75"> out</tspan></>}</text>
          </a>
        ))}
      </svg>
    </div>
  );
}

/** Plays once when components change hands: a packet leaves the logo and the other end lights up. */
export function Handover({ to }: { to: string }) {
  return (
    <div className="relative overflow-hidden bg-brand">
      <Circuit w={420} h={130} count={10} seed={41} className="opacity-60" />
      <svg viewBox="0 0 420 130" className="relative block w-full" aria-hidden>
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M100 62H168L192 46H262L286 62H320" stroke="#7d2022" strokeWidth="3" />
          <path className="iot-deliver-line" d="M100 62H168L192 46H262L286 62H320" pathLength={1} stroke="#e11d21" strokeWidth="3" />
        </g>
        <image href="/logo.svg" x="14" y="16" width="92" height="92" />
        <rect className="iot-deliver-packet" x="-9" y="-7" width="18" height="14" rx="2" fill="#fde2b8" />
        <circle className="iot-arrive-ring" cx="346" cy="62" r="24" fill="none" stroke="#fde2b8" strokeWidth="2" />
        <circle cx="346" cy="62" r="24" fill="#230405" stroke="#e11d21" strokeWidth="3" />
        <circle className="iot-arrive" cx="346" cy="62" r="24" fill="#1f8a4c" />
        <path className="iot-tick" d="M336 62l7 8 14-15" pathLength={1} fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <text x="346" y="108" textAnchor="middle" fill="#fde2b8" fontSize="13">{to}</text>
      </svg>
    </div>
  );
}

// --- The OLED robot ---------------------------------------------------------
export type Mood = 'idle' | 'look' | 'shy' | 'peek' | 'happy' | 'sad';
export function FaceLines({ mood }: { mood: Mood }) {
  return (
    <g className={cn('face', `face-${mood}`)} fill="#8fe8ff" stroke="#8fe8ff" strokeLinecap="round" strokeLinejoin="round">
      <g className="face-eyes" stroke="none">
        <rect className="face-eye" x="588" y="410" width="22" height="32" rx="8" /><rect className="face-eye face-eye-r" x="646" y="410" width="22" height="32" rx="8" />
      </g>
      <g className="face-x" fill="none" strokeWidth="6"><path d="M590 416l18 18M608 416l-18 18M648 416l18 18M666 416l-18 18" /></g>
      <path className="face-flat" d="M618 462h20" fill="none" strokeWidth="5" /><path className="face-smile" d="M606 454Q628 478 650 454" fill="none" strokeWidth="5" /><path className="face-frown" d="M608 468Q628 450 648 468" fill="none" strokeWidth="5" />
    </g>
  );
}
/** The lab's little screen, for empty pages and waiting. */
export function Robot({ mood, className }: { mood: Mood; className?: string }) {
  return (
    <svg viewBox="546 346 164 154" aria-hidden className={cn('w-28', className)}>
      <path d="M628 368v-14" stroke="#c9a06c" strokeWidth="4" /><circle className="iot-blink" cx="628" cy="351" r="5" fill="#f7b955" />
      <rect x="552" y="366" width="152" height="130" rx="8" fill="#1b2b52" /><rect x="562" y="376" width="132" height="110" rx="4" fill="#05070c" />
      <FaceLines mood={mood} />
    </svg>
  );
}
