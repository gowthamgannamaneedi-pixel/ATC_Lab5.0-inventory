import { useQuery } from '@tanstack/react-query';
import { Code, Loaded, PageHeader } from '@/components/shared';
import { api } from '@/lib/api';
import type { StudentProfile } from '@/lib/types';
import { ProfileBody } from './students';

export function StudentHome() {
  const q = useQuery({ queryKey: ['/me/student'], queryFn: () => api.get<StudentProfile>('/me/student') });
  return (
    <Loaded query={q}>
      {(s) => (
        <>
          <PageHeader title="My components" description={<>{s.name}, <Code>{s.niatId}</Code></>} />
          <ProfileBody s={s} staff={false} />
        </>
      )}
    </Loaded>
  );
}
