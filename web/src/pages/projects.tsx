import { useQuery } from '@tanstack/react-query';
import { FolderKanban, ImageUp, MessageSquare, PackageMinus, Pencil, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { IssuesTable, NameLink, ReturnDialog, TxnTable } from '@/components/records';
import { Busy, Choice, Code, Confirm, DataTable, Empty, Facts, Field, Figures, FormDialog, Loaded, PageHeader, Pager, Panel, Picker, SearchBox, Status, TextField } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api, fileUrl, uploadImage } from '@/lib/api';
import { formatDate, formatDateTime, formatDay, localDay, num, projectStatus, yearName } from '@/lib/format';
import { useAction, useList, useListParams } from '@/lib/hooks';
import type { Issue, Project, ProjectDetail, ProjectStatus, Student, StudentRef, Txn } from '@/lib/types';

const STATUSES = Object.entries(projectStatus).map(([k, [l]]) => [k, l] as const);

function ProjectDialog({ project: p, onClose }: { project?: ProjectDetail; onClose: (id?: string) => void }) {
  const [f, setF] = useState({
    name: p?.name ?? '', description: p?.description ?? '', mentorName: p?.mentorName ?? '', startDate: p?.startDate.slice(0, 10) ?? localDay(),
    expectedEndDate: p?.expectedEndDate?.slice(0, 10) ?? '', status: p?.status ?? 'PROPOSED',
  });
  const [team, setTeam] = useState<(StudentRef & { isLead: boolean })[]>(p?.members.filter((m) => !m.leftAt).map((m) => ({ ...m.student, isLead: m.isLead })) ?? []);
  const on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const body = { ...f, members: team.map((t) => ({ studentId: t.id, isLead: t.isLead })) };
  const save = useAction(() => (p ? api.put<{ id: string }>(`/projects/${p.id}`, { ...body, updatedAt: p.updatedAt }) : api.post<{ id: string }>('/projects', body)),
    { success: p ? 'Project saved' : 'Project registered', onSuccess: (r) => onClose(r.id) });
  return (
    <FormDialog wide open onOpenChange={() => onClose()} title={p ? 'Edit project' : 'Register project'} submit={p ? 'Save' : 'Register project'} busy={save.isPending} disabled={!team.length} onSubmit={() => save.mutate()}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Project name" className="sm:col-span-2" required minLength={2} maxLength={150} placeholder="Smart Irrigation System" {...on('name')} />
        <Field label="Description" className="sm:col-span-2">{(id) => <Textarea id={id} rows={3} maxLength={5000} {...on('description')} />}</Field>
        <div className="space-y-2 sm:col-span-2">
          <Field label="Team">{(id) => (
            <Picker<Student> id={id} path="/students" value={null} placeholder="Add a student by NIAT ID or name" label={(s) => s.name} detail={(s) => `${s.niatId}, ${yearName(s.year)}`}
              onChange={(s) => s && !team.some((t) => t.id === s.id) && setTeam([...team, { id: s.id, name: s.name, niatId: s.niatId, isLead: !team.length }])} />
          )}</Field>
          {team.length > 0 && (
            <ul className="divide-y rounded-md border">
              {team.map((t) => (
                <li key={t.id} className="flex items-center gap-3 px-3 py-1 text-sm">
                  <span className="min-w-0 flex-1">{t.name} <Code className="text-muted-foreground">{t.niatId}</Code></span>
                  <label className="flex items-center gap-1.5"><input type="radio" name="lead" className="size-4 accent-brand-red" checked={t.isLead} onChange={() => setTeam(team.map((x) => ({ ...x, isLead: x.id === t.id })))} />Lead</label>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${t.name}`} onClick={() => setTeam(team.filter((x) => x.id !== t.id))}><X /></Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <TextField label="Mentor" maxLength={120} {...on('mentorName')} />
        <Field label="Status">{(id) => <Choice id={id} value={f.status} onChange={(v) => setF({ ...f, status: v as ProjectStatus })} options={STATUSES} />}</Field>
        <TextField label="Start date" type="date" required {...on('startDate')} />
        <TextField label="Expected completion" type="date" min={f.startDate} {...on('expectedEndDate')} />
      </div>
    </FormDialog>
  );
}

export function Projects() {
  const navigate = useNavigate();
  const { get, set, page } = useListParams();
  const q = useList<Project>('/projects', { search: get('search'), status: get('status'), holding: get('holding') || undefined, page });
  return (
    <>
      <PageHeader title="Projects"><Button onClick={() => set({ new: 1 })}><Plus />Register project</Button></PageHeader>
      <Panel>
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchBox placeholder="Project, student, NIAT ID or mentor" />
          <Choice className="w-full sm:w-40" label="Status" all="Any status" value={get('status')} onChange={(v) => set({ status: v })} options={STATUSES} />
          <Choice className="w-full sm:w-52" label="Components" all="With or without stock" value={get('holding')} onChange={(v) => set({ holding: v })} options={[['true', 'Holding components']]} />
        </div>
        <DataTable<Project> query={q} onRow={(p) => navigate(`/projects/${p.id}`)}
          empty={get('search') || get('status') || get('holding') ? <Empty icon={FolderKanban} title="No projects match" /> : <Empty icon={FolderKanban} title="No projects yet">Components are always issued to a project, so register one first.</Empty>}
          cols={[
            { header: 'Project', cell: (p) => <><NameLink to={`/projects/${p.id}`}>{p.name}</NameLink><Code className="block text-xs font-normal text-muted-foreground">{p.code}</Code></> },
            { header: 'Team', cell: (p) => p.members.map((m) => m.student.name).join(', ') || '–' },
            { header: 'Mentor', cell: (p) => p.mentorName ?? '–' },
            { header: 'Expected by', cell: (p) => formatDay(p.expectedEndDate) },
            { header: 'Holding', right: true, cell: (p) => (p.holding ? <span className="font-semibold">{num(p.holding)}</span> : '0') },
            { header: 'Status', cell: (p) => <Status value={projectStatus[p.status]} /> },
          ]} />
        <Pager total={q.data?.total} />
      </Panel>
      {get('new') && <ProjectDialog onClose={(id) => (id ? navigate(`/projects/${id}`, { replace: true }) : set({ new: null }))} />}
    </>
  );
}

/** One row per component: the totals a mentor asks for. */
function Usage({ issues }: { issues: Issue[] }) {
  const by = new Map<string, { id: string; name: string; unit: string; packets: Set<string>; q: number[] }>();
  for (const i of issues) {
    const row = by.get(i.component.id) ?? { id: i.component.id, name: i.component.name, unit: i.component.unit, packets: new Set<string>(), q: [0, 0, 0, 0, 0, 0] };
    row.packets.add(i.packet.code);
    [i.quantity, i.returnedQty, i.consumedQty, i.damagedQty, i.lostQty, i.outstandingQty].forEach((v, k) => { row.q[k]! += v; });
    by.set(i.component.id, row);
  }
  const heads = ['Issued', 'Returned', 'Consumed', 'Damaged', 'Lost', 'Pending'];
  return (
    <DataTable rows={[...by.values()]} empty={<Empty icon={PackageMinus} title="No components issued to this project yet" />} cols={[
      { header: 'Component', cell: (r) => <NameLink to={`/components/${r.id}`}>{r.name}</NameLink> },
      { header: 'Packets', cell: (r) => <Code className="text-xs whitespace-normal">{[...r.packets].join(', ')}</Code> },
      ...heads.map((header, k) => ({ header, right: true, cell: (r: { q: number[] }) => <span className={k === 5 && r.q[k] ? 'font-semibold' : ''}>{num(r.q[k]!)}</span> })),
    ]} />
  );
}

function Notes({ p }: { p: ProjectDetail }) {
  const [body, setBody] = useState('');
  const post = useAction(() => api.post(`/projects/${p.id}/updates`, { body }), { onSuccess: () => setBody('') });
  return (
    <Panel title="Notes and updates">
      <form className="space-y-2 border-b p-4" onSubmit={(e) => { e.preventDefault(); post.mutate(); }}>
        <Textarea aria-label="New update" placeholder="Write an update" rows={2} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
        <Busy busy={post.isPending} disabled={!body.trim()}>Add update</Busy>
      </form>
      {p.updates.length ? (
        <ul className="divide-y">
          {p.updates.map((u) => <li key={u.id} className="px-4 py-3 text-sm"><p className="whitespace-pre-wrap">{u.body}</p><p className="mt-1 text-xs text-muted-foreground">{u.author.fullName}, {formatDateTime(u.createdAt)}</p></li>)}
        </ul>
      ) : <Empty icon={MessageSquare} title="No updates yet" />}
    </Panel>
  );
}

function Images({ p }: { p: ProjectDetail }) {
  const [removing, setRemoving] = useState<string | null>(null);
  const add = useAction(async (files: File[]) => { for (const f of files) await api.post(`/projects/${p.id}/images`, { fileId: await uploadImage(f) }); }, { success: 'Photo added' });
  const remove = useAction(() => api.del(`/projects/${p.id}/images/${removing}`), { success: 'Photo deleted', onSuccess: () => setRemoving(null) });
  return (
    <Panel title="Photos" action={<Button size="sm" variant="outline" asChild><label className="cursor-pointer"><ImageUp />{add.isPending ? 'Uploading…' : 'Add photos'}
      <input type="file" accept="image/*" multiple className="sr-only" disabled={add.isPending} onChange={(e) => { const f = [...(e.target.files ?? [])]; if (f.length) add.mutate(f); e.target.value = ''; }} /></label></Button>}>
      {p.images.length ? (
        <ul className="grid grid-cols-2 gap-2 p-3">
          {p.images.map((im, i) => (
            <li key={im.id} className="relative">
              <a href={fileUrl(im.fileId)} target="_blank" rel="noreferrer"><img src={fileUrl(im.fileId)} alt={`${p.name}, photo ${i + 1}`} loading="lazy" className="aspect-square w-full rounded object-cover" /></a>
              <Button size="icon" variant="secondary" className="absolute top-1 right-1" aria-label="Delete photo" onClick={() => setRemoving(im.id)}><X /></Button>
            </li>
          ))}
        </ul>
      ) : <Empty icon={ImageUp} title="No photos yet" />}
      <Confirm open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title="Delete this photo?" action="Delete" destructive busy={remove.isPending} onConfirm={() => remove.mutate()}>It cannot be recovered.</Confirm>
    </Panel>
  );
}

export function ProjectPage() {
  const { id } = useParams();
  const { page } = useListParams();
  const [editing, setEditing] = useState(false);
  const [issue, setIssue] = useState<Issue | null>(null);
  const q = useQuery({ queryKey: ['/projects', id], queryFn: () => api.get<ProjectDetail>(`/projects/${id}`) });
  const txns = useList<Txn>('/transactions', { projectId: id, page });
  const status = useAction((s: string) => api.patch(`/projects/${id}/status`, { status: s }), { success: 'Status updated' });
  return (
    <Loaded query={q}>
      {(p) => {
        const sum = (k: 'quantity' | 'returnedQty' | 'consumedQty' | 'damagedQty' | 'lostQty' | 'outstandingQty') => num(p.issues.reduce((n, i) => n + i[k], 0));
        const now = p.members.filter((m) => !m.leftAt);
        const past = p.members.filter((m) => m.leftAt);
        return (
          <>
            <PageHeader back="/projects" title={p.name} description={<Code>{p.code}</Code>}>
              <Choice className="w-40 bg-card" label="Project status" value={p.status} onChange={(v) => status.mutate(v)} options={STATUSES} />
              <Button variant="outline" className="bg-card" onClick={() => setEditing(true)}><Pencil />Edit</Button>
            </PageHeader>
            <div className="space-y-5">
              <Figures items={[['Pending', sum('outstandingQty')], ['Issued', sum('quantity')], ['Returned', sum('returnedQty')], ['Consumed', sum('consumedQty')], ['Damaged', sum('damagedQty')], ['Lost', sum('lostQty')]]} />
              <Panel title="Components used"><Usage issues={p.issues} /></Panel>
              <Panel title="Every issue"><IssuesTable rows={p.issues} hide={['project']} onReturn={setIssue} empty={<Empty icon={PackageMinus} title="Nothing issued yet" />} /></Panel>
              <div className="grid items-start gap-5 lg:grid-cols-[1fr_19rem]">
                <div className="min-w-0 space-y-5"><Panel title="Timeline"><TxnTable query={txns} hide={['Project']} /><Pager total={txns.data?.total} /></Panel><Notes p={p} /></div>
                <div className="min-w-0 space-y-5">
                  <Panel title="Details">
                    {p.description && <p className="border-b px-4 py-3 text-sm whitespace-pre-wrap">{p.description}</p>}
                    <Facts items={[
                      ['Mentor', p.mentorName], ['Started', formatDay(p.startDate)], ['Expected by', formatDay(p.expectedEndDate)],
                      ...(p.completedAt ? [['Completed', formatDate(p.completedAt)] as [string, string]] : []), ['Registered by', p.createdBy.fullName],
                    ]} />
                  </Panel>
                  <Panel title={`Team (${now.length})`}>
                    <ul className="divide-y">
                      {[...now, ...past].map((m) => (
                        <li key={m.student.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                          <div><NameLink to={`/students/${m.student.id}`}>{m.student.name}</NameLink><Code className="block text-xs text-muted-foreground">{m.student.niatId}</Code></div>
                          <span className="text-xs text-muted-foreground">{m.leftAt ? 'Left' : m.isLead ? 'Lead' : ''}</span>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                  <Images p={p} />
                </div>
              </div>
            </div>
            {editing && <ProjectDialog project={p} onClose={() => setEditing(false)} />}
            {issue && <ReturnDialog issue={issue} onClose={() => setIssue(null)} />}
          </>
        );
      }}
    </Loaded>
  );
}
