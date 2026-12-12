import { useQuery } from '@tanstack/react-query';
import { CircleCheck, FolderPlus, History, Package, PackageMinus, PackagePlus, Plus, ScanLine, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { HBars, MonthBars, StockBars, StockPosition } from '@/components/charts';
import { LabNetwork, type NetNode } from '@/components/iot';
import { Code, Empty, Figures, Loaded, PageHeader, Panel, Status } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDateTime, num, txnType } from '@/lib/format';
import type { Txn } from '@/lib/types';

interface Data {
  figures: Record<'categories' | 'packets' | 'totalComponents' | 'available' | 'issuedEver' | 'withStudents' | 'consumed' | 'damaged' | 'lost' | 'activeProjects' | 'completedProjects' | 'lowStock' | 'overdue' | 'pendingAdjustments', number>;
  lowStock: { id: string; name: string; unit: string; availableQty: number; minStock: number }[];
  recent: Txn[];
  charts: {
    byComponent: NetNode[]; usage: { name: string; issued: number }[];
    monthly: { month: string; issued: number }[]; byProject: { name: string; consumed: number }[];
  };
}

const Attention = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="border-l-[3px] border-amber-500 bg-card px-3 py-2 text-sm font-medium underline-offset-4 hover:underline">{children}</Link>
);
const ViewAll = ({ to }: { to: string }) => <Link to={to} className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">View all</Link>;

export function Dashboard() {
  const me = useMe();
  const q = useQuery({ queryKey: ['/dashboard'], queryFn: () => api.get<Data>('/dashboard') });
  const actions: [string, string, LucideIcon, boolean][] = [
    ['/scan', 'Scan QR code', ScanLine, true], ['/issue', 'Issue components', PackageMinus, true], ['/returns', 'Record returns', PackagePlus, true],
    ['/packets?new=1', 'Register packet', Plus, me.canAddInventory], ['/components?new=1', 'Add component', Plus, me.canAddInventory], ['/projects?new=1', 'Add project', FolderPlus, true],
  ];
  return (
    <>
      <PageHeader title="Dashboard" />
      <div className="mb-7 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {actions.filter((a) => a[3]).map(([to, label, Icon], i) => (
          <Button key={to} asChild variant={i === 0 ? 'default' : 'outline'} size="lg" className={i === 0 ? 'col-span-2' : 'justify-start bg-card'}><Link to={to}><Icon />{label}</Link></Button>
        ))}
      </div>
      <Loaded query={q}>
        {({ figures: f, lowStock, recent, charts }) => (
          <div className="space-y-7">
            {(f.overdue > 0 || f.pendingAdjustments > 0) && (
              <div className="flex flex-wrap gap-2">
                {f.overdue > 0 && <Attention to="/returns?show=overdue">{num(f.overdue)} overdue {f.overdue === 1 ? 'return' : 'returns'}</Attention>}
                {f.pendingAdjustments > 0 && <Attention to="/adjustments?status=PENDING">{num(f.pendingAdjustments)} {f.pendingAdjustments === 1 ? 'adjustment' : 'adjustments'} waiting for approval</Attention>}
              </div>
            )}
            {charts.byComponent.length > 0 && <LabNetwork nodes={charts.byComponent} />}
            {f.packets === 0 ? (
              <Panel><Empty icon={Package} title="No stock registered yet" action={me.canAddInventory && <Button asChild><Link to="/packets?new=1"><Plus />Register packet</Link></Button>}>Register your first packet and this page fills with live figures.</Empty></Panel>
            ) : <><section>
              <h2 className="mb-3 text-sm font-medium">{num(f.totalComponents)} individual components in the register</h2>
              <StockPosition parts={[
                { label: 'Available', value: f.available }, { label: 'With students', value: f.withStudents }, { label: 'Consumed', value: f.consumed },
                { label: 'Damaged', value: f.damaged }, { label: 'Lost', value: f.lost },
              ]} />
            </section>
            <Figures items={[['Issued, all time', num(f.issuedEver)], ['Packets', num(f.packets)], ['Categories', num(f.categories)], ['Active projects', num(f.activeProjects)], ['Completed projects', num(f.completedProjects)]]} />

            <div className="grid gap-5 lg:grid-cols-5">
              <Panel className="lg:col-span-3" title="Recent activity" action={recent.length > 0 && <ViewAll to="/transactions" />}>
                {recent.length ? (
                  <ul className="divide-y">
                    {recent.map((t) => (
                      <li key={t.id}><Link to={`/packets/${t.packet.id}`} className="flex items-start gap-3 px-4 py-2.5 text-sm hover:bg-muted/60">
                        <span className="w-24 shrink-0"><Status value={txnType[t.type]} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block">{num(t.quantity)} × {t.component.name}{t.student && `, ${t.student.name}`}</span>
                          <span className="block text-xs text-muted-foreground"><Code>{t.packet.code}</Code>, {formatDateTime(t.createdAt)}</span>
                        </span>
                      </Link></li>
                    ))}
                  </ul>
                ) : <Empty icon={History} title="No activity yet">Register a packet to start the record.</Empty>}
              </Panel>
              <Panel className="lg:col-span-2" title={`Low stock${f.lowStock ? ` (${num(f.lowStock)})` : ''}`} action={f.lowStock > 0 && <ViewAll to="/components?stock=low" />}>
                {lowStock.length ? (
                  <ul className="divide-y">
                    {lowStock.map((c) => (
                      <li key={c.id}><Link to={`/components/${c.id}`} className="flex justify-between gap-4 px-4 py-2.5 text-sm hover:bg-muted/60">
                        <span className="min-w-0">{c.name}</span>
                        <span className="shrink-0 text-right"><span className="font-semibold">{num(c.availableQty)}</span> <span className="text-muted-foreground">/ {num(c.minStock)} min</span></span>
                      </Link></li>
                    ))}
                  </ul>
                ) : <Empty icon={CircleCheck} title="Nothing is below its minimum" />}
              </Panel>
            </div>
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <Panel title="Available and issued, by component"><StockBars data={charts.byComponent} /></Panel>
              <Panel title="Components issued per month"><MonthBars data={charts.monthly} /></Panel>
              <Panel title="Most issued components"><HBars data={charts.usage.map((u) => ({ name: u.name, value: u.issued }))} label="Issued" empty="Nothing has been issued yet" /></Panel>
              <Panel title="Components consumed, by project"><HBars data={charts.byProject.map((p) => ({ name: p.name, value: p.consumed }))} label="Consumed" empty="No project has consumed components yet" /></Panel>
            </div>
            </>}
          </div>
        )}
      </Loaded>
    </>
  );
}
