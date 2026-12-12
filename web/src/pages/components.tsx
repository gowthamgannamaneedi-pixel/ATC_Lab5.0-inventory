import { useQuery } from '@tanstack/react-query';
import { Cpu, ImageUp, Package, Pencil, Plus, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { NameLink, TxnTable } from '@/components/records';
import { Choice, Code, DataTable, Empty, Facts, Field, Figures, FormDialog, Loaded, PageHeader, Pager, Panel, SearchBox, Status, TextField, Thumb } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { api, uploadImage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDate, num, packetStatus } from '@/lib/format';
import { useAction, useList, useListParams } from '@/lib/hooks';
import type { Category, Component, PacketRow, Txn } from '@/lib/types';
import { BoxChoice, NewPacketDialog } from './packets';

const useCategories = () => useQuery({ queryKey: ['/categories'], queryFn: () => api.get<Category[]>('/categories'), staleTime: 60_000 });

function ComponentDialog({ component: c, onClose }: { component?: Component; onClose: (id?: string) => void }) {
  const cats = useCategories();
  const [f, setF] = useState({
    code: c?.code ?? '', name: c?.name ?? '', description: c?.description ?? '', categoryId: c?.categoryId ?? '', imageId: c?.imageId ?? '', unit: c?.unit ?? 'units',
    defaultPacketQty: String(c?.defaultPacketQty ?? 1), minStock: String(c?.minStock ?? 0), storageBoxId: c?.storageBoxId ?? '',
  });
  const [isActive, setActive] = useState(c?.isActive ?? true);
  const [uploading, setUploading] = useState(false);
  const locked = !!c && c.packetCount > 0;
  const put = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => put(k)(e.target.value) });
  const save = useAction(() => (c ? api.put<{ id: string }>(`/components/${c.id}`, { ...f, isActive, updatedAt: c.updatedAt }) : api.post<{ id: string }>('/components', f)),
    { success: c ? 'Component saved' : 'Component added', onSuccess: (r) => onClose(r.id) });
  const pick = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    try { put('imageId')(await uploadImage(file)); } catch (e) { toast.error((e as Error).message); } finally { setUploading(false); }
  };
  return (
    <FormDialog wide open onOpenChange={() => onClose()} title={c ? 'Edit component' : 'Add component'} submit={c ? 'Save' : 'Add component'} busy={save.isPending} disabled={uploading || !f.categoryId} onSubmit={() => save.mutate()}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Name" required minLength={2} maxLength={120} placeholder="ESP32 Development Board" {...on('name')} />
        <TextField label="Component ID" required maxLength={20} placeholder="ESP32" className="[&_input]:font-mono [&_input:not(:placeholder-shown)]:uppercase" disabled={locked}
          hint={locked ? 'Fixed, because it is printed on packet labels' : `Packets become PKT-${f.code.toUpperCase() || 'ESP32'}-001`} {...on('code')} />
        <Field label="Category">{(id) => <Choice id={id} value={f.categoryId} onChange={put('categoryId')} options={(cats.data ?? []).map((x) => [x.id, x.name] as const)} />}</Field>
        <TextField label="Unit of measurement" required maxLength={20} placeholder="units" {...on('unit')} />
        <TextField label="Default quantity per packet" type="number" inputMode="numeric" min={1} required {...on('defaultPacketQty')} />
        <TextField label="Minimum stock" type="number" inputMode="numeric" min={0} required hint="Staff are alerted when stock falls below this" {...on('minStock')} />
        <Field label="Usual storage box" className="sm:col-span-2">{(id) => <BoxChoice id={id} value={f.storageBoxId} onChange={put('storageBoxId')} />}</Field>
        <Field label="Description (optional)" className="sm:col-span-2">{(id) => <Textarea id={id} rows={3} maxLength={2000} {...on('description')} />}</Field>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Thumb imageId={f.imageId || null} alt="Component" className="size-16" />
          <Button type="button" variant="outline" asChild><label className="cursor-pointer"><ImageUp />{uploading ? 'Uploading…' : f.imageId ? 'Replace photo' : 'Add photo'}
            <input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={(e) => void pick(e.target.files?.[0])} /></label></Button>
          {f.imageId && <Button type="button" variant="ghost" onClick={() => put('imageId')('')}>Remove</Button>}
        </div>
        {c && <label className="flex items-center gap-3 text-sm sm:col-span-2"><Switch checked={isActive} onCheckedChange={setActive} />In use. Turn off to archive; its history is kept.</label>}
      </div>
    </FormDialog>
  );
}

const low = (c: Component) => c.availableQty < c.minStock;

