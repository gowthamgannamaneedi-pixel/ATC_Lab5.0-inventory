import { useQuery } from '@tanstack/react-query';
import { Download, FileUp, FolderKanban, GraduationCap, KeyRound, PackageMinus, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { IssuesTable, NameLink, ReturnDialog } from '@/components/records';
import { Choice, Code, DataTable, Empty, Facts, Field, Figures, FormDialog, Loaded, PageHeader, Pager, Panel, SearchBox, Status, TextField } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { api, saveBlob } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { readStudentSheet, type SheetResult } from '@/lib/student-sheet';
import { num, projectStatus, yearName } from '@/lib/format';
import { useAction, useList, useListParams } from '@/lib/hooks';
import type { Issue, Student, StudentProfile } from '@/lib/types';

const YEARS = ['1', '2', '3', '4'].map((y) => [y, yearName(y)] as const);

function StudentDialog({ student: s, onClose }: { student?: StudentProfile; onClose: (id?: string) => void }) {
  const [f, setF] = useState({ niatId: s?.niatId ?? '', name: s?.name ?? '', email: s?.email ?? '', phone: s?.phone ?? '', department: s?.department ?? '', year: String(s?.year ?? 1) });
  const [isActive, setActive] = useState(s?.isActive ?? true);
  const on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const save = useAction(() => (s ? api.put<{ id: string }>(`/students/${s.id}`, { ...f, isActive }) : api.post<{ id: string }>('/students', f)), { success: s ? 'Student saved' : 'Student added', onSuccess: (r) => onClose(r.id) });
  return (
    <FormDialog open onOpenChange={() => onClose()} title={s ? 'Edit student' : 'Add student'} submit={s ? 'Save' : 'Add student'} busy={save.isPending} onSubmit={() => save.mutate()}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Name" required minLength={2} {...on('name')} />
        <TextField label="NIAT ID" required minLength={3} className="[&_input]:font-mono [&_input]:uppercase" {...on('niatId')} />
        <Field label="Year">{(id) => <Choice id={id} value={f.year} onChange={(v) => setF({ ...f, year: v })} options={YEARS} />}</Field>
        <TextField label="Department (optional)" maxLength={80} {...on('department')} />
        <TextField label="Email (optional)" type="email" required={s?.hasLogin} disabled={s?.hasLogin} hint={s?.hasLogin ? 'Used to sign in, so it cannot change here' : 'Only needed for a login'} {...on('email')} />
        <TextField label="Contact number (optional)" type="tel" maxLength={20} {...on('phone')} />
      </div>
      {s && <label className="flex items-center gap-3 text-sm"><Switch checked={isActive} onCheckedChange={setActive} />Active. Inactive students keep their history but cannot be issued components.</label>}
    </FormDialog>
  );
}

interface ImportResult { committed: boolean; valid: number; skipped: number; errors: { row: number; niatId: string; message: string }[] }

function ImportDialog({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState<SheetResult | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const send = (f: File, commit: boolean) => {
    const form = new FormData();
    form.append('file', f);
    return api.post<ImportResult>(`/students/import?commit=${commit}`, form);
  };
  const check = useAction(async (f: File) => {
    const read = /\.xlsx$/i.test(f.name) ? await readStudentSheet(f) : null;
    setSheet(read);
    return send(read?.file ?? f, false);
  }, { onSuccess: setPreview });
  const commit = useAction(() => send(sheet?.file ?? file!, true), { success: (r) => `${r.valid} students imported`, onSuccess: onClose });
  const template = () => saveBlob(new Blob(['niat_id,name,year\r\n'], { type: 'text/csv' }), 'students-template.csv');
  return (
    <FormDialog open onOpenChange={onClose} title="Import students" submit={preview?.valid ? `Import ${preview.valid}` : 'Import'} busy={commit.isPending || check.isPending} disabled={!preview?.valid} onSubmit={() => commit.mutate()}
      description="Choose your Excel sheet (.xlsx) or a CSV file. Only the NIAT ID, name and year are taken from an Excel sheet. Nothing is saved until you press Import.">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" asChild><label className="cursor-pointer"><FileUp />{file ? 'Choose another file' : 'Choose file'}
          <input type="file" accept=".xlsx,.csv,text/csv" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setPreview(null); setSheet(null); check.mutate(f); } e.target.value = ''; }} /></label></Button>
        <Button type="button" variant="ghost" onClick={template}><Download />Template</Button>
      </div>
      {file && <p className="truncate text-sm text-muted-foreground">{file.name}</p>}
      {check.isPending && <p className="text-sm" role="status">Reading the list…</p>}
      {check.error && <p className="text-sm text-destructive" role="alert">{check.error.message}</p>}
      {preview && (
        <div className="space-y-2 text-sm" role="status">
          <p>{num(preview.valid)} ready to import. {num(preview.skipped)} already registered, so they are skipped.{preview.errors.length > 0 && ` ${num(preview.errors.length)} have problems and will not be imported:`}</p>
          {preview.errors.length > 0 && (
            <ul className="max-h-48 divide-y overflow-y-auto rounded-md border">
              {preview.errors.map((e) => <li key={e.row} className="px-3 py-1.5">Row {e.row}{e.niatId && <>, <Code>{e.niatId}</Code></>}: {e.message}</li>)}
            </ul>
          )}
          {sheet && sheet.withoutId.length > 0 && (
            <details><summary className="cursor-pointer">{num(sheet.withoutId.length)} without a NIAT ID are left out</summary>
              <ul className="mt-1 max-h-40 divide-y overflow-y-auto rounded-md border">{sheet.withoutId.map((n) => <li key={n} className="px-3 py-1.5">{n}</li>)}</ul></details>
          )}
          {sheet && sheet.unnamed.length > 0 && <p>{num(sheet.unnamed.length)} without a name are left out: {sheet.unnamed.join(', ')}</p>}
        </div>
      )}
    </FormDialog>
  );
}

