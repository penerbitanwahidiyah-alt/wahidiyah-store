import type { Permission } from './permissions';
import { PERMISSIONS } from './permissions';

export type AppRole = 'super_admin' | 'admin';
export type AccessLevel = 'view' | 'manage';

export interface Membership {
  organization_id: string;
  code: string;
  name: string;
  access_level: AccessLevel;
  permissions: Permission[];
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: AppRole;
  /** Disetujui Super Admin untuk memakai mode Gabungan (Super Admin selalu boleh). */
  can_view_combined?: boolean;
}

/** Bentuk hasil RPC get_my_context. */
export interface MyContext {
  profile: Profile;
  memberships: Membership[];
}

export function isSuperAdmin(ctx: MyContext): boolean {
  return ctx.profile.role === 'super_admin';
}

/** Boleh memakai mode Gabungan (tampilan lintas organisasi; data tetap dibatasi RLS per organisasi). */
export function canUseCombined(ctx: MyContext): boolean {
  return isSuperAdmin(ctx) || ctx.profile.can_view_combined === true;
}

export function membershipFor(ctx: MyContext, organizationId: string): Membership | undefined {
  return ctx.memberships.find((m) => m.organization_id === organizationId);
}

/**
 * Pemeriksaan izin untuk TAMPILAN saja (AUTH-4): backend tetap menegakkan aturan.
 * Cermin has_perm di database: Super Admin selalu true; izin tulis mensyaratkan akses manage.
 */
export function can(ctx: MyContext, organizationId: string, permission: Permission): boolean {
  if (isSuperAdmin(ctx)) return true;
  const m = membershipFor(ctx, organizationId);
  if (!m || !m.permissions.includes(permission)) return false;
  const isWrite = permission !== 'finance.view' && permission !== 'report.view';
  return !isWrite || m.access_level === 'manage';
}

export const ALL_PERMISSIONS = PERMISSIONS;
