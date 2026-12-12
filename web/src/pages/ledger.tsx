import { ClipboardCheck } from 'lucide-react';
import { useState } from 'react';
import { PacketLink, TxnTable } from '@/components/records';
import { Choice, DataTable, Empty, Field, FormDialog, PageHeader, Pager, Panel, SearchBox, Status } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDateTime, num, txnType, type Tone } from '@/lib/format';
import { useAction, useList, useListParams } from '@/lib/hooks';
import type { Adjustment, Txn } from '@/lib/types';

export function DateRange({ asOf }: { asOf?: boolean }) {
  const { get, set } = useListParams();
  const input = (key: string, label: string, limits: object) => (
    <label className="flex flex-1 items-center gap-2 text-sm whitespace-nowrap text-muted-foreground sm:flex-none">{label}<Input type="date" className="sm:w-38" value={get(key)} onChange={(e) => set({ [key]: e.target.value })} {...limits} /></label>
  );
  return <>{!asOf && input('from', 'From', { max: get('to') || undefined })}{input('to', asOf ? 'As of' : 'To', asOf ? {} : { min: get('from') || undefined })}</>;
}

export function Transactions() {
  const { get, set, page } = useListParams();
  const q = useList<Txn>('/transactions', { search: get('search'), type: get('type'), from: get('from'), to: get('to'), page });
  return (
    <>
      <PageHeader title="Transactions" description="The permanent record of every stock movement. Entries cannot be edited or deleted." />
      <Panel>
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchBox placeholder="Packet, component, student or project" />
          <Choice className="w-full sm:w-40" label="Type" all="All types" value={get('type')} onChange={(v) => set({ type: v })} options={Object.entries(txnType).map(([k, [l]]) => [k, l] as const)} />
          <DateRange />
        </div>
        <TxnTable query={q} />
        <Pager total={q.data?.total} />
      </Panel>
    </>
  );
}

const state: Record<Adjustment['status'], [string, Tone]> = { PENDING: ['Waiting', 'warn'], APPROVED: ['Approved', 'good'], REJECTED: ['Rejected', 'neutral'] };
const kinds: Record<Adjustment['kind'], string> = { CORRECTION: 'Quantity correction', REPAIRED: 'Repaired', RECOVERED: 'Found' };

function Review({ a, approve, onClose }: { a: Adjustment; approve: boolean; onClose: () => void }) {
  const [note, setNote] = useState('');
  const save = useAction(() => api.post(`/adjustments/${a.id}/review`, { approve, note }), { success: approve ? 'Approved. Stock is updated.' : 'Rejected', onSuccess: onClose });
  return (
    <FormDialog open onOpenChange={onClose} title={approve ? 'Approve this adjustment?' : 'Reject this adjustment?'} submit={approve ? 'Approve' : 'Reject'} busy={save.isPending} onSubmit={() => save.mutate()}
      description={<>{a.packet.code}, {a.packet.component.name}: {a.delta > 0 ? '+' : ''}{num(a.delta)} {a.packet.component.unit}.{approve && ` Available goes from ${num(a.packet.availableQty)} to ${num(a.packet.availableQty + a.delta)}.`}</>}>
      <Field label="Note (optional)">{(id) => <Textarea id={id} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
    </FormDialog>
  );
}

export function Adjustments() {
  const admin = useMe().role === 'SUPER_ADMIN';
  const { get, set, page } = useListParams();
  const [review, setReview] = useState<{ a: Adjustment; approve: boolean } | null>(null);
  const q = useList<Adjustment>('/adjustments', { status: get('status'), page });
  return (
    <>
      <PageHeader title="Adjustments" description={admin ? 'Corrections to the count, including requests from coordinators' : 'Corrections you request here are approved by the Super Admin'} />
      <Panel>
        <div className="border-b p-3"><Choice className="w-full sm:w-44" label="Status" all="Any status" value={get('status')} onChange={(v) => set({ status: v })} options={Object.entries(state).map(([k, [l]]) => [k, l] as const)} /></div>
        <DataTable<Adjustment> query={q} empty={<Empty icon={ClipboardCheck} title="No adjustments">To correct a count, open the packet and choose Update quantity.</Empty>} cols={[
          { header: 'Packet', cell: (a) => <><PacketLink p={a.packet} /><span className="block text-xs font-normal text-muted-foreground">{a.packet.component.name}</span></> },
          { header: 'Change', right: true, cell: (a) => <span className="font-medium">{a.delta > 0 ? '+' : ''}{num(a.delta)}</span> },
          { header: 'Kind', cell: (a) => kinds[a.kind] },
          { header: 'Reason', cell: (a) => <>{a.reason}{a.reviewNote && <span className="block text-xs text-muted-foreground">Reviewer: {a.reviewNote}</span>}</> },
          { header: 'Requested', cell: (a) => <>{a.requestedBy.fullName}<span className="block text-xs text-muted-foreground">{formatDateTime(a.createdAt)}</span></> },
          { header: 'Status', cell: (a) => <><Status value={state[a.status]} />{a.reviewedBy && <span className="block text-xs text-muted-foreground">{a.reviewedBy.fullName}</span>}</> },
          ...(admin ? [{ header: '', right: true, cell: (a: Adjustment) => a.status === 'PENDING' && (
            <span className="inline-flex gap-1"><Button size="sm" onClick={() => setReview({ a, approve: true })}>Approve</Button><Button size="sm" variant="outline" onClick={() => setReview({ a, approve: false })}>Reject</Button></span>
          ) }] : []),
        ]} />
        <Pager total={q.data?.total} />
      </Panel>
      {review && <Review {...review} onClose={() => setReview(null)} />}
    </>
  );
}
