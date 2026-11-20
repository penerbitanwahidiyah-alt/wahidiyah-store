import { describe, expect, it } from 'vitest';
import type { MyContext } from './context';
import { can } from './context';
import { visibleMenus } from './navigation';
import { PERMISSIONS } from './permissions';

const ORG_A = 'org-a';
const ORG_B = 'org-b';

const superAdmin: MyContext = {
  profile: { id: 's', email: 's@x.test', full_name: 'S', role: 'super_admin' },
  memberships: [
    {
      organization_id: ORG_A,
      code: 'BTWP',
      name: 'BTWP',
      access_level: 'manage',
      permissions: [...PERMISSIONS],
    },
    {
      organization_id: ORG_B,
      code: 'BUWP',
      name: 'BUWP',
      access_level: 'manage',
      permissions: [...PERMISSIONS],
    },
  ],
};

const kasir: MyContext = {
  profile: { id: 'k', email: 'k@x.test', full_name: 'K', role: 'admin' },
  memberships: [
    {
      organization_id: ORG_A,
      code: 'BTWP',
      name: 'BTWP',
      access_level: 'manage',
      permissions: ['pos.sell'],
    },
  ],
};

const pemantau: MyContext = {
  profile: { id: 'p', email: 'p@x.test', full_name: 'P', role: 'admin' },
  memberships: [
    {
      organization_id: ORG_B,
      code: 'BUWP',
      name: 'BUWP',
      access_level: 'view',
      permissions: ['finance.view', 'report.view'],
    },
  ],
};

describe('visibleMenus', () => {
  it('Super Admin melihat semua menu pada organisasi dan menu administrasi', () => {
    expect(visibleMenus(superAdmin, ORG_A)).toEqual([
      'dashboard',
      'kasir',
      'transaksi',
      'produk',
      'inventori',
      'keuangan',
      'laporan',
      'pengguna',
      'organisasi',
      'pengaturan',
    ]);
  });

  it('mode Gabungan hanya Dashboard dan Laporan (+ administrasi) untuk Super Admin', () => {
    expect(visibleMenus(superAdmin, null)).toEqual([
      'dashboard',
      'laporan',
      'pengguna',
      'organisasi',
      'pengaturan',
    ]);
  });

  it('mode Gabungan kosong untuk Admin', () => {
    expect(visibleMenus(kasir, null)).toEqual([]);
  });

  it('kasir hanya melihat menu operasional dasar tanpa keuangan, laporan, administrasi', () => {
    expect(visibleMenus(kasir, ORG_A)).toEqual([
      'dashboard',
      'kasir',
      'transaksi',
      'produk',
      'inventori',
    ]);
  });

  it('Admin tidak melihat menu apa pun untuk organisasi tanpa akses', () => {
    expect(visibleMenus(kasir, ORG_B)).toEqual([]);
  });

  it('pemantau (view) melihat keuangan dan laporan tetapi tidak kasir', () => {
    expect(visibleMenus(pemantau, ORG_B)).toEqual([
      'dashboard',
      'transaksi',
      'produk',
      'inventori',
      'keuangan',
      'laporan',
    ]);
  });
});

describe('can', () => {
  it('izin tulis ditolak pada akses view walau tercantum', () => {
    const tricky: MyContext = {
      ...pemantau,
      memberships: [{ ...pemantau.memberships[0]!, permissions: ['pos.sell', 'finance.view'] }],
    };
    expect(can(tricky, ORG_B, 'pos.sell')).toBe(false);
    expect(can(tricky, ORG_B, 'finance.view')).toBe(true);
  });

  it('organisasi tanpa keanggotaan ditolak, Super Admin selalu diizinkan', () => {
    expect(can(kasir, ORG_B, 'pos.sell')).toBe(false);
    expect(can(superAdmin, ORG_B, 'cash.count')).toBe(true);
  });
});
