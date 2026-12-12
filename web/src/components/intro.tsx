import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Emblem } from './emblem';
import { Circuit } from './iot';

const KEY = 'lab5-intro';
/** The drawing is timed for 2.5 s in index.css, then played at this speed. */
const SPEED = 2.5;
const DRAW_MS = 2500 / SPEED;
const LEAVE_MS = 420;

/** Plays once per session, and only when opening the app itself: a scanned label or shared link goes straight to its page. */
export function shouldPlayIntro() {
  try {
    if (!['/', '/login'].includes(location.pathname) || location.hash || sessionStorage.getItem(KEY)) return false;
  } catch {
    return false;
  }
  return !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Covers the app while it loads. When the logo is drawn and the app is ready, it
 * either settles onto the sign-in page's logo, or pushes through the shield into the dashboard.
 */
export function Intro({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState(false);
  const leaving = useRef(false);

  useLayoutEffect(() => {
    for (const a of logo.current!.getAnimations({ subtree: true })) a.updatePlaybackRate(SPEED);
  }, []);

  useEffect(() => {
    sessionStorage.setItem(KEY, '1');
    const t = setTimeout(() => setDrawn(true), DRAW_MS);
    const skip = () => setDrawn(true);
    window.addEventListener('keydown', skip);
    return () => { clearTimeout(t); window.removeEventListener('keydown', skip); };
  }, []);

  const leave = useCallback(async () => {
    const target = document.querySelector<HTMLElement>('[data-intro-logo]');
    const panel = document.querySelector<HTMLElement>('[data-intro-panel]');
    const el = logo.current!;
    const from = el.getBoundingClientRect();
    const run = { fill: 'forwards', easing: 'cubic-bezier(.7,0,.2,1)' } as const;
    const playing: Animation[] = [];
    if (target && panel) {
      // The moving logo takes this one's place, so only one is ever visible.
      target.style.visibility = 'hidden';
      const to = target.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const dx = to.x + to.width / 2 - (from.x + from.width / 2);
      const dy = to.y + to.height / 2 - (from.y + from.height / 2);
      playing.push(el.animate({ transform: ['none', `translate(${dx}px, ${dy}px) scale(${to.width / from.width})`] }, { ...run, duration: LEAVE_MS }));
      playing.push(back.current!.animate({
        clipPath: ['inset(0)', `inset(${p.top}px ${innerWidth - p.right}px ${Math.max(0, innerHeight - p.bottom)}px ${p.left}px)`],
      }, { ...run, duration: LEAVE_MS }));
      // The sign-in page shares this backdrop, so it fades in around the logo.
      playing.push(back.current!.animate({ opacity: [1, 1, 0], offset: [0, 0.35, 1] }, { ...run, duration: LEAVE_MS, easing: 'linear' }));
    } else {
      playing.push(el.animate({ transform: ['none', 'scale(.94)', 'scale(9)'], offset: [0, 0.22, 1] }, { ...run, duration: LEAVE_MS, easing: 'cubic-bezier(.6,0,.9,.4)' }));
      playing.push(root.current!.animate({ opacity: [1, 1, 0], offset: [0, 0.5, 1] }, { ...run, duration: LEAVE_MS, easing: 'linear' }));
    }
    await Promise.allSettled(playing.map((a) => a.finished));
    if (target) target.style.visibility = '';
    onDone();
  }, [onDone]);

  useEffect(() => {
    if (!drawn || !ready || leaving.current) return;
    leaving.current = true;
    void leave();
  }, [drawn, ready, leave]);

  return (
    <div ref={root} className="fixed inset-0 z-[100] overflow-hidden" onPointerDown={() => setDrawn(true)}>
      <div ref={back} className="absolute inset-0 bg-brand"><Circuit w={1400} h={900} count={30} seed={11} className="opacity-70" /></div>
      <div className="absolute inset-0 grid place-items-center">
        <div ref={logo} className="w-[min(72vw,52dvh)] will-change-transform"><Emblem mode="draw" /></div>
      </div>
    </div>
  );
}
