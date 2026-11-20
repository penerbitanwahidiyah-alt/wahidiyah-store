import { PERMISSIONS, WRITE_PERMISSIONS, validateMemberPermissions } from '@wahidiyah/shared';
import type { Permission } from '@wahidiyah/shared';

export type LevelChoice = 'none' | 'view' | 'manage';

export interface OrgEdit {
  level: LevelChoice;
  permissions: Permission[];
}

export const PERMISSION_LABELS: Record<Permission, { label: string; hint?: string }> = {
  'pos.sell': { label: 'Melakukan penjualan (kasir)' },
  'pos.oversell': {
    label: 'Menjual melebihi stok tercatat',
    hint: 'Transaksi diberi flag dan diaudit',
  },
  'pos.void': { label: 'Membatalkan transaksi', hint: 'Stok kembali dan kas dibalik' },
  'product.manage': { label: 'Mengelola produk dan kategori' },
  'inventory.adjust': { label: 'Menyesuaikan stok' },
  'finance.record': { label: 'Mencatat pemasukan dan pengeluaran' },
  'finance.view': { label: 'Melihat keuangan' },
  'report.view': { label: 'Melihat laporan' },
  'cash.count': { label: 'Menginput uang fisik saat tutup kas' },
};

export function isWritePermission(p: Permission): boolean {
  return (WRITE_PERMISSIONS as readonly Permission[]).includes(p);
}

/** Ubah level; saat turun ke view/none, izin tulis dibuang agar sesuai aturan backend. */
export function changeLevel(edit: OrgEdit, level: LevelChoice): OrgEdit {
  if (level === 'none') return { level, permissions: [] };
  if (level === 'view')
    return { level, permissions: edit.permissions.filter((p) => !isWritePermission(p)) };
  return { level, permissions: edit.permissions };
}

export function togglePermission(edit: OrgEdit, permission: Permission): OrgEdit {
  if (edit.level === 'none') return edit;
  if (edit.level === 'view' && isWritePermission(permission)) return edit;
  const has = edit.permissions.includes(permission);
  const permissions = has
    ? edit.permissions.filter((p) => p !== permission)
    : [...edit.permissions, permission];
  return { ...edit, permissions: PERMISSIONS.filter((p) => permissions.includes(p)) };
}

export interface AccessCall {
  organizationId: string;
  accessLevel: 'view' | 'manage' | null;
  permissions: Permission[];
}

/** Bangun daftar panggilan set_member_access; hanya organisasi yang berubah. */
export function buildAccessCalls(
  edits: Record<string, OrgEdit>,
  original: Record<string, OrgEdit>,
): { ok: true; calls: AccessCall[] } | { ok: false; reason: string } {
  const calls: AccessCall[] = [];
  for (const [organizationId, edit] of Object.entries(edits)) {
    const before = original[organizationId] ?? { level: 'none' as const, permissions: [] };
    const same =
      before.level === edit.level &&
      before.permissions.length === edit.permissions.length &&
      before.permissions.every((p) => edit.permissions.includes(p));
    if (same) continue;
    if (edit.level !== 'none') {
      const check = validateMemberPermissions(edit.level, edit.permissions);
      if (!check.ok) return { ok: false, reason: check.reason };
    }
    calls.push({
      organizationId,
      accessLevel: edit.level === 'none' ? null : edit.level,
      permissions: edit.level === 'none' ? [] : edit.permissions,
    });
  }
  return { ok: true, calls };
}
