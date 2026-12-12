import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, FileChartColumn, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { DataTable, Empty, PageHeader, Panel, SearchBox, type Col } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { api, saveBlob } from '@/lib/api';
import { formatDay, localDay, num } from '@/lib/format';
import { useListParams } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { DateRange } from './ledger';

interface Meta { key: string; title: string; dates: 'asOf' | 'range' }
type Row = Record<string, string | number | null>;
interface Result { title: string; dates: string; total: number; rows: Row[]; columns: { key: string; label: string; type?: 'number' | 'date' }[] }

export function Reports() {
  const { get, set } = useListParams();
  const [busy, setBusy] = useState('');
  const list = useQuery({ queryKey: ['/reports'], queryFn: () => api.get<Meta[]>('/reports'), staleTime: Infinity });
  const key = get('report') || 'inventory';
  const meta = list.data?.find((r) => r.key === key);
  const asOf = meta?.dates === 'asOf';
  const params = { search: get('search'), to: get('to'), from: asOf ? '' : get('from') };
  const q = useQuery({ queryKey: ['/reports', key, params], queryFn: () => api.get<Result>(`/reports/${key}`, params), placeholderData: keepPreviousData, enabled: !!meta });
  // While switching reports the previous rows do not fit the new columns, so wait for the new result.
  const data = q.data?.title === meta?.title ? q.data : undefined;

  const save = async (format: 'xlsx' | 'csv' | 'pdf') => {
    setBusy(format);
    try { saveBlob(await api.blob('GET', `/reports/${key}`, undefined, { ...params, format }), `5.0-lab-${key}-${localDay()}.${format}`); } catch (e) { toast.error((e as Error).message); } finally { setBusy(''); }
  };
  const cols: Col<Row & { id: string }>[] = (data?.columns ?? []).map((c) => ({
    header: c.label, right: c.type === 'number',
    cell: (r) => { const v = r[c.key]; return v === null || v === undefined || v === '' ? '–' : c.type === 'number' ? num(Number(v)) : c.type === 'date' ? <span className="whitespace-nowrap">{formatDay(String(v))}</span> : v; },
  }));
  return (
    <>
      <PageHeader title="Reports">
        {(['xlsx', 'csv', 'pdf'] as const).map((f) => (
          <Button key={f} variant="outline" className="bg-card" disabled={!!busy || !data?.total} onClick={() => void save(f)}>{busy === f ? <Loader2 className="animate-spin" /> : <Download />}{f === 'xlsx' ? 'Excel' : f.toUpperCase()}</Button>
        ))}
      </PageHeader>
      <div className="grid items-start gap-5 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Reports" className="-mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0">
          {list.data?.map((r) => (
            <button key={r.key} type="button" aria-current={r.key === key ? 'page' : undefined} onClick={() => set({ report: r.key })}
              className={cn('shrink-0 border-b-2 px-3 py-2 text-left text-sm whitespace-nowrap lg:border-b-0 lg:border-l-[3px] lg:whitespace-normal', r.key === key ? 'border-brand-red bg-card font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              {r.title}
            </button>
          ))}
        </nav>
        <Panel title={meta?.title} action={data && <span className="text-sm text-muted-foreground">{num(data.total)} {data.total === 1 ? 'row' : 'rows'}</span>}>
          <div className="flex flex-wrap gap-2 border-b p-3"><SearchBox placeholder="Filter this report" /><DateRange asOf={asOf} /></div>
          <DataTable cols={cols} query={{ ...q, data: data && { total: data.total, items: data.rows.map((r, i) => ({ ...r, id: String(i) })) } }} empty={<Empty icon={FileChartColumn} title="Nothing to report">Try a wider date range or clear the search.</Empty>} />
          {data && data.total > data.rows.length && <p className="border-t px-4 py-3 text-sm text-muted-foreground">Showing the first {num(data.rows.length)} rows. Downloads include all {num(data.total)}.</p>}
        </Panel>
      </div>
    </>
  );
}
