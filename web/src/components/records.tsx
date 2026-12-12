import { ArrowLeftRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Code, DataTable, Empty, Field, FormDialog, Status, TextField, type Col } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { formatDate, formatDateTime, formatDay, issueStatus, num, txnType } from '@/lib/format';
import { useAction } from '@/lib/hooks';
import type { Issue, Page, Txn } from '@/lib/types';

const link = 'underline-offset-4 hover:underline';
export const PacketLink = ({ p }: { p: { id: string; code: string } }) => <Link to={`/packets/${p.id}`} className={link}><Code>{p.code}</Code></Link>;
export const NameLink = ({ to, children }: { to: string; children: React.ReactNode }) => <Link to={to} className={`font-medium ${link}`}>{children}</Link>;

// --- Issues ----------------------------------------------------------------
type Query<T> = { data: Page<T> | undefined; error: Error | null; isPending: boolean; refetch: () => unknown };

/** "2 returned, 1 consumed": what happened to the units that are no longer outstanding. */
const outcome = (i: Pick<Issue, 'returnedQty' | 'consumedQty' | 'damagedQty' | 'lostQty'>) =>
  ([['returned', i.returnedQty], ['consumed', i.consumedQty], ['damaged', i.damagedQty], ['lost', i.lostQty]] as const)
    .filter(([, n]) => n > 0).map(([k, n]) => `${num(n)} ${k}`).join(', ') || '–';

export function IssuesTable({ query, rows, hide = [], empty, onReturn }: {
  query?: Query<Issue>; rows?: Issue[]; hide?: ('student' | 'project')[]; empty: React.ReactNode; onReturn?: (i: Issue) => void;
}) {
  const staffLinks = !!onReturn || !!query;
  const cols: Col<Issue>[] = [
    { header: 'Component', cell: (i) => <><span className="font-medium">{i.component.name}</span><span className="block text-xs font-normal text-muted-foreground">{staffLinks ? <PacketLink p={i.packet} /> : <Code>{i.packet.code}</Code>}</span></> },
    { header: 'Student', cell: (i) => <><Link to={`/students/${i.student.id}`} className={link}>{i.student.name}</Link><Code className="block text-xs text-muted-foreground">{i.student.niatId}</Code></> },
    { header: 'Project', cell: (i) => (staffLinks ? <Link to={`/projects/${i.project.id}`} className={link}>{i.project.name}</Link> : i.project.name) },
    { header: 'Outcome', cell: outcome },
    { header: 'Pending', right: true, cell: (i) => <span className={i.outstandingQty ? 'font-semibold' : 'text-muted-foreground'}>{num(i.outstandingQty)}<span className="font-normal text-muted-foreground"> of {num(i.quantity)}</span></span> },
    { header: 'Record', cell: (i) => <span className="text-xs leading-5 whitespace-nowrap text-muted-foreground"><Code>{i.code}</Code><br />Issued {formatDate(i.issuedAt)}{i.dueDate && <><br />Due {formatDay(i.dueDate)}</>}{i.returns[0] && <><br />Last return {formatDate(i.returns[0].returnedAt)}</>}</span> },
    { header: 'Status', cell: (i) => <Status value={issueStatus(i)} /> },
  ];
  const shown = cols.filter((c) => !hide.includes(c.header.toLowerCase() as 'student'));
  if (onReturn) shown.push({ header: '', right: true, cell: (i) => i.outstandingQty > 0 && <Button size="sm" variant="outline" onClick={() => onReturn(i)}>Record return</Button> });
  return <DataTable cols={shown} query={query} rows={rows} empty={empty} />;
}

