import { useQuery } from '@tanstack/react-query';
import { Ban, Download, MapPin, PackageMinus, PackagePlus, PackageX, Printer, SlidersHorizontal, Trash2, TriangleAlert, Wrench, type LucideIcon } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { NameLink, TxnTable } from '@/components/records';
import { Code, DataTable, Empty, Facts, Field, Figures, FormDialog, Loaded, PageHeader, Pager, Panel, Status, TextField } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDateTime, formatDate, formatDay, issueStatus, num, packetStatus } from '@/lib/format';
import { useAction, useList, useListParams } from '@/lib/hooks';
import type { PacketDetail, Txn } from '@/lib/types';
import { BoxChoice, downloadLabels, printLabels } from './packets';

function Qr({ value, code }: { value: string; code: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => { void QRCode.toDataURL(value, { errorCorrectionLevel: 'M', margin: 2, width: 480 }).then(setSrc); }, [value]);
  return src ? <div className="relative mx-auto w-full max-w-52 overflow-hidden"><img src={src} alt={`QR code for ${code}`} className="qr-on w-full" /><span className="qr-sweep absolute inset-x-0 h-0.5 bg-brand-red opacity-0" aria-hidden /></div> : <div className="mx-auto aspect-square w-full max-w-52" />;
}

type Change = 'correct' | 'damage' | 'loss' | 'consume' | 'repaired' | 'recovered' | 'edit' | 'delete';

