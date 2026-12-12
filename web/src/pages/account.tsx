import { Bell } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { InstallApp } from '@/components/pwa';
import { Empty, Facts, PageHeader, Pager, Panel } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { LoadError } from '@/components/shared';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDateTime, roleName } from '@/lib/format';
import { useAction, useList, useListParams } from '@/lib/hooks';
import type { Notification } from '@/lib/types';
import { cn } from '@/lib/utils';
import { PasswordForm } from './login';

export function Notifications() {
  const navigate = useNavigate();
  const { page } = useListParams();
  const q = useList<Notification>('/notifications', { page });
  const read = useAction((ids?: string[]) => api.post('/notifications/read', { ids }));
  return (
    <>
      <PageHeader title="Notifications"><Button variant="outline" className="bg-card" disabled={read.isPending} onClick={() => read.mutate(undefined)}>Mark all as read</Button></PageHeader>
      <Panel>
        {q.error && !q.data ? <LoadError error={q.error} retry={() => void q.refetch()} /> : !q.data ? <div className="space-y-3 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          : !q.data.items.length ? <Empty icon={Bell} title="No notifications yet" /> : (
            <ul className="divide-y">
              {q.data.items.map((n) => (
                <li key={n.id}>
                  <button type="button" className="flex w-full items-start gap-3 px-4 py-3 text-left text-sm hover:bg-muted/60" onClick={() => { if (!n.readAt) read.mutate([n.id]); if (n.link) navigate(n.link); }}>
                    <span className={cn('mt-1.5 size-2 shrink-0 rounded-[2px]', n.readAt ? 'bg-transparent' : 'bg-brand-red')} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cn('block', !n.readAt && 'font-medium')}>{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</span>
                      <span className="block text-muted-foreground">{n.body}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        <Pager total={q.data?.total} />
      </Panel>
    </>
  );
}

export function Account() {
  const me = useMe();
  return (
    <div className="mx-auto max-w-lg space-y-5">
      <PageHeader title="Account" />
      <Panel><Facts items={[['Name', me.fullName], ['Email', me.email], ['Role', roleName[me.role]]]} /></Panel>
      <Panel title="Change password"><div className="p-4"><PasswordForm /></div></Panel>
      <Panel title="Install on this device"><div className="p-4"><InstallApp /></div></Panel>
    </div>
  );
}
