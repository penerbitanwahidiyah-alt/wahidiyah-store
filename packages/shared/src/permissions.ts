/** Daftar izin fitur Admin per organisasi (PRD 6.2, DATABASE_SCHEMA 4.3). */
export const PERMISSIONS = [
  'pos.sell',
  'pos.oversell',
  'pos.void',
  'product.manage',
  'inventory.adjust',
  'finance.record',
  'finance.view',
  'report.view',
  'cash.count',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type OrgAccess = 'view' | 'manage';

/** Izin yang mengubah data; tidak boleh diberikan pada akses `view`. */
export const WRITE_PERMISSIONS: readonly Permission[] = [
  'pos.sell',
  'pos.oversell',
  'pos.void',
  'product.manage',
  'inventory.adjust',
  'finance.record',
  'cash.count',
];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

export type PermissionCheck = { ok: true } | { ok: false; reason: string };

/** Validasi kombinasi akses dan izin (cermin aturan set_member_access di backend). */
export function validateMemberPermissions(
  access: OrgAccess,
  permissions: readonly string[],
): PermissionCheck {
  const unknown = permissions.filter((p) => !isPermission(p));
  if (unknown.length > 0) {
    return { ok: false, reason: `Izin tidak dikenal: ${unknown.join(', ')}` };
  }
  if (access === 'view') {
    const writes = permissions.filter((p) => (WRITE_PERMISSIONS as readonly string[]).includes(p));
    if (writes.length > 0) {
      return {
        ok: false,
        reason: `Akses "view" tidak boleh memuat izin tulis: ${writes.join(', ')}`,
      };
    }
  }
  return { ok: true };
}
