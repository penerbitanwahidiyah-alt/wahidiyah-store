import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { MyContext } from '@wahidiyah/shared';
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
  // undefined = belum memilih; null = Gabungan; string = organisasi tertentu
  const [choice, setChoice] = useState<string | null | undefined>(undefined);

  const refresh = useCallback(async () => {
    if (!service.isConfigured()) return;
    const snapshot = await service.getSnapshot();
    setMustChangePassword(snapshot.mustChangePassword);
    if (!snapshot.signedIn) {
      setContext(null);
      setStatus('signed_out');
      return;
    }
    const result = await service.fetchContext();
    if (!result.ok) {
      setContext(null);
      setStatus(result.code === 'ACCOUNT_INACTIVE' ? 'inactive' : 'error');
      return;
    }
    setContext(result.context);
    setStatus(result.context ? 'ready' : 'no_profile');
  }, [service]);

  useEffect(() => {
    void refresh();
    return service.onChange(() => void refresh());
  }, [service, refresh]);

  const selectedOrgId = useMemo(() => resolveSelectedOrg(context, choice), [context, choice]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      context,
      mustChangePassword,
      selectedOrgId,
      setSelectedOrgId: setChoice,
      signIn: async (email, password) => {
        const res = await service.signIn(email, password);
        if (res.ok) await refresh();
        return res;
      },
      signOut: async () => {
        await service.signOut();
        setContext(null);
        setChoice(undefined);
        setStatus('signed_out');
      },
      changePassword: async (newPassword) => {
        const res = await service.changePassword(newPassword);
        if (res.ok) await refresh();
        return res;
      },
    }),
    [status, context, mustChangePassword, selectedOrgId, service, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
