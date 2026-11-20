import type { MenuId } from '@wahidiyah/shared';
import {
  BarChart3,
  Boxes,
  Building2,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Users,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface MenuItem {
  id: MenuId;
  label: string;
  path: string;
  icon: LucideIcon;
  /** Milestone yang mengimplementasikan layar ini; undefined = sudah ada. */
  availableIn?: string;
}

export const MENU: Record<MenuId, MenuItem> = {
  dashboard: { id: 'dashboard', label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  kasir: {
    id: 'kasir',
    label: 'Kasir',
    path: '/kasir',
    icon: ShoppingCart,
    availableIn: 'Milestone 6',
  },
  transaksi: {
    id: 'transaksi',
    label: 'Transaksi',
    path: '/transaksi',
    icon: Receipt,
    availableIn: 'Milestone 6',
  },
  produk: {
    id: 'produk',
    label: 'Produk',
    path: '/produk',
    icon: Package,
    availableIn: 'Milestone 4',
  },
  inventori: {
    id: 'inventori',
    label: 'Inventori',
    path: '/inventori',
    icon: Boxes,
    availableIn: 'Milestone 5',
  },
  keuangan: {
    id: 'keuangan',
    label: 'Keuangan',
    path: '/keuangan',
    icon: Wallet,
    availableIn: 'Milestone 7',
  },
  laporan: {
    id: 'laporan',
    label: 'Laporan',
    path: '/laporan',
    icon: BarChart3,
    availableIn: 'Milestone 9',
  },
  pengguna: { id: 'pengguna', label: 'Pengguna', path: '/pengguna', icon: Users },
  organisasi: {
    id: 'organisasi',
    label: 'Organisasi',
    path: '/organisasi',
    icon: Building2,
    availableIn: 'Milestone 3',
  },
  pengaturan: {
    id: 'pengaturan',
    label: 'Pengaturan',
    path: '/pengaturan',
    icon: Settings,
    availableIn: 'Milestone 3',
  },
};
