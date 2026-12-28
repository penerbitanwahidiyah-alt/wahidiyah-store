import { FunctionsHttpError } from '@supabase/supabase-js';
import type { Gender, Permission } from '@wahidiyah/shared';
import { messageForAppError } from '../lib/errors';
import type { ActionResult } from './auth';
import { getSupabase } from './supabase';

export interface AdminRow {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  /** Disetujui Super Admin memakai mode Gabungan. */
  can_view_combined: boolean;
  gender?: Gender | null;
}
export interface MemberRow {
  user_id: string;
  organization_id: string;
  access_level: 'view' | 'manage';
  permissions: Permission[];
}
export interface OrgRow {
  id: string;
  code: string;
  name: string;
}

export type UsersData = {
  admins: AdminRow[];
  members: MemberRow[];
  orgs: OrgRow[];
  /** Akun Super Admin: hanya untuk mengatur gender. */
  superAdmins?: AdminRow[];
};

export async function loadUsers(): Promise<
  ({ ok: true } & UsersData) | { ok: false; message: string }
> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const [profiles, members, orgs] = await Promise.all([
    sb
      .from('profiles')
      .select('id,email,full_name,is_active,can_view_combined,gender,role')
      .order('full_name'),
    sb.from('organization_members').select('user_id,organization_id,access_level,permissions'),
    sb.from('organizations').select('id,code,name').order('code'),
  ]);
  const err = profiles.error ?? members.error ?? orgs.error;
  if (err) return { ok: false, message: messageForAppError({ message: err.message }) };
  const allProfiles = (profiles.data ?? []) as Array<AdminRow & { role: string }>;
  return {
    ok: true,
    admins: allProfiles.filter((p) => p.role === 'admin'),
    superAdmins: allProfiles.filter((p) => p.role === 'super_admin'),
    members: (members.data ?? []) as MemberRow[],
    orgs: (orgs.data ?? []) as OrgRow[],
  };
}

export type AdminAction =
  | { action: 'create'; email: string; full_name: string; password: string; gender?: Gender }
  | { action: 'set_active'; user_id: string; is_active: boolean }
  | { action: 'reset_password'; user_id: string; password: string };

/** Memanggil Edge Function admin-user-management (hanya Super Admin; service_role di server). */
export async function adminAction(body: AdminAction): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const { error } = await sb.functions.invoke('admin-user-management', { body });
  if (!error) return { ok: true };
  if (error instanceof FunctionsHttpError) {
    const payload = (await error.context.json().catch(() => null)) as {
      error?: { message?: string; code?: string };
    } | null;
    return {
      ok: false,
      message: messageForAppError({ code: payload?.error?.code, message: payload?.error?.message }),
    };
  }
  return { ok: false, message: 'Tidak dapat terhubung ke server.' };
}

export async function setMemberAccess(
  userId: string,
  organizationId: string,
  accessLevel: 'view' | 'manage' | null,
  permissions: Permission[],
): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const { error } = await sb.rpc('set_member_access', {
    p_user_id: userId,
    p_organization_id: organizationId,
    p_access_level: accessLevel,
    p_permissions: permissions,
  });
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  return { ok: true };
}

/** Super Admin memberi atau mencabut akses mode Gabungan akun Admin (RPC set_combined_access, diaudit). */
export async function setCombinedAccess(userId: string, allowed: boolean): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const { error } = await sb.rpc('set_combined_access', { p_user_id: userId, p_allowed: allowed });
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  return { ok: true };
}

/** Hanya Super Admin (ditegakkan RPC set_user_gender di database, diaudit). */
export async function setUserGender(userId: string, gender: Gender): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: 'Aplikasi belum dikonfigurasi.' };
  const { error } = await sb.rpc('set_user_gender', { p_user_id: userId, p_gender: gender });
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  return { ok: true };
}
