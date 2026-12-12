import { useQuery } from '@tanstack/react-query';
import { Download, Package, Plus, Printer } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { NameLink } from '@/components/records';
import { Choice, Code, DataTable, Empty, Field, FormDialog, PageHeader, Pager, Panel, Picker, SearchBox, Status, TextField } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api, saveBlob } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDate, num, packetStatus } from '@/lib/format';
import { useAction, useList, useListParams } from '@/lib/hooks';
import type { Box, Component, PacketRow } from '@/lib/types';

const labels = (ids: string[]) => api.blob('POST', '/packets/labels', { ids });
export async function downloadLabels(ids: string[], name = 'packet-labels.pdf') {
  try { saveBlob(await labels(ids), name); } catch (e) { toast.error((e as Error).message); }
}
export async function printLabels(ids: string[]) {
  // Opened before the request, because browsers block windows that are not a direct result of a tap.
  const tab = window.open('', '_blank');
  try {
    const url = URL.createObjectURL(await labels(ids));
    if (tab) tab.location.href = url;
    else toast.error('Allow pop-ups to print, or download the PDF instead');
    setTimeout(() => URL.revokeObjectURL(url), 300_000);
  } catch (e) {
    tab?.close();
    toast.error((e as Error).message);
  }
}

export const useBoxes = () => useQuery({ queryKey: ['/boxes'], queryFn: () => api.get<Box[]>('/boxes'), staleTime: 60_000 });
export function BoxChoice({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) {
  const boxes = useBoxes();
  return <Choice id={id} value={value} onChange={onChange} all="No box" options={(boxes.data ?? []).map((b) => [b.id, `${b.code}, ${b.name}`])} />;
}

export function NewPacketDialog({ component: preset, onClose }: { component?: Component; onClose: () => void }) {
  const [component, setComponent] = useState<Component | null>(preset ?? null);
  const [quantity, setQuantity] = useState(preset ? String(preset.defaultPacketQty) : '');
  const [count, setCount] = useState('1');
  const [box, setBox] = useState(preset?.storageBoxId ?? '');
  const [notes, setNotes] = useState('');
  const [made, setMade] = useState<{ id: string; code: string }[]>([]);
  const create = useAction(
    () => api.post<{ id: string; code: string }[]>('/packets', { componentId: component!.id, quantity: Number(quantity), count: Number(count), storageBoxId: box, notes }),
    { onSuccess: setMade },
  );
  if (made.length) {
    const ids = made.map((m) => m.id);
    return (
      <FormDialog open onOpenChange={onClose} title={made.length === 1 ? 'Packet registered' : `${made.length} packets registered`} submit="Done" busy={false} onSubmit={onClose}
        description="Each packet has its own QR code. Print the labels and stick one on each packet.">
        <p><Code className="font-medium">{made[0]!.code}</Code>{made.length > 1 && <> to <Code className="font-medium">{made.at(-1)!.code}</Code></>}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => void printLabels(ids)}><Printer />Print labels</Button>
          <Button type="button" variant="outline" onClick={() => void downloadLabels(ids)}><Download />Download PDF</Button>
          {made.length === 1 && <Button type="button" variant="outline" asChild><Link to={`/packets/${ids[0]}`}>Open packet</Link></Button>}
        </div>
      </FormDialog>
    );
  }
  const total = Number(quantity) * Number(count);
  return (
    <FormDialog open onOpenChange={onClose} title="Register packets" submit="Register" busy={create.isPending} disabled={!component || !(total > 0)} onSubmit={() => create.mutate()}>
      <Field label="Component">{(id) => (
        <Picker<Component> id={id} path="/components" value={component} placeholder="Search by name or component ID" label={(c) => c.name} detail={(c) => `${c.code}, ${c.categoryName}`}
          onChange={(c) => { setComponent(c); if (c) { setQuantity(String(c.defaultPacketQty)); setBox(c.storageBoxId ?? ''); } }} />
      )}</Field>
      <div className="grid grid-cols-2 gap-3">
        <TextField label={`Quantity in each${component ? ` (${component.unit})` : ''}`} type="number" inputMode="numeric" min={1} required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        <TextField label="Number of packets" type="number" inputMode="numeric" min={1} max={200} required value={count} onChange={(e) => setCount(e.target.value)} />
      </div>
      <Field label="Storage box">{(id) => <BoxChoice id={id} value={box} onChange={setBox} />}</Field>
      <Field label="Notes (optional)">{(id) => <Textarea id={id} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      {total > 0 && component && <p className="text-sm text-muted-foreground">Adds {num(total)} {component.unit} to stock.</p>}
    </FormDialog>
  );
}

export function Packets() {
  const me = useMe();
  const navigate = useNavigate();
  const { get, page, set } = useListParams();
  const boxes = useBoxes();
  const [picked, setPicked] = useState(new Set<string>());
  const sort = get('sort') || 'createdAt';
  const dir = get('dir') || 'desc';
  const q = useList<PacketRow>('/packets', { search: get('search'), status: get('status'), boxId: get('box'), page, sort, dir });
  const ids = [...picked];
  return (
    <>
      <PageHeader title="Packets" description="Every physical packet in the lab, each with its own QR label">
        {me.canAddInventory && <Button onClick={() => set({ new: 1 })}><Plus />Register packets</Button>}
      </PageHeader>
      <Panel>
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchBox placeholder="Packet ID or component" />
          <Choice className="w-full sm:w-44" label="Status" all="Any status" value={get('status')} onChange={(v) => set({ status: v })} options={Object.entries(packetStatus).map(([k, [l]]) => [k, l] as const)} />
          <Choice className="w-full sm:w-44" label="Box" all="Any box" value={get('box')} onChange={(v) => set({ box: v })} options={(boxes.data ?? []).map((b) => [b.id, b.code] as const)} />
        </div>
        {ids.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b bg-muted/60 px-4 py-2 text-sm">
            <span className="mr-auto">{ids.length} selected</span>
            <Button size="sm" onClick={() => void printLabels(ids)}><Printer />Print labels</Button>
            <Button size="sm" variant="outline" onClick={() => void downloadLabels(ids)}><Download />Download PDF</Button>
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
          </div>
        )}
        <DataTable<PacketRow> query={q} onRow={(p) => navigate(`/packets/${p.id}`)}
          sort={{ key: sort, dir, onSort: (k, d) => set({ sort: k, dir: d }) }}
          selection={{
            has: (id) => picked.has(id),
            toggle: (id) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }),
            all: (list, on) => setPicked((s) => { const n = new Set(s); list.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; }),
          }}
          empty={get('search') || get('status') || get('box') ? <Empty icon={Package} title="No packets match">Change the search or filters.</Empty>
            : <Empty icon={Package} title="No packets yet">Register a packet to get its ID and QR label.</Empty>}
          cols={[
            { header: 'Packet', sort: 'code', cell: (p) => <NameLink to={`/packets/${p.id}`}><Code>{p.code}</Code></NameLink> },
            { header: 'Component', cell: (p) => p.component.name },
            { header: 'Available', sort: 'availableQty', right: true, cell: (p) => <><span className="font-medium">{num(p.availableQty)}</span><span className="text-muted-foreground"> / {num(p.totalQty)}</span></> },
            { header: 'Status', cell: (p) => <Status value={packetStatus[p.status]} /> },
            { header: 'Box', cell: (p) => p.storageBox?.code ?? '–' },
            { header: 'Registered', sort: 'createdAt', cell: (p) => formatDate(p.createdAt), desktopOnly: true },
          ]} />
        <Pager total={q.data?.total} />
      </Panel>
      {get('new') && me.canAddInventory && <NewPacketDialog onClose={() => set({ new: null })} />}
    </>
  );
}
