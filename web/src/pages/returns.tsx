import { useQuery } from '@tanstack/react-query';
import { CircleCheck, ScanLine, X } from 'lucide-react';
import { useState } from 'react';
import { IssuesTable, ReturnDialog } from '@/components/records';
import { Scanner } from '@/components/scanner';
import { Choice, Code, Empty, PageHeader, Pager, Panel, SearchBox } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { useList, useListParams } from '@/lib/hooks';
import type { Issue } from '@/lib/types';

export function Returns() {
  const { get, set, page } = useListParams();
  const [scanning, setScanning] = useState(false);
  const [issue, setIssue] = useState<Issue | null>(null);
  const packetId = get('packet');
  const studentId = get('student');
  const show = get('show') || 'pending';
  const q = useList<Issue>('/issues', {
    search: get('search'), packetId, studentId, page, open: show === 'closed' ? 'false' : show === 'all' ? undefined : 'true', overdue: show === 'overdue' || undefined,
  });
  const packet = useQuery({ queryKey: ['/packets', packetId], queryFn: () => api.get<{ code: string }>(`/packets/${packetId}`), enabled: !!packetId });
  const student = useQuery({ queryKey: ['/students', studentId], queryFn: () => api.get<{ name: string }>(`/students/${studentId}`), enabled: !!studentId });
  const chip = (key: string, text: React.ReactNode) => (
    <span className="inline-flex items-center gap-1 rounded-md border bg-card pl-2.5 text-sm">{text}<Button variant="ghost" size="icon" aria-label="Clear filter" onClick={() => set({ [key]: null })}><X /></Button></span>
  );
  return (
    <>
      <PageHeader title="Returns" description="Record what comes back, what was used up, and what was damaged or lost">
        <Button onClick={() => setScanning(true)}><ScanLine />Scan packet</Button>
      </PageHeader>
      {(packetId || studentId) && (
        <div className="mb-4 flex flex-wrap gap-2">
          {packetId && chip('packet', <>Packet <Code>{packet.data?.code ?? '…'}</Code></>)}
          {studentId && chip('student', <>Student {student.data?.name ?? '…'}</>)}
        </div>
      )}
      <Panel>
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchBox placeholder="NIAT ID, student, component or packet" />
          <Choice className="w-full sm:w-44" label="Show" value={show} onChange={(v) => set({ show: v === 'pending' ? null : v })} options={[['pending', 'Pending returns'], ['overdue', 'Overdue only'], ['closed', 'Closed'], ['all', 'All issues']]} />
        </div>
        <IssuesTable query={q} onReturn={setIssue} empty={<Empty icon={CircleCheck} title={show === 'pending' || show === 'overdue' ? 'Nothing is waiting to come back' : 'No issues match'} />} />
        <Pager total={q.data?.total} />
      </Panel>
      {issue && <ReturnDialog issue={issue} onClose={() => setIssue(null)} />}
      <Dialog open={scanning} onOpenChange={setScanning}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
          <DialogHeader><DialogTitle>Scan the returned packet</DialogTitle><DialogDescription className="sr-only">Shows who still has components from it</DialogDescription></DialogHeader>
          {scanning && <Scanner onFound={(p) => { setScanning(false); set({ packet: p.id, student: null, search: null, show: null }); }} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
