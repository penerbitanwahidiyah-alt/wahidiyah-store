import type { MyContext } from './context';
import { can, isSuperAdmin, membershipFor } from './context';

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
 * `organizationId = null` berarti mode Gabungan: hanya Super Admin; hanya Dashboard dan Laporan.
 */
export function visibleMenus(ctx: MyContext, organizationId: string | null): MenuId[] {
  const superAdmin = isSuperAdmin(ctx);
  const menus: MenuId[] = [];

  if (organizationId === null) {
    if (superAdmin) menus.push('dashboard', 'laporan');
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