export function Students() {
  const admin = useMe().role === 'SUPER_ADMIN';
  const navigate = useNavigate();
  const { get, set, page } = useListParams();
  const [importing, setImporting] = useState(false);
  const show = get('show');
  const year = get('year');
  const q = useList<Student>('/students', { search: get('search'), page, active: show === 'inactive' ? 'false' : 'true', holding: show === 'holding' || undefined, year });
  return (
    <>
      <PageHeader title="Students">
        {admin && <><Button variant="outline" className="bg-card" onClick={() => setImporting(true)}><FileUp />Import list</Button><Button onClick={() => set({ new: 1 })}><Plus />Add student</Button></>}
      </PageHeader>
      <Panel>
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchBox placeholder="Name or NIAT ID" />
          <Choice className="w-full sm:w-40" label="Year" all="All years" value={year} onChange={(v) => set({ year: v })} options={YEARS} />
          <Choice className="w-full sm:w-52" label="Show" all="All active students" value={show} onChange={(v) => set({ show: v })} options={[['holding', 'Holding components'], ['inactive', 'Inactive']]} />
        </div>
        <DataTable<Student> query={q} onRow={(s) => navigate(`/students/${s.id}`)}
          empty={get('search') || show || year ? <Empty icon={GraduationCap} title="No students match" /> : <Empty icon={GraduationCap} title="No students yet">{admin ? 'Add them one at a time or import your Excel sheet.' : 'The Super Admin can add them.'}</Empty>}
          cols={[
            { header: 'Student', cell: (s) => <NameLink to={`/students/${s.id}`}>{s.name}</NameLink> },
            { header: 'NIAT ID', cell: (s) => <Code>{s.niatId}</Code> },
            { header: 'Year', cell: (s) => yearName(s.year) },
            { header: 'Pending', right: true, cell: (s) => (s.holding ? <span className="font-semibold">{num(s.holding)}</span> : '0') },
          ]} />
        <Pager total={q.data?.total} />
      </Panel>
      {get('new') && admin && <StudentDialog onClose={(id) => (id ? navigate(`/students/${id}`, { replace: true }) : set({ new: null }))} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </>
  );
}

function LoginDialog({ student, onClose }: { student: StudentProfile; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const save = useAction(() => api.post('/users', { role: 'STUDENT', studentId: student.id, password }), { success: 'Login created', onSuccess: onClose });
  return (
    <FormDialog open onOpenChange={onClose} title={`Create a login for ${student.name}`} submit="Create login" busy={save.isPending} disabled={!student.email || password.length < 10} onSubmit={() => save.mutate()}
      description={student.email ? <>They sign in with {student.email} and can see only their own projects and components. They can change this password after signing in.</> : 'Add an email address for this student first, with Edit. They sign in with it.'}>
      <TextField label="Temporary password" type="text" autoComplete="off" required minLength={10} hint="At least 10 characters" value={password} onChange={(e) => setPassword(e.target.value)} />
    </FormDialog>
  );
}

export function ProfileBody({ s, staff, onReturn }: { s: StudentProfile; staff: boolean; onReturn?: (i: Issue) => void }) {
  const open = s.issues.filter((i) => i.outstandingQty > 0);
  const closed = s.issues.filter((i) => !i.outstandingQty);
  const sum = (k: 'quantity' | 'returnedQty' | 'outstandingQty' | 'consumedQty') => num(s.issues.reduce((n, i) => n + i[k], 0));
  return (
    <div className="space-y-5">
      <Figures items={[['To return', sum('outstandingQty')], ['Overdue', num(open.filter((i) => i.overdue).length)], ['Issued, all time', sum('quantity')], ['Returned', sum('returnedQty')], ['Consumed', sum('consumedQty')]]} />
      <Panel title="Currently issued"><IssuesTable rows={open} hide={['student']} onReturn={onReturn} empty={<Empty icon={PackageMinus} title="Nothing to return" />} /></Panel>
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_19rem]">
        <Panel title="Projects">
          {s.projects.length ? (
            <ul className="divide-y">
              {s.projects.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    {staff ? <NameLink to={`/projects/${p.id}`}>{p.name}</NameLink> : <p className="font-medium">{p.name}</p>}
                    <p className="text-muted-foreground"><Code>{p.code}</Code>{p.mentorName && `, mentor ${p.mentorName}`}</p>
                    {!staff && p.members.length > 1 && <p className="text-muted-foreground">With {p.members.filter((m) => m.student.id !== s.id).map((m) => m.student.name).join(', ')}</p>}
                  </div>
                  <Status value={projectStatus[p.status]} />
                </li>
              ))}
            </ul>
          ) : <Empty icon={FolderKanban} title="Not on a project yet" />}
        </Panel>
        <Panel title="Profile">
          <Facts items={[['NIAT ID', <Code>{s.niatId}</Code>], ['Email', s.email], ['Contact', s.phone], ['Department', s.department], ['Year', yearName(s.year)], ...(staff ? [['Login', s.hasLogin ? 'Created' : 'None'] as [string, string]] : [])]} />
        </Panel>
      </div>
      <Panel title="Previous issues"><IssuesTable rows={closed} hide={['student']} empty={<Empty icon={PackageMinus} title="No previous issues" />} /></Panel>
    </div>
  );
}

