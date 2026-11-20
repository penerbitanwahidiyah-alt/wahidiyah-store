import { createContext, useContext } from 'react';
import type { MyContext } from '@wahidiyah/shared';
import type { ActionResult } from '../../services/auth';

export type AuthStatus =
  'config_missing' | 'loading' | 'signed_out' | 'ready' | 'no_profile' | 'inactive' | 'error';

export interface AuthContextValue {
  status: AuthStatus;
  context: MyContext | null;
  mustChangePassword: boolean;
  /** Organisasi aktif; null = mode Gabungan (hanya Super Admin). */
  selectedOrgId: string | null;
  setSelectedOrgId: (id: string | null) => void;
  signIn: (email: string, password: string) => Promise<ActionResult>;
  signOut: () => Promise<void>;
  changePassword: (newPassword: string) => Promise<ActionResult>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth harus dipakai di dalam AuthProvider');
  return value;
}
