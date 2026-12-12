import { useQuery } from '@tanstack/react-query';
import { Archive, Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Code, Confirm, DataTable, Empty, FormDialog, PageHeader, Panel, TextField } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { num } from '@/lib/format';
import { useAction } from '@/lib/hooks';
import type { Box, Category } from '@/lib/types';
import { useBoxes } from './packets';

type Kind = 'boxes' | 'categories';
type Editing = { kind: Kind; item?: Box | Category };

function EditDialog({ kind, item, onClose }: Editing & { onClose: () => void }) {
  const box = kind === 'boxes';
  const from = item as Partial<Box> | undefined;
  const [f, setF] = useState({ code: from?.code ?? '', name: from?.name ?? '', location: from?.location ?? '', description: from?.description ?? '' });
  const on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const body = box ? f : { name: f.name, description: f.description };
  const save = useAction(() => (item ? api.put(`/${kind}/${item.id}`, body) : api.post(`/${kind}`, body)), { success: 'Saved', onSuccess: onClose });
  const what = box ? 'storage box' : 'category';
  return (
    <FormDialog open onOpenChange={onClose} title={`${item ? 'Edit' : 'Add'} ${what}`} submit="Save" busy={save.isPending} onSubmit={() => save.mutate()}>
      {box && <TextField label="Box ID" required maxLength={20} placeholder="A1" hint="Printed on packet labels" {...on('code')} />}
      <TextField label="Name" required maxLength={60} {...on('name')} />
      {box && <TextField label="Location" required maxLength={120} placeholder="Rack A, shelf 1" {...on('location')} />}
      <TextField label="Description (optional)" maxLength={300} {...on('description')} />
    </FormDialog>
  );
}

export function Storage() {
  const can = useMe().canAddInventory;
  const boxes = useBoxes();
  const cats = useQuery({ queryKey: ['/categories'], queryFn: () => api.get<Category[]>('/categories') });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<{ kind: Kind; id: string; name: string } | null>(null);
  const remove = useAction(() => api.del(`/${removing!.kind}/${removing!.id}`), { success: 'Deleted', onSuccess: () => setRemoving(null) });
  const asPage = <T,>(q: { data?: T[]; error: Error | null; isPending: boolean; refetch: () => unknown }) => ({ ...q, data: q.data && { items: q.data, total: q.data.length } });
  const tools = (kind: Kind, item: Box | Category) => (
    <span className="inline-flex gap-1">
      <Button size="icon" variant="ghost" aria-label={`Edit ${item.name}`} onClick={() => setEditing({ kind, item })}><Pencil /></Button>
      <Button size="icon" variant="ghost" aria-label={`Delete ${item.name}`} onClick={() => setRemoving({ kind, id: item.id, name: item.name })}><Trash2 /></Button>
    </span>
  );
  const add = (kind: Kind, label: string) => can && <Button size="sm" variant="outline" onClick={() => setEditing({ kind })}><Plus />{label}</Button>;
  return (
    <>
      <PageHeader title="Boxes and categories" />
      <div className="space-y-5">
        <Panel title="Storage boxes" action={add('boxes', 'Add box')}>
          <DataTable<Box> query={asPage(boxes)} empty={<Empty icon={Archive} title="No storage boxes yet">Add the boxes and drawers where packets are kept.</Empty>} cols={[
            { header: 'Box', cell: (b) => <><Link to={`/packets?box=${b.id}`} className="underline-offset-4 hover:underline"><Code>{b.code}</Code></Link> {b.name}</> },
            { header: 'Location', cell: (b) => b.location },
            { header: 'Packets', right: true, cell: (b) => num(b.packetCount) },
            { header: 'Available components', right: true, cell: (b) => num(b.availableQty) },
            ...(can ? [{ header: '', right: true, cell: (b: Box) => tools('boxes', b) }] : []),
          ]} />
        </Panel>
        <Panel title="Component categories" action={add('categories', 'Add category')}>
          <DataTable<Category> query={asPage(cats)} empty={<Empty icon={Tags} title="No categories yet" />} cols={[
            { header: 'Category', cell: (c) => <Link to={`/components?category=${c.id}`} className="underline-offset-4 hover:underline">{c.name}</Link> },
            { header: 'Components', right: true, cell: (c) => num(c._count.components) },
            ...(can ? [{ header: '', right: true, cell: (c: Category) => tools('categories', c) }] : []),
          ]} />
        </Panel>
      </div>
      {editing && <EditDialog {...editing} onClose={() => setEditing(null)} />}
      <Confirm open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title={`Delete ${removing?.name}?`} action="Delete" destructive busy={remove.isPending} onConfirm={() => remove.mutate()}>
        This is only possible while nothing uses it.
      </Confirm>
    </>
  );
}
