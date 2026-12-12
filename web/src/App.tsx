import { Component, lazy, Suspense, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { TriangleAlert, WifiOff } from 'lucide-react';
import { Intro, shouldPlayIntro } from '@/components/intro';
import { Layout } from '@/components/layout';
import { Empty, PageSkeleton } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { useOnline } from '@/lib/hooks';
import { ForgotPassword, Login, NewPassword } from '@/pages/login';

const page = <K extends string>(load: () => Promise<Record<K, () => ReactNode>>, name: K) => lazy(async () => ({ default: (await load())[name] }));
const Dashboard = page(() => import('@/pages/dashboard'), 'Dashboard');
const Scan = page(() => import('@/pages/scan'), 'Scan');
const OpenToken = page(() => import('@/pages/scan'), 'OpenToken');
const Packets = page(() => import('@/pages/packets'), 'Packets');
const PacketPage = page(() => import('@/pages/packet'), 'PacketPage');
const Components = page(() => import('@/pages/components'), 'Components');
const ComponentPage = page(() => import('@/pages/components'), 'ComponentPage');
const Storage = page(() => import('@/pages/storage'), 'Storage');
const IssuePage = page(() => import('@/pages/issue'), 'IssuePage');
const Returns = page(() => import('@/pages/returns'), 'Returns');
const Students = page(() => import('@/pages/students'), 'Students');
const StudentPage = page(() => import('@/pages/students'), 'StudentPage');
const Projects = page(() => import('@/pages/projects'), 'Projects');
const ProjectPage = page(() => import('@/pages/projects'), 'ProjectPage');
const Transactions = page(() => import('@/pages/ledger'), 'Transactions');
const Adjustments = page(() => import('@/pages/ledger'), 'Adjustments');
const Reports = page(() => import('@/pages/reports'), 'Reports');
const Users = page(() => import('@/pages/admin'), 'Users');
const AuditLog = page(() => import('@/pages/admin'), 'AuditLog');
const StudentHome = page(() => import('@/pages/student-home'), 'StudentHome');
const Notifications = page(() => import('@/pages/account'), 'Notifications');
const Account = page(() => import('@/pages/account'), 'Account');

/** Keeps a crash inside one screen from taking down the whole app. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Empty icon={TriangleAlert} title="This screen stopped working" action={<Button onClick={() => window.location.reload()}>Reload</Button>}>
        {navigator.onLine ? 'Reload to get the latest version of the app.' : 'You are offline and this screen has not been downloaded yet.'}
      </Empty>
    );
  }
}

export function App() {
  const { loading } = useAuth();
  const online = useOnline();
  const [intro, setIntro] = useState(shouldPlayIntro);
  return (
    <>
      <Screens />
      {intro && <Intro ready={!loading || !online} onDone={() => setIntro(false)} />}
    </>
  );
}

function Screens() {
  const { loading, session, me, error, retry, signOut, recovering } = useAuth();
  const online = useOnline();
  const location = useLocation();

  if (recovering && session) return <NewPassword />;
  if (session !== null && !me && !online)
    return (
      <main className="grid min-h-dvh place-items-center">
        <Empty icon={WifiOff} title="You are offline">Stock figures are not kept on this device, because they could be out of date. The lab opens by itself once you are connected.</Empty>
      </main>
    );
  if (loading) return <main className="mx-auto max-w-6xl p-6"><PageSkeleton /></main>;
  if (!session)
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ from: location.pathname + location.search }} />} />
      </Routes>
    );
  if (!me)
    return (
      <main className="grid min-h-dvh place-items-center">
        <Empty icon={TriangleAlert} title="You could not be signed in" action={<div className="flex gap-2"><Button onClick={retry}>Try again</Button><Button variant="outline" onClick={() => void signOut()}>Sign out</Button></div>}>
          {error?.message}
        </Empty>
      </main>
    );

  const from = (location.state as { from?: string } | null)?.from;
  const staff = me.role !== 'STUDENT';
  return (
    <Layout>
      <Boundary key={location.pathname}>
        <Suspense fallback={<PageSkeleton />}>
          <Routes>
            <Route path="/login" element={<Navigate to={from ?? '/'} replace />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/account" element={<Account />} />
            <Route path="/" element={staff ? <Dashboard /> : <StudentHome />} />
            {staff && (
              <>
                <Route path="/scan" element={<Scan />} />
                <Route path="/p/:token" element={<OpenToken />} />
                <Route path="/packets" element={<Packets />} />
                <Route path="/packets/:id" element={<PacketPage />} />
                <Route path="/components" element={<Components />} />
                <Route path="/components/:id" element={<ComponentPage />} />
                <Route path="/storage" element={<Storage />} />
                <Route path="/issue" element={<IssuePage />} />
                <Route path="/returns" element={<Returns />} />
                <Route path="/students" element={<Students />} />
                <Route path="/students/:id" element={<StudentPage />} />
                <Route path="/projects" element={<Projects />} />
                <Route path="/projects/:id" element={<ProjectPage />} />
                <Route path="/transactions" element={<Transactions />} />
                <Route path="/adjustments" element={<Adjustments />} />
                <Route path="/reports" element={<Reports />} />
              </>
            )}
            {me.role === 'SUPER_ADMIN' && <><Route path="/users" element={<Users />} /><Route path="/audit-log" element={<AuditLog />} /></>}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Boundary>
    </Layout>
  );
}
