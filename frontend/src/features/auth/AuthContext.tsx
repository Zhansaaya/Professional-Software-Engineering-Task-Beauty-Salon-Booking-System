import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { ApiError, SESSION_EXPIRED_EVENT } from '@/api/client';
import { authApi } from '@/api/endpoints';
import type { Role, SessionInfo, User } from '@/types/api';

interface AuthState {
  user: User | null;
  loading: boolean;
  sessionExpired: boolean;
  setSession: (session: SessionInfo) => void;
  logout: () => Promise<void>;
  clearExpired: () => void;
}

const AuthContext = createContext<AuthState | null>(null);
export const ME_QUERY_KEY = ['auth', 'me'] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [sessionExpired, setSessionExpired] = useState(false);

  const me = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: async () => {
      try {
        return await authApi.me();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  useEffect(() => {
    const onExpired = () => {
      if (queryClient.getQueryData(ME_QUERY_KEY)) {
        setSessionExpired(true);
        queryClient.setQueryData(ME_QUERY_KEY, null);
      }
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [queryClient]);

  const setSession = useCallback(
    (session: SessionInfo) => {
      setSessionExpired(false);
      queryClient.setQueryData(ME_QUERY_KEY, session);
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      queryClient.setQueryData(ME_QUERY_KEY, null);
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' && q.queryKey[0] !== 'public' });
    }
  }, [queryClient]);

  const value = useMemo<AuthState>(
    () => ({
      user: me.data?.user ?? null,
      loading: me.isPending,
      sessionExpired,
      setSession,
      logout,
      clearExpired: () => setSessionExpired(false),
    }),
    [me.data, me.isPending, sessionExpired, setSession, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

export function homePathFor(role: Role): string {
  if (role === 'admin') return '/admin';
  if (role === 'specialist') return '/specialist';
  return '/account';
}
