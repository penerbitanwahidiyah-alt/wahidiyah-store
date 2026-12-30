import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MenuId } from '@wahidiyah/shared';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { dockMenus, MobileDock } from './MobileNav';

const ALL: MenuId[] = [
  'dashboard',
  'kasir',
  'transaksi',
  'produk',
  'inventori',
  'keuangan',
  'pengaturan',
];

function renderAt(ui: ReactNode, route = '/produk') {
  return render(
    <MemoryRouter
      initialEntries={[route]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      {ui}
    </MemoryRouter>,
  );
}

describe('dockMenus', () => {
  it('memilih 5 menu utama dengan Kasir di tengah', () => {
    expect(dockMenus(ALL)).toEqual(['dashboard', 'transaksi', 'kasir', 'produk', 'inventori']);
  });

  it('hanya memuat menu yang boleh dilihat pengguna', () => {
    expect(dockMenus(['kasir', 'produk'])).toEqual(['kasir', 'produk']);
    expect(dockMenus([])).toEqual([]);
  });
});

describe('MobileDock', () => {
  it('menampilkan 5 tautan dan menandai halaman aktif', () => {
    renderAt(<MobileDock menus={ALL} />);
    const nav = screen.getByRole('navigation', { name: 'Navigasi cepat' });
    expect(nav.querySelectorAll('a')).toHaveLength(5);
    expect(screen.getByRole('link', { name: 'Produk' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Kasir' })).not.toHaveAttribute('aria-current');
  });

  it('bersembunyi saat kolom isian fokus agar tidak menutupi keyboard', async () => {
    renderAt(
      <>
        <input aria-label="Cari" />
        <MobileDock menus={ALL} />
      </>,
    );
    const nav = screen.getByRole('navigation', { name: 'Navigasi cepat' });
    expect(nav).not.toHaveClass('translate-y-full');
    await userEvent.click(screen.getByRole('textbox', { name: 'Cari' }));
    expect(nav).toHaveClass('translate-y-full');
  });
});
