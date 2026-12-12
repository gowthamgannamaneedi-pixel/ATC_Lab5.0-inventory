import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';
import { supabase } from './supabase';
import type { Me } from './types';

interface Auth {
  loading: boolean;
  session: Session | null;
  me: Me | undefined;
  error: Error | null;
  retry: () => void;
  /** True after opening a password-reset link. */
  recovering: boolean;
  doneRecovering: () => void;
  signOut: () => Promise<void>;
}
const Context = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null>();
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      // Clear cached lab data so the next person on a shared device never sees it.
      if (event === 'SIGNED_OUT') qc.clear();
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, [qc]);

  const me = useQuery({ queryKey: ['me', session?.user.id], queryFn: () => api.get<Me>('/me'), enabled: !!session, staleTime: 5 * 60_000 });

  return (
    <Context.Provider value={{
      loading: session === undefined || (!!session && me.isPending), session: session ?? null, me: session ? me.data : undefined,
      error: me.error, retry: () => void me.refetch(), recovering, doneRecovering: () => setRecovering(false),
      // scope: local still signs out when the network is down.
      signOut: async () => { await supabase.auth.signOut({ scope: 'local' }); },
    }}>
      {children}
    </Context.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
/** For screens that only render once someone is signed in. */
export function useMe() {
  return useAuth().me!;
}