export function StudentPage() {
  const { id } = useParams();
  const admin = useMe().role === 'SUPER_ADMIN';
  const [dialog, setDialog] = useState<'edit' | 'login' | null>(null);
  const [issue, setIssue] = useState<Issue | null>(null);
  const q = useQuery({ queryKey: ['/students', id], queryFn: () => api.get<StudentProfile>(`/students/${id}`) });
  return (
    <Loaded query={q}>
      {(s) => (
        <>
          <PageHeader back="/students" title={s.name} description={<><Code>{s.niatId}</Code>{!s.isActive && ', inactive'}</>}>
            {admin && !s.hasLogin && s.isActive && <Button variant="outline" className="bg-card" onClick={() => setDialog('login')}><KeyRound />Create login</Button>}
            {admin && <Button variant="outline" className="bg-card" onClick={() => setDialog('edit')}><Pencil />Edit</Button>}
            {s.isActive && <Button asChild><Link to="/issue" state={{ student: s }}><PackageMinus />Issue components</Link></Button>}
          </PageHeader>
          <ProfileBody s={s} staff onReturn={setIssue} />
          {dialog === 'edit' && <StudentDialog student={s} onClose={() => setDialog(null)} />}
          {dialog === 'login' && <LoginDialog student={s} onClose={() => setDialog(null)} />}
          {issue && <ReturnDialog issue={issue} onClose={() => setIssue(null)} />}
        </>
      )}
    </Loaded>
  );
}
