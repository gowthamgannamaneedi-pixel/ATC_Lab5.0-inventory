import { memo } from 'react';
import { cn } from '@/lib/utils';
import { NIAT, NODES, RING_TEXT, SHIELD, SWOOSH, TRACES } from './emblem-paths';

/**
 * The club logo as live vector parts.
 * "draw" plays the opening sequence once, "idle" sends a slow current along the traces, "still" is static.
 */
export const Emblem = memo(function Emblem({ mode = 'still', className }: { mode?: 'draw' | 'idle' | 'still'; className?: string }) {
  const at = (i: number) => ({ '--i': i }) as React.CSSProperties;
  return (
    <svg viewBox="130 126 764 764" role="img" aria-label="NIAT Advanced Tech Club" className={cn('emblem', `emblem-${mode}`, className)}>
      <g fill="none" stroke="#e11d21" strokeLinejoin="round">
        <circle className="e-ring" cx="512" cy="508" r="368" strokeWidth="14" pathLength={1} transform="rotate(-90 512 508)" />
        <path className="e-swoosh" d={SWOOSH} strokeWidth="8" pathLength={1} />
        {TRACES.map((d, i) => <path key={i} className="e-trace" style={at(i)} d={d} strokeWidth="8" pathLength={1} />)}
        {NODES.map(([x, y], i) => <circle key={i} className="e-node" style={at(i)} cx={x} cy={y} r="11" strokeWidth="7" />)}
        {SHIELD.map((d, i) => <path key={i} className="e-shield" style={at(i)} d={d} strokeWidth="13" pathLength={1} />)}
      </g>
      {mode !== 'still' && (
        <g fill="none" stroke="#fde2b8" strokeLinecap="round" strokeLinejoin="round">
          {TRACES.map((d, i) => <path key={i} className="e-pulse" style={at(i)} d={d} strokeWidth="8" pathLength={1} />)}
        </g>
      )}
      <g fill="#fde2b8">
        {NIAT.map((d, i) => <path key={i} className="e-letter" style={at(i)} d={d} />)}
        {RING_TEXT.map((d, i) => <path key={i} className="e-text" style={at(i)} d={d} />)}
      </g>
    </svg>
  );
});
