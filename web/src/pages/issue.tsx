import { useQuery } from '@tanstack/react-query';
import { PackageMinus } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Handover } from '@/components/iot';
import { NameLink } from '@/components/records';
import { Scanner } from '@/components/scanner';
import { Busy, Code, Confirm, Empty, Facts, Field, Loaded, PageHeader, Panel, Picker, Status, TextField } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDateTime, formatDay, inDays, localDay, num, packetStatus, projectStatus } from '@/lib/format';
import { useAction, useList } from '@/lib/hooks';
import type { PacketDetail, Project, Student } from '@/lib/types';
import { cn } from '@/lib/utils';

const ISSUABLE = ['APPROVED', 'IN_PROGRESS', 'TESTING'];

function Receipt({ lines, to, onNext, onSame }: { to: string; lines: [string, ReactNode][]; onNext: () => void; onSame: () => void }) {
  return (
    <div className="mx-auto max-w-md">
      <Panel>
        <Handover to={to} /><h1 className="border-b px-4 py-4 text-lg font-semibold">Components issued</h1>
        <Facts items={lines} />
        <div className="flex flex-col gap-2 border-t p-4 sm:flex-row">
          <Button size="lg" className="flex-1" onClick={onSame}>Issue more to this student</Button>
          <Button size="lg" variant="outline" className="flex-1" onClick={onNext}>New student</Button>
        </div>
      </Panel>
    </div>
  );
}

