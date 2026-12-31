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
  it('menampilkan 5 menu dan menandai halaman aktif', () => {
    renderAt(<MobileDock menus={ALL} />);
    const group = screen.getByRole('radiogroup', { name: 'Menu cepat' });
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(5);
    expect(screen.getByRole('radio', { name: 'Produk' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Kasir' })).not.toBeChecked();
  });

  it('berpindah halaman saat menu dipilih dengan keyboard', async () => {
    renderAt(<MobileDock menus={ALL} />);
    screen.getByRole('radio', { name: 'Produk' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Inventori' })).toBeChecked();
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
