import { useQuery } from '@tanstack/react-query';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Scanner } from '@/components/scanner';
import { LoadError, PageHeader, PageSkeleton } from '@/components/shared';
import { api } from '@/lib/api';

export function Scan() {
  const navigate = useNavigate();
  return (
    <>
      <PageHeader title="Scan a packet" />
      <Scanner onFound={(p) => navigate(`/packets/${p.id}`)} />
    </>
  );
}

/** Where a label lands when it is scanned with the phone's own camera app. */
export function OpenToken() {
  const { token } = useParams();
  const q = useQuery({ queryKey: ['lookup', token], queryFn: () => api.get<{ id: string }>('/packets/lookup', { code: token }), retry: false });
  if (q.data) return <Navigate to={`/packets/${q.data.id}`} replace />;
  return q.error ? <LoadError error={q.error} retry={() => void q.refetch()} /> : <PageSkeleton />;
}