export function Components() {
  const me = useMe();
  const navigate = useNavigate();
  const { get, page, set } = useListParams();
  const cats = useCategories();
  const sort = get('sort') || 'name';
  const dir = get('dir') || 'asc';
  const stock = get('stock');
  const q = useList<Component>('/components', { search: get('search'), categoryId: get('category'), stock: stock === 'archived' ? '' : stock, archived: stock === 'archived' || undefined, page, sort, dir });
  return (
    <>
      <PageHeader title="Components" description="The catalogue, with stock added up across all packets">
        {me.canAddInventory && <Button onClick={() => set({ new: 1 })}><Plus />Add component</Button>}
      </PageHeader>
      <Panel>
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchBox placeholder="Name or component ID" />
          <Choice className="w-full sm:w-52" label="Category" all="All categories" value={get('category')} onChange={(v) => set({ category: v })} options={(cats.data ?? []).map((c) => [c.id, c.name] as const)} />
          <Choice className="w-full sm:w-40" label="Stock" all="Any stock" value={stock} onChange={(v) => set({ stock: v })} options={[['low', 'Below minimum'], ['out', 'None in lab'], ['in', 'In stock'], ['archived', 'Archived']]} />
        </div>
        <DataTable<Component> query={q} onRow={(c) => navigate(`/components/${c.id}`)} sort={{ key: sort, dir, onSort: (k, d) => set({ sort: k, dir: d }) }}
          empty={get('search') || get('category') || stock ? <Empty icon={Cpu} title="No components match">Change the search or filters.</Empty> : <Empty icon={Cpu} title="The catalogue is empty">Add a component, then register its packets.</Empty>}
          cols={[
            { header: 'Component', sort: 'name', cell: (c) => <span className="flex items-center gap-3"><Thumb imageId={c.imageId} /><span className="min-w-0"><NameLink to={`/components/${c.id}`}>{c.name}</NameLink><Code className="block text-xs font-normal text-muted-foreground">{c.code}</Code></span></span> },
            { header: 'Category', cell: (c) => c.categoryName },
            { header: 'Packets', right: true, cell: (c) => num(c.packetCount), desktopOnly: true },
            { header: 'Available', sort: 'available', right: true, cell: (c) => <span className="inline-flex items-center gap-1.5">{low(c) && <TriangleAlert className="size-3.5 text-amber-600" aria-label="Below minimum" />}<span className="font-medium">{num(c.availableQty)}</span></span> },
            { header: 'With students', sort: 'issued', right: true, cell: (c) => num(c.issuedQty) },
            { header: 'Total', sort: 'total', right: true, cell: (c) => num(c.totalQty) },
          ]} />
        <Pager total={q.data?.total} />
      </Panel>
      {get('new') && me.canAddInventory && <ComponentDialog onClose={(id) => (id ? navigate(`/components/${id}`, { replace: true }) : set({ new: null }))} />}
    </>
  );
}

export function ComponentPage() {
  const { id } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const { page } = useListParams();
  const [open, setOpen] = useState<'edit' | 'packet' | null>(null);
  const q = useQuery({ queryKey: ['/components', id], queryFn: () => api.get<Component>(`/components/${id}`) });
  const packets = useList<PacketRow>('/packets', { componentId: id, pageSize: 100, sort: 'code', dir: 'asc' });
  const txns = useList<Txn>('/transactions', { componentId: id, page });
  return (
    <Loaded query={q}>
      {(c) => (
        <>
          <PageHeader back="/components" title={c.name} description={<><Code>{c.code}</Code>, {c.categoryName}{!c.isActive && ', archived'}</>}>
            {me.canAddInventory && <><Button variant="outline" className="bg-card" onClick={() => setOpen('edit')}><Pencil />Edit</Button>{c.isActive && <Button onClick={() => setOpen('packet')}><Plus />Register packets</Button>}</>}
          </PageHeader>
          <div className="space-y-5">
            {low(c) && <p className="border-l-[3px] border-amber-500 bg-card px-4 py-2.5 text-sm">{num(c.availableQty)} {c.unit} left in the lab. The minimum is {num(c.minStock)}.</p>}
            <Figures items={[['Available', num(c.availableQty)], ['With students', num(c.issuedQty)], ['Consumed', num(c.consumedQty)], ['Damaged', num(c.damagedQty)], ['Lost', num(c.lostQty)], ['Total purchased', num(c.totalQty)]]} />
            <div className="grid items-start gap-5 lg:grid-cols-[1fr_19rem]">
              <Panel title={`Packets${packets.data ? ` (${num(packets.data.total)})` : ''}`}
                action={(packets.data?.total ?? 0) > 100 && <Button size="sm" variant="ghost" onClick={() => navigate(`/packets?search=${encodeURIComponent(`PKT-${c.code}-`)}`)}>View all</Button>}>
                <DataTable<PacketRow> query={packets} onRow={(p) => navigate(`/packets/${p.id}`)} empty={<Empty icon={Package} title="No packets yet">Register a packet to add stock.</Empty>} cols={[
                  { header: 'Packet', cell: (p) => <NameLink to={`/packets/${p.id}`}><Code>{p.code}</Code></NameLink> },
                  { header: 'Available', right: true, cell: (p) => <>{num(p.availableQty)}<span className="text-muted-foreground"> / {num(p.totalQty)}</span></> },
                  { header: 'Status', cell: (p) => <Status value={packetStatus[p.status]} /> },
                  { header: 'Box', cell: (p) => p.storageBox?.code ?? '–' },
                ]} />
              </Panel>
              <Panel title="Details">
                {c.imageId && <Thumb imageId={c.imageId} alt={c.name} className="aspect-[4/3] size-auto w-full rounded-none border-0 border-b" />}
                <Facts items={[
                  ['Unit', c.unit], ['Default per packet', num(c.defaultPacketQty)], ['Minimum stock', num(c.minStock)], ['Returned so far', num(c.returnedQty)],
                  ['Usual box', c.boxCode ? <>{c.boxCode}<span className="block text-xs text-muted-foreground">{c.boxLocation}</span></> : null], ['Added', formatDate(c.createdAt)],
                ]} />
                {c.description && <p className="border-t px-4 py-3 text-sm whitespace-pre-wrap">{c.description}</p>}
              </Panel>
            </div>
            <Panel title="Stock history"><TxnTable query={txns} hide={['Component']} /><Pager total={txns.data?.total} /></Panel>
          </div>
          {open === 'edit' && <ComponentDialog component={c} onClose={() => setOpen(null)} />}
          {open === 'packet' && <NewPacketDialog component={c} onClose={() => setOpen(null)} />}
        </>
      )}
    </Loaded>
  );
}