export function ReturnDialog({ issue, onClose }: { issue: Issue; onClose: () => void }) {
  const [q, setQ] = useState({ returnedQty: String(issue.outstandingQty), consumedQty: '0', damagedQty: '0', lostQty: '0' });
  const [notes, setNotes] = useState('');
  // One key per dialog, so pressing the button again after a dropped connection cannot record it twice.
  const key = useRef(crypto.randomUUID());
  const values = Object.values(q).map((v) => Number(v || 0));
  const sum = values.reduce((a, b) => a + b, 0);
  const left = issue.outstandingQty - sum;
  const bad = values.some((v) => !Number.isInteger(v) || v < 0);
  const save = useAction(
    () => api.post('/returns', { clientRequestId: key.current, issueId: issue.id, ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, Number(v || 0)])), notes }),
    { success: left ? `Return recorded. ${left} still outstanding.` : 'Return recorded. Nothing is outstanding.', onSuccess: onClose },
  );
  const field = (k: keyof typeof q, label: string) => (
    <TextField label={label} type="number" inputMode="numeric" min={0} max={issue.outstandingQty} value={q[k]} onFocus={(e) => e.target.select()} onChange={(e) => setQ({ ...q, [k]: e.target.value })} />
  );
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title="Record return" submit="Record return" busy={save.isPending} disabled={sum < 1 || left < 0 || bad} onSubmit={() => save.mutate()}
      description={<>{issue.component.name}, <Code>{issue.packet.code}</Code>. {issue.student.name} has {num(issue.outstandingQty)} of {num(issue.quantity)} {issue.component.unit}.</>}>
      <div className="grid grid-cols-2 gap-3">
        {field('returnedQty', 'Returned, working')}{field('consumedQty', 'Consumed')}{field('damagedQty', 'Damaged')}{field('lostQty', 'Lost')}
      </div>
      <p className={`text-sm ${left < 0 || bad ? 'text-destructive' : 'text-muted-foreground'}`} role="status">
        {bad ? 'Use whole numbers.' : left < 0 ? `That is ${-left} more than ${issue.student.name} has.` : left > 0 ? `${left} will stay with ${issue.student.name}.` : 'This closes the issue.'}
      </p>
      <Field label="Notes (optional)">{(id) => <Textarea id={id} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
    </FormDialog>
  );
}

// --- Ledger ----------------------------------------------------------------
export function TxnTable({ query, hide = [] }: { query: Query<Txn>; hide?: ('Packet' | 'Component' | 'Project' | 'Student')[] }) {
  const navigate = useNavigate();
  const cols: Col<Txn>[] = [
    { header: 'Type', cell: (t) => <Status value={txnType[t.type]} /> },
    // With both on show they share a column, so the table fits a laptop without scrolling.
    { header: 'Component', cell: (t) => <>{t.component.name}{!hide.includes('Packet') && <span className="block text-xs text-muted-foreground"><PacketLink p={t.packet} /></span>}</> },
    ...(hide.includes('Component') ? [{ header: 'Packet', cell: (t: Txn) => <PacketLink p={t.packet} /> }] : []),
    { header: 'Quantity', right: true, cell: (t) => num(t.quantity) },
    { header: 'Change in lab', right: true, cell: (t) => (t.deltaAvailable > 0 ? '+' : '') + num(t.deltaAvailable) },
    { header: 'Left in packet', right: true, cell: (t) => num(t.availableAfter) },
    { header: 'Student', cell: (t) => t.student?.name ?? '–' },
    { header: 'Project', cell: (t) => t.project?.name ?? '–' },
    { header: 'Recorded', cell: (t) => <><span className="whitespace-nowrap">{formatDateTime(t.createdAt)}</span><span className="block text-xs text-muted-foreground"><Code>{t.code}</Code>, {t.performedBy.fullName}</span>{t.reason && <span className="block text-xs">{t.reason}</span>}</> },
  ];
  return <DataTable cols={cols.filter((c) => !hide.includes(c.header as 'Packet'))} query={query} onRow={hide.includes('Packet') ? undefined : (t) => navigate(`/packets/${t.packet.id}`)}
    empty={<Empty icon={ArrowLeftRight} title="No transactions match">Try a different search or date range.</Empty>} />;
}
