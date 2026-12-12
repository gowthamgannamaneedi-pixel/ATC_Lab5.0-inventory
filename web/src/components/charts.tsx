import { ChartColumn } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Empty } from '@/components/shared';
import { CountUp } from '@/components/iot';
import { num } from '@/lib/format';

// Colour follows the meaning everywhere: ochre is in the lab, maroon has been issued.
const LAB = 'var(--chart-2)';
const OUT = 'var(--chart-1)';

const ink = { fill: 'var(--muted-foreground)', fontSize: 12 };
const legendText = (v: string) => <span style={{ color: 'var(--muted-foreground)', fontSize: 12 }}>{v}</span>;
const tip = {
  cursor: { fill: 'var(--muted)', opacity: 0.6 },
  contentStyle: { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 4, fontSize: 12, color: 'var(--popover-foreground)' },
  itemStyle: { color: 'var(--popover-foreground)' },
};
/** One line per name. Recharts would otherwise wrap long names into the row below. */
function NameTick({ x, y, payload }: { x?: number | string; y?: number | string; payload?: { value: string } }) {
  const s = payload?.value ?? '';
  return <text x={Number(x) - 4} y={y} dy="0.35em" textAnchor="end" {...ink}><title>{s}</title>{s.length > 20 ? s.slice(0, 19).trimEnd() + '…' : s}</text>;
}
const None = ({ children }: { children: string }) => <Empty icon={ChartColumn} title={children} />;
const common = { layout: 'vertical' as const, barSize: 14, margin: { top: 8, right: 40, bottom: 0, left: 8 } };
const names = <YAxis type="category" dataKey="name" width={140} tick={<NameTick />} tickLine={false} axisLine={{ stroke: 'var(--border)' }} interval={0} />;

/** Where every component in the register is right now. */
export function StockPosition({ parts }: { parts: { label: string; value: number }[] }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  const fills = [LAB, OUT, 'var(--muted-foreground)', 'var(--foreground)', 'repeating-linear-gradient(135deg, var(--foreground) 0 2px, transparent 2px 5px)'];
  return (
    <div>
      <div className="flex h-5 gap-0.5 overflow-hidden rounded-[3px] bg-muted stock-bar" aria-hidden>
        {total > 0 && parts.map((p, i) => p.value > 0 && <div key={p.label} title={`${p.label}: ${num(p.value)}`} style={{ flexGrow: p.value, flexBasis: 0, minWidth: 3, background: fills[i] }} />)}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-10">
        {parts.map((p, i) => (
          <div key={p.label}>
            <dt className="flex items-center gap-1.5 text-sm text-muted-foreground"><span className="size-2.5 rounded-[2px] border border-foreground/10" style={{ background: fills[i] }} aria-hidden />{p.label}</dt>
            <dd className={i === 0 ? 'text-3xl font-semibold tracking-tight' : 'text-3xl font-normal tracking-tight'}><CountUp value={p.value} /></dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function StockBars({ data }: { data: { name: string; available: number; issued: number }[] }) {
  if (!data.length) return <None>No stock registered yet</None>;
  return (
    <div className="p-3" role="img" aria-label={data.map((d) => `${d.name}: ${d.available} available, ${d.issued} with students`).join('; ')}>
      <ResponsiveContainer width="100%" height={data.length * 30 + 60}>
        <BarChart data={data} {...common}>
          <CartesianGrid horizontal={false} stroke="var(--border)" />
          <XAxis type="number" tick={ink} allowDecimals={false} tickLine={false} axisLine={false} />
          {names}
          <Tooltip {...tip} />
          <Legend verticalAlign="top" align="left" height={28} iconType="square" iconSize={10} formatter={legendText} />
          <Bar dataKey="available" name="Available" stackId="a" fill={LAB} stroke="var(--card)" strokeWidth={1} animationDuration={700} animationEasing="ease-out" />
          <Bar dataKey="issued" name="With students" stackId="a" fill={OUT} stroke="var(--card)" strokeWidth={1} animationDuration={700} animationEasing="ease-out" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function HBars({ data, label, empty }: { data: { name: string; value: number }[]; label: string; empty: string }) {
  if (!data.length) return <None>{empty}</None>;
  return (
    <div className="p-3" role="img" aria-label={data.map((d) => `${d.name}: ${d.value}`).join('; ')}>
      <ResponsiveContainer width="100%" height={data.length * 30 + 16}>
        <BarChart data={data} {...common}>
          <XAxis type="number" hide />
          {names}
          <Tooltip {...tip} />
          <Bar dataKey="value" name={label} fill={OUT} radius={[0, 3, 3, 0]} animationDuration={700} animationEasing="ease-out">
            <LabelList dataKey="value" position="right" style={{ fill: 'var(--foreground)', fontSize: 12 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const month = (m: string, year = false) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', ...(year && { year: 'numeric' }) });
export function MonthBars({ data }: { data: { month: string; issued: number }[] }) {
  if (!data.some((d) => d.issued)) return <None>Nothing has been issued yet</None>;
  return (
    <div className="p-3" role="img" aria-label={data.map((d) => `${month(d.month, true)}: ${d.issued}`).join('; ')}>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 12, right: 8, bottom: 0, left: -12 }} maxBarSize={28}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="month" tick={ink} tickFormatter={(m: string) => month(m)} tickLine={false} axisLine={{ stroke: 'var(--border)' }} />
          <YAxis tick={ink} allowDecimals={false} tickLine={false} axisLine={false} />
          <Tooltip {...tip} labelFormatter={(m) => month(String(m), true)} />
          <Bar dataKey="issued" name="Issued" fill={OUT} radius={[3, 3, 0, 0]} animationDuration={700} animationEasing="ease-out" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
