import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';

// Who is signed in. Ordering works without an account; signing in adds order
// history across devices and offers for signed-in customers.

interface SessionValue {
  session: Session | null;
  ready: boolean;
}

const SessionContext = createContext<SessionValue>({ session: null, ready: false });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<SessionValue>({ session: null, ready: false });

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => setValue({ session: data.session, ready: true }))
      .catch(() => setValue({ session: null, ready: true }));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setValue({ session, ready: true });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export const useSession = () => useContext(SessionContext);
