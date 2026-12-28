import type { MyContext } from './context';
import { can, canUseCombined, isSuperAdmin, membershipFor } from './context';

export type MenuId =
  | 'dashboard'
  | 'kasir'
  | 'transaksi'
  | 'produk'
  | 'inventori'
  | 'keuangan'
  | 'laporan'
  | 'pengguna'
  | 'organisasi'
  | 'pengaturan';

/**
 * Menu yang terlihat (UI/UX 1.4, navigasi sadar izin).
 * `organizationId = null` berarti mode Gabungan: hanya Super Admin atau akun yang disetujui (`can_view_combined`).
 * Gabungan memuat Dashboard dan Kasir (Kasir bila ada organisasi dengan izin pos.sell); Transaksi dan Laporan
 * gabungan hanya Super Admin.
 */
export function visibleMenus(ctx: MyContext, organizationId: string | null): MenuId[] {
  const superAdmin = isSuperAdmin(ctx);
  const menus: MenuId[] = [];

  if (organizationId === null) {
    if (canUseCombined(ctx)) {
      menus.push('dashboard');
      if (superAdmin || ctx.memberships.some((m) => can(ctx, m.organization_id, 'pos.sell'))) {
        menus.push('kasir');
      }
      if (superAdmin) menus.push('transaksi', 'laporan');
    }
  } else if (superAdmin || membershipFor(ctx, organizationId)) {
    menus.push('dashboard');
    if (can(ctx, organizationId, 'pos.sell')) menus.push('kasir');
    menus.push('transaksi', 'produk', 'inventori');
    if (can(ctx, organizationId, 'finance.view') || can(ctx, organizationId, 'finance.record')) {
      menus.push('keuangan');
    }
    if (can(ctx, organizationId, 'report.view')) menus.push('laporan');
  }

  if (superAdmin) menus.push('pengguna', 'organisasi', 'pengaturan');
  return menus;
}
