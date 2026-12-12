import { Eye, EyeOff } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { PlugIn } from '@/components/plug-in';
import { Busy, Field, TextField } from '@/components/shared';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

const Problem = ({ children }: { children: ReactNode }) => <p role="alert" className="text-sm text-destructive">{children}</p>;
const looksLikeEmail = (s: string) => /^\S+@\S+\.\S+$/.test(s.trim());
const go = 'h-12 w-full bg-brand-ink text-base font-semibold text-brand hover:bg-white';
const quiet = 'text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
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
    <PlugIn title="Plug in." note="Sign in to scan, borrow and build." live={[looksLikeEmail(email), password.length > 0]} busy={busy} error={Boolean(error)} peek={shown}>
      <form onSubmit={submit} className="space-y-4">
        <TextField label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }} />
        <Field label="Password">{(id) => (
          <div className="relative">
            <Input id={id} type={shown ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" spellCheck={false} required className="pr-12" value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} />
            <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} onMouseDown={(e) => e.preventDefault()} onClick={() => setShown(!shown)} className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-md focus-visible:outline-2 focus-visible:outline-ring">
              {shown ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
            </button>
          </div>
        )}</Field>
        {error && <Problem>{error}</Problem>}
        <Busy busy={busy} size="lg" className={go}>Sign in</Busy>
        <Link to="/forgot-password" className={quiet}>Forgot password?</Link>
      </form>
    </PlugIn>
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
    <PlugIn title="Reset your password" live={[looksLikeEmail(email)]} busy={busy} error={Boolean(error)}>
      {sent ? <p className="mb-4 text-sm">If that address has an account, a reset link is on its way. If nothing arrives, ask the Super Admin to set a new password for you.</p> : (
        <form onSubmit={submit} className="mb-4 space-y-4">
          <TextField label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          {error && <Problem>{error}</Problem>}
          <Busy busy={busy} size="lg" className={go}>Send reset link</Busy>
        </form>
      )}
      <Link to="/login" className={quiet}>Back to sign in</Link>
    </PlugIn>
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
  return <PlugIn title="Choose a new password"><PasswordForm onDone={doneRecovering} /></PlugIn>;
}
