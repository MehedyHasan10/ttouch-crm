'use client';

import * as React from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { authService } from '@/services/modules';
import { ApiError, SESSION_EXPIRED_EVENT } from '@/services/api-client';
import type { CurrentUser } from '@/types/api';

interface AuthContextValue {
  user: CurrentUser;
  can: (...permissions: string[]) => boolean;
  logout: () => Promise<void>;
  refresh: () => Promise<unknown>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function hasPermission(user: Pick<CurrentUser, 'permissions'> | null | undefined, permission: string): boolean {
  if (!user) return false;
  return user.permissions.includes('*') || user.permissions.includes(permission);
}

export const ME_QUERY_KEY = ['auth', 'me'] as const;

/** Loads the signed-in user; redirects to /login when there is no valid session. */
export function AuthProvider({ children, fallback }: { children: React.ReactNode; fallback: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: () => authService.me().then((r) => r.data),
    retry: false,
    staleTime: 5 * 60_000,
    meta: { silent: true },
  });

  const redirectToLogin = React.useCallback(
    (expired: boolean) => {
      queryClient.clear();
      const next = pathname && pathname !== '/' ? `?next=${encodeURIComponent(pathname)}` : '';
      if (expired) toast.info('Your session has ended. Please sign in again.', { toastId: 'session-expired' });
      router.replace(`/login${next}`);
    },
    [pathname, queryClient, router],
  );

  React.useEffect(() => {
    if (error) redirectToLogin(!(error instanceof ApiError && error.code === 'UNAUTHORIZED'));
  }, [error, redirectToLogin]);

  React.useEffect(() => {
    const onExpired = () => redirectToLogin(true);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [redirectToLogin]);

  const logout = React.useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      queryClient.clear();
      toast.success('Signed out');
      router.replace('/login');
    }
  }, [queryClient, router]);

  const value = React.useMemo<AuthContextValue | null>(
    () =>
      data
        ? {
            user: data,
            can: (...permissions: string[]) => permissions.some((p) => hasPermission(data, p)),
            logout,
            refresh: refetch,
          }
        : null,
    [data, logout, refetch],
  );

  if (isPending || !value) return <>{fallback}</>;
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
