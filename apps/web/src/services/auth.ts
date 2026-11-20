import type { MyContext } from '@wahidiyah/shared';
import { messageForAppError, messageForLoginError } from '../lib/errors';
import { getSupabase } from './supabase';

export type ActionResult = { ok: true } | { ok: false; message: string };

export interface AuthSnapshot {
  signedIn: boolean;
  mustChangePassword: boolean;
}

/** Antarmuka yang dipakai AuthProvider; dapat diganti pada pengujian. */
export interface AuthService {
  isConfigured(): boolean;
  getSnapshot(): Promise<AuthSnapshot>;
  onChange(callback: () => void): () => void;
  signIn(email: string, password: string): Promise<ActionResult>;
  signOut(): Promise<void>;
  fetchContext(): Promise<
    { ok: true; context: MyContext | null } | { ok: false; code?: string; message: string }
  >;
  changePassword(newPassword: string): Promise<ActionResult>;
}

export const supabaseAuthService: AuthService = {
  isConfigured: () => getSupabase() !== null,

  async getSnapshot() {
    const sb = getSupabase();
    if (!sb) return { signedIn: false, mustChangePassword: false };
    const { data } = await sb.auth.getSession();
    const user = data.session?.user;
    return {
      signedIn: Boolean(user),
      mustChangePassword: user?.user_metadata?.must_change_password === true,
    };
  },

  onChange(callback) {
    const sb = getSupabase();
    if (!sb) return () => undefined;
    const { data } = sb.auth.onAuthStateChange(() => callback());
    return () => data.subscription.unsubscribe();
  },

  async signIn(email, password) {
    const sb = getSupabase();
    if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      return {
        ok: false,
        message: messageForLoginError({
          status: error.status,
          code: error.code,
          message: error.message,
        }),
      };
    }
    return { ok: true };
  },

  async signOut() {
    await getSupabase()?.auth.signOut();
  },

  async fetchContext() {
    const sb = getSupabase();
    if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
    const { data, error } = await sb.rpc('get_my_context');
    if (error) {
      const message = messageForAppError({ message: error.message });
      return {
        ok: false,
        code: error.message.startsWith('ACCOUNT_INACTIVE') ? 'ACCOUNT_INACTIVE' : undefined,
        message,
      };
    }
    return { ok: true, context: (data as MyContext | null) ?? null };
  },

  async changePassword(newPassword) {
    const sb = getSupabase();
    if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
    const { error } = await sb.auth.updateUser({
      password: newPassword,
      data: { must_change_password: false },
    });
    if (error)
      return { ok: false, message: 'Gagal mengganti kata sandi. Gunakan kata sandi lain.' };
    return { ok: true };
  },
};
