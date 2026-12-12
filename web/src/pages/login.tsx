import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Emblem } from '@/components/emblem';
import { Circuit } from '@/components/iot';
import { Busy, TextField } from '@/components/shared';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

/** The opening sequence lands its logo on [data-intro-logo] and shrinks its backdrop to [data-intro-panel]. */
function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,11fr)_minmax(0,9fr)] lg:grid-rows-1">
      <div data-intro-panel className="relative grid place-items-center bg-brand px-6 pt-[calc(2rem+env(safe-area-inset-top))] pb-8 text-brand-ink lg:p-12">
        <Circuit w={800} h={900} count={22} seed={11} />
        <div data-intro-logo className="relative w-40 sm:w-48 lg:w-[min(26rem,58vh)]"><Emblem mode="idle" /></div>
      </div>
      <div className="grid place-items-start bg-card px-6 py-10 sm:place-items-center">
        <div className="page-in w-full max-w-sm">
          <h1 className="text-3xl font-semibold tracking-tight">5.0 Lab</h1>
          <p className="mt-1 text-muted-foreground">Inventory and project records, NIAT x CDU</p>
          <h2 className="mt-9 mb-4 text-lg font-medium">{title}</h2>
          {children}
        </div>
      </div>
    </main>
  );
}
const Problem = ({ children }: { children: ReactNode }) => <p role="alert" className="text-sm text-destructive">{children}</p>;
const quiet = 'text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setError(error.code === 'invalid_credentials' ? 'That email and password do not match.' : error.status ? error.message : 'Could not reach the sign-in service. Check your connection.');
  };
  return (
    <Shell title="Sign in">
      <form onSubmit={submit} className="space-y-4">
        <TextField label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <Problem>{error}</Problem>}
        <Busy busy={busy} size="lg" className="w-full">Sign in</Busy>
        <Link to="/forgot-password" className={quiet}>Forgot password?</Link>
      </form>
    </Shell>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
    setBusy(false);
    if (error) setError(error.message);
    else setSent(true);
  };
  return (
    <Shell title="Reset your password">
      {sent ? <p className="mb-4 text-sm">If that address has an account, a reset link is on its way. If nothing arrives, ask the Super Admin to set a new password for you.</p> : (
        <form onSubmit={submit} className="mb-4 space-y-4">
          <TextField label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          {error && <Problem>{error}</Problem>}
          <Busy busy={busy} size="lg" className="w-full">Send reset link</Busy>
        </form>
      )}
      <Link to="/login" className={quiet}>Back to sign in</Link>
    </Shell>
  );
}

export function PasswordForm({ onDone }: { onDone?: () => void }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== again) return setError('The two passwords do not match.');
    setBusy(true);
    setError('');
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setError(error.message);
    setPassword('');
    setAgain('');
    toast.success('Password changed');
    onDone?.();
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <TextField label="New password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters" value={password} onChange={(e) => setPassword(e.target.value)} />
      <TextField label="Repeat new password" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
      {error && <Problem>{error}</Problem>}
      <Busy busy={busy}>Change password</Busy>
    </form>
  );
}

export function NewPassword() {
  const { doneRecovering } = useAuth();
  return <Shell title="Choose a new password"><PasswordForm onDone={doneRecovering} /></Shell>;
}