function ChangeDialog({ packet: p, kind, onClose }: { packet: PacketDetail; kind: Change; onClose: () => void }) {
  const admin = useMe().role === 'SUPER_ADMIN';
  const navigate = useNavigate();
  const unit = p.component.unit;
  const [qty, setQty] = useState(kind === 'correct' ? String(p.availableQty) : '1');
  const [reason, setReason] = useState(kind === 'edit' ? (p.notes ?? '') : '');
  const [box, setBox] = useState(p.storageBoxId ?? '');
  const n = Number(qty);
  const delta = kind === 'correct' ? n - p.availableQty : n;
  const base = { reason, expectedVersion: p.version };

  const text: Record<Change, { title: string; about?: string; submit: string; max?: number; label?: string }> = {
    correct: { title: 'Update quantity', submit: admin ? 'Update quantity' : 'Request update', label: `Counted in the packet now (${unit})`, about: `The record says ${num(p.availableQty)} ${unit} are in the packet.${admin ? '' : ' The Super Admin approves the change before it counts.'}` },
    damage: { title: 'Mark damaged', submit: 'Mark damaged', max: p.availableQty, label: `Damaged (${unit})`, about: 'For stock that is in the lab. If a student has it, record a return instead.' },
    loss: { title: 'Mark lost', submit: 'Mark lost', max: p.availableQty, label: `Missing (${unit})`, about: 'For stock that should be in the lab. If a student has it, record a return instead.' },
    consume: { title: 'Use in the lab', submit: 'Record use', max: p.availableQty, label: `Used (${unit})`, about: 'For components used up by the lab itself, not by a student project.' },
    repaired: { title: 'Return repaired stock', submit: admin ? 'Make available' : 'Request approval', max: p.damagedQty, label: `Repaired (${unit})` },
    recovered: { title: 'Return found stock', submit: admin ? 'Make available' : 'Request approval', max: p.lostQty, label: `Found (${unit})` },
    edit: { title: 'Edit packet', submit: 'Save' },
    delete: { title: `Delete ${p.code}?`, submit: 'Delete packet', about: 'Use this only for a packet registered by mistake. Its label stops working. The deletion stays in the transaction record.' },
  };
  const t = text[kind];
  const post = (): Promise<unknown> => {
    switch (kind) {
      case 'damage': case 'loss': case 'consume':
        return api.post(`/packets/${p.id}/write-off`, { type: kind.toUpperCase(), quantity: n, ...base });
      case 'correct': case 'repaired': case 'recovered':
        return api.post(`/packets/${p.id}/adjustments`, { kind: kind === 'correct' ? 'CORRECTION' : kind.toUpperCase(), delta, ...base });
      case 'edit': return api.patch(`/packets/${p.id}`, { storageBoxId: box, notes: reason });
      case 'delete': return api.del(`/packets/${p.id}`, { reason });
    }
  };
  const needsApproval = !admin && ['correct', 'repaired', 'recovered'].includes(kind);
  const save = useAction(post, {
    success: needsApproval ? 'Sent to the Super Admin for approval' : kind === 'delete' ? `${p.code} deleted` : 'Saved',
    onSuccess: () => (kind === 'delete' ? navigate('/packets', { replace: true }) : onClose()),
  });
  const badQty = !!t.label && (!Number.isInteger(n) || qty === '' || (kind === 'correct' ? n < 0 || delta === 0 : n < 1 || n > t.max!));
  return (
    <FormDialog open onOpenChange={onClose} title={t.title} description={t.about} submit={t.submit} busy={save.isPending} disabled={badQty || (kind !== 'edit' && reason.trim().length < 3)} onSubmit={() => save.mutate()}>
      {t.label && <TextField label={t.label} type="number" inputMode="numeric" min={kind === 'correct' ? 0 : 1} max={t.max} value={qty} onFocus={(e) => e.target.select()} onChange={(e) => setQty(e.target.value)}
        hint={kind === 'correct' ? (delta && !badQty ? `${delta > 0 ? 'Adds' : 'Removes'} ${num(Math.abs(delta))}` : undefined) : `Up to ${num(t.max!)}`} />}
      {kind === 'edit' && <Field label="Storage box">{(id) => <BoxChoice id={id} value={box} onChange={setBox} />}</Field>}
      <Field label={kind === 'edit' ? 'Notes' : 'Reason'}>{(id) => <Textarea id={id} rows={2} maxLength={500} required={kind !== 'edit'} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
    </FormDialog>
  );
}

function History({ packetId }: { packetId: string }) {
  const { page } = useListParams();
  const q = useList<Txn>('/transactions', { packetId, page });
  return <Panel title="Transaction history"><TxnTable query={q} hide={['Packet', 'Component']} /><Pager total={q.data?.total} /></Panel>;
}

export function PacketPage() {
  const { id } = useParams();
  const me = useMe();
  const [change, setChange] = useState<Change | null>(null);
  const q = useQuery({ queryKey: ['/packets', id], queryFn: () => api.get<PacketDetail>(`/packets/${id}`) });
  const act = (kind: Change, label: string, Icon: LucideIcon, show = true) =>
    show && <Button key={kind} size="lg" variant="outline" className="bg-card" onClick={() => setChange(kind)}><Icon />{label}</Button>;
  return (
    <Loaded query={q}>
      {(p) => {
        const held = p.issues.some((i) => i.outstandingQty > 0);
        const gone = !!p.voidedAt;
        const inLab = p.availableQty > 0;
        return (
          <>
            <PageHeader back="/packets" title={<Code>{p.code}</Code>} description={<><NameLink to={`/components/${p.component.id}`}>{p.component.name}</NameLink>, {p.component.category.name}</>}>
              <Status value={gone ? ['Deleted', 'neutral'] : packetStatus[p.status]} />
            </PageHeader>

            {!gone && (
              <div className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                {inLab && <Button size="lg" className={held ? '' : 'col-span-2'} asChild><Link to={`/issue?packet=${p.id}`}><PackageMinus />Issue</Link></Button>}
                {held && <Button size="lg" variant={inLab ? 'outline' : 'default'} className={inLab ? 'bg-card' : 'col-span-2'} asChild><Link to={`/returns?packet=${p.id}`}><PackagePlus />Return</Link></Button>}
                {act('correct', 'Update quantity', SlidersHorizontal)}
                {act('damage', 'Mark damaged', TriangleAlert, inLab)}
                {act('loss', 'Mark lost', PackageX, inLab)}
                {act('consume', 'Use in lab', Ban, inLab)}
                {act('repaired', 'Repaired', Wrench, p.damagedQty > 0)}
                {act('recovered', 'Found', MapPin, p.lostQty > 0)}
              </div>
            )}

            {p.adjustments.map((a) => (
              <p key={a.id} className="mb-5 border-l-[3px] border-amber-500 bg-card px-4 py-2.5 text-sm">
                Waiting for approval: {a.delta > 0 ? '+' : ''}{num(a.delta)} {p.component.unit}, requested by {a.requestedBy.fullName}. {a.reason}
              </p>
            ))}

            <div className="space-y-5">
              <Figures items={[
                ['Available now', num(p.availableQty)], ['Originally assigned', num(p.initialQty)], ['With students', num(p.issuedQty)],
                ['Consumed', num(p.consumedQty)], ['Damaged', num(p.damagedQty)], ['Lost', num(p.lostQty)],
              ]} />
              <div className="grid items-start gap-5 lg:grid-cols-[1fr_19rem]">
                <Panel title="Who has it">
                  <DataTable rows={p.issues} empty={<Empty icon={PackageMinus} title="Not issued yet" />} cols={[
                    { header: 'Student', cell: (i) => <><NameLink to={`/students/${i.student.id}`}>{i.student.name}</NameLink><Code className="block text-xs text-muted-foreground">{i.student.niatId}</Code></> },
                    { header: 'Project', cell: (i) => <Link className="underline-offset-4 hover:underline" to={`/projects/${i.project.id}`}>{i.project.name}</Link> },
                    { header: 'Pending', right: true, cell: (i) => <>{num(i.outstandingQty)}<span className="text-muted-foreground"> / {num(i.quantity)}</span></> },
                    { header: 'Issued on', cell: (i) => formatDate(i.issuedAt) },
                    { header: 'Returned on', cell: (i) => (i.returns[0] ? formatDate(i.returns[0].returnedAt) : i.dueDate ? `Due ${formatDay(i.dueDate)}` : '–') },
                    { header: 'Status', cell: (i) => <Status value={issueStatus(i)} /> },
                  ]} />
                </Panel>
                {!gone && (
                  <Panel title="Label" action={<div className="flex gap-1">
                    <Button size="icon" variant="ghost" aria-label="Print label" title="Print label" onClick={() => void printLabels([p.id])}><Printer /></Button>
                    <Button size="icon" variant="ghost" aria-label="Download label as PDF" title="Download PDF" onClick={() => void downloadLabels([p.id], `${p.code}.pdf`)}><Download /></Button>
                  </div>}>
                    <div className="bg-white p-4"><Qr value={p.qrUrl} code={p.code} /><p className="mt-1 text-center font-mono text-sm text-black">{p.code}</p></div>
                    <Facts items={[
                      ['Box', p.storageBox ? <>{p.storageBox.code}<span className="block text-xs text-muted-foreground">{p.storageBox.location}</span></> : null],
                      ['Registered', formatDateTime(p.createdAt)], ['Returned so far', num(p.returnedQty)], ['Notes', p.notes],
                    ]} />
                    {me.canAddInventory && (
                      <div className="flex gap-2 border-t p-3">
                        <Button variant="outline" className="flex-1" onClick={() => setChange('edit')}>Edit</Button>
                        {p.version === 1 && <Button variant="destructive" onClick={() => setChange('delete')}><Trash2 />Delete</Button>}
                      </div>
                    )}
                  </Panel>
                )}
              </div>
              <History packetId={p.id} />
            </div>
            {change && <ChangeDialog packet={p} kind={change} onClose={() => setChange(null)} />}
          </>
        );
      }}
    </Loaded>
  );
}
