import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { MyContext } from '@wahidiyah/shared';
import {
  cacheAuthContext,
  clearCachedAuthContext,
  getCachedAuthContext,
} from '../../offline/authCache';
import { supabaseAuthService } from '../../services/auth';
import type { AuthService } from '../../services/auth';
import { AuthContext } from './AuthContext';
import { resolveSelectedOrg } from './selectedOrg';
import type { AuthContextValue, AuthStatus } from './AuthContext';

export function AuthProvider({
  children,
  service = supabaseAuthService,
}: {
  children: ReactNode;
  service?: AuthService;
}) {
  const [status, setStatus] = useState<AuthStatus>(
    service.isConfigured() ? 'loading' : 'config_missing',
  );
  const [context, setContext] = useState<MyContext | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [offlineAuthMode, setOfflineAuthMode] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  // undefined = belum memilih; null = Gabungan; string = organisasi tertentu
  const [choice, setChoice] = useState<string | null | undefined>(undefined);

  const refresh = useCallback(async () => {
    if (!service.isConfigured()) return;
    const snapshot = await service.getSnapshot();
    setMustChangePassword(snapshot.mustChangePassword);
    if (!snapshot.signedIn) {
      setContext(null);
      setOfflineAuthMode(false);
      setStatus('signed_out');
      return;
    }

    const userId = snapshot.userId ?? null;
    const result = await service.fetchContext();
    if (result.ok) {
      if (result.context && userId) {
        await cacheAuthContext(userId, result.context);
      }
      setContext(result.context);
      setOfflineAuthMode(false);
      setSessionExpired(false);
      setStatus(result.context ? 'ready' : 'no_profile');
      return;
    }

    if (result.code === 'ACCOUNT_INACTIVE') {
      if (userId) await clearCachedAuthContext(userId);
      setContext(null);
      setOfflineAuthMode(false);
      setSessionExpired(false);
      setStatus('inactive');
      return;
    }

    if (result.code === 'UNAUTHENTICATED') {
      if (userId) await clearCachedAuthContext(userId);
      setContext(null);
      setOfflineAuthMode(false);
      setSessionExpired(true);
      setStatus('signed_out');
      return;
    }

    // Jaringan terputus: gunakan snapshot konteks yang sah untuk user yang sudah terautentikasi.
    if (result.networkError && userId) {
      const cached = await getCachedAuthContext(userId);
      if (cached.status === 'valid') {
        setContext(cached.snapshot.context);
        setOfflineAuthMode(true);
        setSessionExpired(false);
        setStatus('ready');
        return;
      }
      if (cached.status === 'expired') {
        setContext(null);
        setOfflineAuthMode(false);
        setSessionExpired(true);
        setStatus('signed_out');
        return;
      }
    }

    setContext(null);
    setOfflineAuthMode(false);
    setStatus('error');
  }, [service]);

  useEffect(() => {
    void refresh();
    const unsub = service.onChange(() => void refresh());
    const onOnline = () => void refresh();
    window.addEventListener('online', onOnline);
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
    };
  }, [service, refresh]);

  const selectedOrgId = useMemo(() => resolveSelectedOrg(context, choice), [context, choice]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      context,
      mustChangePassword,
      offlineAuthMode,
      sessionExpired,
      selectedOrgId,
      setSelectedOrgId: setChoice,
      refreshContext: refresh,
      signIn: async (email, password) => {
        const res = await service.signIn(email, password);
      
        if (res.ok) {
          setSessionExpired(false);
          setStatus('loading');
          await refresh();
        } else {
          setStatus('signed_out');
        }
      
        return res;
      },
      signOut: async () => {
        const uid = context?.profile.id;
        await service.signOut();
        if (uid) await clearCachedAuthContext(uid);
        setContext(null);
        setChoice(undefined);
        setOfflineAuthMode(false);
        setSessionExpired(false);
        setStatus('signed_out');
      },
      changePassword: async (newPassword) => {
        const res = await service.changePassword(newPassword);
        if (res.ok) await refresh();
        return res;
      },
    }),
    [
      status,
      context,
      mustChangePassword,
      offlineAuthMode,
      sessionExpired,
      selectedOrgId,
      service,
      refresh,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
