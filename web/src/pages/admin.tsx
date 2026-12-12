import { KeyRound, Plus, ScrollText, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { NameLink } from '@/components/records';
import { Choice, Code, Confirm, DataTable, Empty, Field, FormDialog, PageHeader, Pager, Panel, SearchBox, Status, TextField } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDateTime, roleName } from '@/lib/format';
import { useAction, useList, useListParams } from '@/lib/hooks';
import type { User } from '@/lib/types';

const STAFF = [['LAB_COORDINATOR', roleName.LAB_COORDINATOR], ['SUPER_ADMIN', roleName.SUPER_ADMIN]] as const;

function UserDialog({ user: u, onClose }: { user?: User; onClose: () => void }) {
  const me = useMe();
  const [f, setF] = useState({ fullName: u?.fullName ?? '', email: u?.email ?? '', role: u?.role ?? 'LAB_COORDINATOR', canAddInventory: u?.canAddInventory ?? false, password: '' });
  const student = u?.role === 'STUDENT';
  const save = useAction(() => (u
    ? api.patch(`/users/${u.id}`, { fullName: f.fullName, ...(!student && { role: f.role, canAddInventory: f.canAddInventory }) })
    : api.post('/users', f)), { success: u ? 'User saved' : 'User added', onSuccess: onClose });
  return (
    <FormDialog open onOpenChange={onClose} title={u ? 'Edit user' : 'Add coordinator or admin'} submit={u ? 'Save' : 'Add user'} busy={save.isPending} onSubmit={() => save.mutate()}
      description={u ? u.email : 'Student logins are created from the student’s profile.'}>
      <TextField label="Full name" required minLength={2} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
      {!u && <TextField label="Email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}
      {!student && <Field label="Role">{(id) => <Choice id={id} value={f.role} onChange={(v) => u?.id !== me.id && setF({ ...f, role: v as User['role'] })} options={STAFF} />}</Field>}
      {f.role === 'LAB_COORDINATOR' && <label className="flex items-center gap-3 text-sm"><Switch checked={f.canAddInventory} onCheckedChange={(v) => setF({ ...f, canAddInventory: v })} />Can add components, packets and boxes</label>}
      {!u && <TextField label="Temporary password" type="text" autoComplete="off" required minLength={10} hint="At least 10 characters. They can change it after signing in." value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}
    </FormDialog>
  );
}

function PasswordDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const save = useAction(() => api.post(`/users/${user.id}/password`, { password }), { success: 'Password changed', onSuccess: onClose });
  return (
    <FormDialog open onOpenChange={onClose} title={`Set a password for ${user.fullName}`} submit="Set password" busy={save.isPending} disabled={password.length < 10} onSubmit={() => save.mutate()}>
      <TextField label="New password" type="text" autoComplete="off" minLength={10} required hint="At least 10 characters" value={password} onChange={(e) => setPassword(e.target.value)} />
    </FormDialog>
  );
}

export function Users() {
  const me = useMe();
  const { get, set, page } = useListParams();
  const q = useList<User>('/users', { search: get('search'), role: get('role'), page });
  const [open, setOpen] = useState<{ what: 'new' | 'edit' | 'password' | 'access'; user?: User } | null>(null);
  const u = open?.user;
  const access = useAction(() => api.patch(`/users/${u!.id}`, { isActive: !u!.isActive }), { success: u?.isActive ? 'Access removed' : 'Access restored', onSuccess: () => setOpen(null) });
  return (
    <>
      <PageHeader title="Users" description="People who can sign in"><Button onClick={() => setOpen({ what: 'new' })}><Plus />Add user</Button></PageHeader>
      <Panel>
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchBox placeholder="Name or email" />
          <Choice className="w-full sm:w-44" label="Role" all="All roles" value={get('role')} onChange={(v) => set({ role: v })} options={[...STAFF, ['STUDENT', roleName.STUDENT]]} />
        </div>
        <DataTable<User> query={q} empty={<Empty icon={UsersRound} title="No users match" />} cols={[
          { header: 'Name', cell: (x) => <>{x.student ? <NameLink to={`/students/${x.student.id}`}>{x.fullName}</NameLink> : <span className="font-medium">{x.fullName}</span>}<span className="block text-xs font-normal text-muted-foreground">{x.email}</span></> },
          { header: 'Role', cell: (x) => <>{roleName[x.role]}{x.role === 'LAB_COORDINATOR' && x.canAddInventory && <span className="block text-xs text-muted-foreground">Can add inventory</span>}</> },
          { header: 'Access', cell: (x) => <Status value={x.isActive ? ['Active', 'good'] : ['Removed', 'neutral']} /> },
          { header: '', right: true, cell: (x) => (
            <span className="inline-flex flex-wrap justify-end gap-1">
              <Button size="sm" variant="outline" onClick={() => setOpen({ what: 'edit', user: x })}>Edit</Button>
              <Button size="sm" variant="outline" onClick={() => setOpen({ what: 'password', user: x })}><KeyRound />Password</Button>
              {x.id !== me.id && <Button size="sm" variant={x.isActive ? 'destructive' : 'outline'} onClick={() => setOpen({ what: 'access', user: x })}>{x.isActive ? 'Remove access' : 'Restore access'}</Button>}
            </span>
          ) },
        ]} />
        <Pager total={q.data?.total} />
      </Panel>
      {open && (open.what === 'new' || open.what === 'edit') && <UserDialog user={u} onClose={() => setOpen(null)} />}
      {open?.what === 'password' && <PasswordDialog user={u!} onClose={() => setOpen(null)} />}
      <Confirm open={open?.what === 'access'} onOpenChange={(o) => !o && setOpen(null)} title={`${u?.isActive ? 'Remove' : 'Restore'} access for ${u?.fullName}?`} action={u?.isActive ? 'Remove access' : 'Restore access'} destructive={u?.isActive} busy={access.isPending} onConfirm={() => access.mutate()}>
        {u?.isActive ? 'They are locked out at once. Everything they recorded is kept, and you can restore access later.' : 'They can sign in again with their existing password.'}
      </Confirm>
    </>
  );
}

interface Entry { id: string; action: string; entityType: string; details: unknown; ip: string | null; createdAt: string; user: { fullName: string } | null }

export function AuditLog() {
  const { get, page } = useListParams();
  const q = useList<Entry>('/audit-logs', { search: get('search'), page });
  return (
    <>
      <PageHeader title="Audit log" description="Who changed what, and when. Entries cannot be edited or deleted." />
      <Panel>
        <div className="border-b p-3"><SearchBox placeholder="Person or action, for example packet.create" /></div>
        <DataTable<Entry> query={q} empty={<Empty icon={ScrollText} title="No entries match" />} cols={[
          { header: 'Action', cell: (e) => <Code>{e.action}</Code> },
          { header: 'Person', cell: (e) => e.user?.fullName ?? 'System' },
          { header: 'When', cell: (e) => <span className="whitespace-nowrap">{formatDateTime(e.createdAt)}</span> },
          { header: 'IP address', cell: (e) => <Code className="text-xs">{e.ip ?? '–'}</Code>, desktopOnly: true },
          { header: 'Details', cell: (e) => e.details ? <details className="text-left"><summary className="cursor-pointer text-muted-foreground">Show</summary><pre className="mt-1 max-h-60 overflow-auto rounded bg-muted p-2 font-mono text-xs break-all whitespace-pre-wrap">{JSON.stringify(e.details, null, 2)}</pre></details> : '–' },
        ]} />
        <Pager total={q.data?.total} />
      </Panel>
    </>
  );
}