export function IssuePage() {
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const packetId = params.get('packet');
  // Coming from a student's profile, that student is already chosen.
  const preset = (useLocation().state as { student?: Student } | null)?.student;
  const [student, setStudent] = useState<Student | null>(preset ?? null);
  const [projectId, setProjectId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [due, setDue] = useState(inDays(14));
  const [notes, setNotes] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [receipt, setReceipt] = useState<[string, ReactNode][] | null>(null);
  // Kept until an issue succeeds, so retrying after a dropped connection cannot issue twice.
  const key = useRef(crypto.randomUUID());

  const packet = useQuery({ queryKey: ['/packets', packetId], queryFn: () => api.get<PacketDetail>(`/packets/${packetId}`), enabled: !!packetId });
  const projects = useList<Project>('/projects', { studentId: student?.id, pageSize: 100 }, !!student);
  const open = projects.data?.items.filter((p) => ISSUABLE.includes(p.status)) ?? [];
  const project = open.find((p) => p.id === projectId) ?? (open.length === 1 ? open[0] : undefined);

  const issue = useAction(
    () => api.post<{ code: string; issuedAt: string }>('/issues', { clientRequestId: key.current, packetId, studentId: student!.id, projectId: project!.id, quantity: Number(quantity), dueDate: due, notes }),
    {
      onSuccess: (r) => {
        const p = packet.data!;
        setReceipt([
          ['Issue ID', <Code>{r.code}</Code>], ['Component', p.component.name], ['Packet', <Code>{p.code}</Code>], ['Quantity', quantity],
          ['Student', <>{student!.name} <Code className="text-muted-foreground">{student!.niatId}</Code></>], ['Project', project!.name], ['Issued', formatDateTime(r.issuedAt)], ['Issued by', me.fullName], ['Due back', due ? formatDay(due) : 'No date set'],
        ]);
        key.current = crypto.randomUUID();
        setConfirming(false);
      },
    },
  );
  const reset = (keepStudent: boolean) => {
    if (!keepStudent) { setStudent(null); setProjectId(''); }
    setQuantity('1');
    setNotes('');
    setReceipt(null);
    setParams({});
  };

  if (receipt) return <Receipt lines={receipt} to={student?.name ?? ''} onSame={() => reset(true)} onNext={() => reset(false)} />;
  if (!packetId)
    return (
      <>
        <PageHeader title="Issue components" description={student ? <>Scan the next packet for {student.name}</> : 'Scan the packet you are taking components from'} />
        <Scanner onFound={(p) => setParams({ packet: p.id })} />
      </>
    );

  return (
    <Loaded query={packet}>
      {(p) => {
        const n = Number(quantity);
        const badQty = !Number.isInteger(n) || n < 1 || n > p.availableQty;
        if (!p.availableQty)
          return <Empty icon={PackageMinus} title={`${p.code} is empty`} action={<Button onClick={() => setParams({})}>Scan another packet</Button>}>
            {p.issuedQty ? `${num(p.issuedQty)} ${p.component.unit} are with students.` : 'There is nothing left to issue.'}
          </Empty>;
        return (
          <div className="mx-auto max-w-2xl">
            <PageHeader title="Issue components" />
            <Panel className="mb-5">
              <div className="flex items-start justify-between gap-4 p-4">
                <div className="min-w-0">
                  <p className="font-medium">{p.component.name}</p>
                  <p className="text-sm"><NameLink to={`/packets/${p.id}`}><Code>{p.code}</Code></NameLink>{p.storageBox && <span className="text-muted-foreground">, box {p.storageBox.code}</span>}</p>
                  <div className="mt-1"><Status value={packetStatus[p.status]} /></div>
                </div>
                <div className="shrink-0 text-right"><p className="text-3xl font-semibold">{num(p.availableQty)}</p><p className="text-xs text-muted-foreground">of {num(p.totalQty)} available</p></div>
              </div>
              <div className="border-t px-4 py-2"><Button variant="link" className="px-0" onClick={() => setParams({})}>Scan a different packet</Button></div>
            </Panel>

            <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); setConfirming(true); }}>
              <Field label="Student">{(id) => (
                <Picker<Student> id={id} path="/students" value={student} onChange={(s) => { setStudent(s); setProjectId(''); }} placeholder="Search by NIAT ID or name" label={(s) => `${s.name}, ${s.niatId}`}
                  detail={(s) => `${s.niatId}, ${s.department}, year ${s.year}${s.holding ? `, holding ${s.holding}` : ''}`} />
              )}</Field>

              {student && (
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-sm font-medium">Project</legend>
                  {projects.isPending ? <p className="text-sm text-muted-foreground">Loading projects…</p> : projects.error ? <p className="text-sm text-destructive">{projects.error.message}</p>
                    : open.length ? open.map((pr) => (
                      <label key={pr.id} className={cn('flex cursor-pointer items-center gap-3 rounded-md border bg-card p-3 text-sm', project?.id === pr.id && 'border-ring')}>
                        <input type="radio" name="project" className="size-4 accent-brand-red" checked={project?.id === pr.id} onChange={() => setProjectId(pr.id)} />
                        <span className="min-w-0 flex-1"><span className="block font-medium">{pr.name}</span><Code className="text-xs text-muted-foreground">{pr.code}</Code></span>
                        <Status value={projectStatus[pr.status]} />
                      </label>
                    )) : (
                      <p className="border-l-[3px] border-amber-500 bg-card px-4 py-3 text-sm">
                        {student.name} has no approved or running project. {projects.data?.items.length ? <>Change the status of an existing one in <Link className="underline" to={`/students/${student.id}`}>their profile</Link>.</> : <Link className="underline" to="/projects?new=1">Register a project</Link>}
                      </p>
                    )}
                </fieldset>
              )}

              <div className="grid gap-5 sm:grid-cols-2">
                <Field label={`Quantity (${p.component.unit})`} hint={badQty ? <span className="text-destructive">Enter 1 to {num(p.availableQty)}</span> : `Leaves ${num(p.availableQty - n)} in the packet`}>{(id) => (
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="icon" className="bg-card" aria-label="One less" disabled={n <= 1} onClick={() => setQuantity(String(Math.max(1, n - 1)))}>−</Button>
                    <input id={id} data-slot="input" className="h-8 w-full min-w-0 rounded-lg border border-input bg-card text-center text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50" type="number" inputMode="numeric" min={1} max={p.availableQty} required value={quantity} onFocus={(e) => e.target.select()} onChange={(e) => setQuantity(e.target.value)} />
                    <Button type="button" variant="outline" size="icon" className="bg-card" aria-label="One more" disabled={n >= p.availableQty} onClick={() => setQuantity(String(Math.min(p.availableQty, n + 1)))}>+</Button>
                    <Button type="button" variant="outline" className="bg-card" onClick={() => setQuantity(String(p.availableQty))}>All</Button>
                  </div>
                )}</Field>
                <TextField label="Return by" type="date" min={localDay()} value={due} onChange={(e) => setDue(e.target.value)} />
              </div>
              <Field label="Notes (optional)">{(id) => <Textarea id={id} rows={2} maxLength={500} className="bg-card" value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
              <p className="text-sm text-muted-foreground">Issued by {me.fullName}. The date and time are recorded automatically.</p>
              <Busy busy={false} size="lg" className="w-full" disabled={!student || !project || badQty}>Review and issue</Busy>
            </form>
            <Confirm open={confirming} onOpenChange={setConfirming} title={`Issue ${quantity} × ${p.component.name}?`} action="Issue" busy={issue.isPending} onConfirm={() => issue.mutate()}>
              From <Code>{p.code}</Code> to {student?.name} ({student?.niatId}) for {project?.name}{due ? `, due back ${formatDay(due)}` : ''}.
            </Confirm>
          </div>
        );
      }}
    </Loaded>
  );
}
