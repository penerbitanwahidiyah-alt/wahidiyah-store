import userEvent from '@testing-library/user-event';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { authValue, kasirCtx, renderWithAuth, superAdminCtx, ORG_A } from '../test/helpers';
import { App } from './App';

function renderShell(path = '/dashboard') {
  return renderWithAuth(<App />, authValue({ context: superAdminCtx, selectedOrgId: ORG_A }), path);
}

async function openDrawer() {
  await userEvent.click(screen.getByRole('button', { name: 'Buka menu navigasi' }));
  return screen.getByRole('dialog', { name: 'Menu navigasi' });
}

async function expectDrawerClosed() {
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Menu navigasi' })).not.toBeInTheDocument();
  });
}

describe('AppShell: drawer navigasi mobile', () => {
  it('terbuka lewat tombol menu, fokus masuk ke drawer, scroll latar terkunci', async () => {
    renderShell();
    expect(screen.queryByRole('dialog', { name: 'Menu navigasi' })).not.toBeInTheDocument();

    const dialog = await openDrawer();
    expect(dialog).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    expect(within(dialog).getByRole('navigation', { name: 'Navigasi utama' })).toBeInTheDocument();
  });

  it('Escape menutup drawer, melepas kunci scroll, dan mengembalikan fokus ke tombol menu', async () => {
    renderShell();
    await openDrawer();

    await userEvent.keyboard('{Escape}');
    await expectDrawerClosed();

    expect(document.body.style.overflow).toBe('');
    expect(screen.getByRole('button', { name: 'Buka menu navigasi' })).toHaveFocus();
  });

  it('klik overlay menutup drawer', async () => {
    renderShell();
    await openDrawer();

    await userEvent.click(screen.getByRole('button', { name: 'Tutup menu navigasi' }));
    await expectDrawerClosed();
  });

  it('tombol Tutup di dalam drawer menutup drawer', async () => {
    renderShell();
    const dialog = await openDrawer();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Tutup menu' }));
    await expectDrawerClosed();
  });

  it('memilih menu menutup drawer dan berpindah halaman', async () => {
    renderShell();
    const dialog = await openDrawer();

    await userEvent.click(within(dialog).getByRole('link', { name: 'Produk' }));
    await expectDrawerClosed();
    expect(document.body.style.overflow).toBe('');
  });

  it('Tab tidak keluar dari drawer', async () => {
    renderShell();
    const dialog = await openDrawer();

    for (let i = 0; i < 40; i += 1) {
      await userEvent.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });
});

describe('AppShell: transisi halaman', () => {
  const pageWrappers = () => document.querySelectorAll('[data-page-transition]');
  // Sidebar desktop dan drawer sama-sama berisi tautan menu; jsdom tidak menerapkan CSS Tailwind,
  // jadi ambil tautan pertama (sidebar desktop).
  const menuLink = (name: string) => screen.getAllByRole('link', { name })[0] as HTMLElement;

  it('berpindah rute tanpa meninggalkan halaman lama', async () => {
    renderShell();
    await userEvent.click(menuLink('Produk'));

    await waitFor(
      () => {
        expect(pageWrappers()).toHaveLength(1);
        expect(menuLink('Produk')).toHaveAttribute('aria-current', 'page');
      },
      { timeout: 2000 },
    );
  });

  it('navigasi cepat berulang berakhir di rute terakhir dan tidak menumpuk', async () => {
    renderShell();
    await userEvent.click(menuLink('Produk'));
    await userEvent.click(menuLink('Dashboard'));
    await userEvent.click(menuLink('Produk'));

    await waitFor(
      () => {
        expect(pageWrappers()).toHaveLength(1);
        expect(menuLink('Produk')).toHaveAttribute('aria-current', 'page');
      },
      { timeout: 2000 },
    );
    expect(menuLink('Dashboard')).not.toHaveAttribute('aria-current', 'page');
  });
});

describe('AppShell: RubberSegment untuk menu administrasi', () => {
  const ADMIN = ['Pengguna', 'Organisasi', 'Pengaturan'];

  it('Super Admin: menu administrasi berupa radiogroup di dalam navigasi utama, tanpa duplikasi tautan', () => {
    renderShell('/dashboard');
    const nav = screen.getByRole('navigation', { name: 'Navigasi utama' });
    const group = within(nav).getByRole('radiogroup', { name: 'Menu administrasi' });
    expect(
      within(group)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual(ADMIN);
    for (const name of ADMIN) {
      expect(within(nav).queryByRole('link', { name })).not.toBeInTheDocument();
    }
    // Menu operasional tetap berupa tautan.
    expect(within(nav).getByRole('link', { name: 'Produk' })).toBeInTheDocument();
  });

  it('di luar rute administrasi tidak ada item yang terpilih', () => {
    renderShell('/dashboard');
    const group = screen.getByRole('radiogroup', { name: 'Menu administrasi' });
    for (const radio of within(group).getAllByRole('radio')) {
      expect(radio).toHaveAttribute('aria-checked', 'false');
    }
  });

  it('item aktif mengikuti rute, termasuk saat halaman dibuka langsung lewat URL', () => {
    renderShell('/pengaturan');
    expect(screen.getByRole('radio', { name: 'Pengaturan' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Pengguna' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getByRole('tablist', { name: 'Pengaturan sistem' })).toBeInTheDocument();
  });

  it('memilih item dengan klik berpindah halaman dan menandai item aktif', async () => {
    renderShell('/dashboard');
    await userEvent.click(screen.getByRole('radio', { name: 'Pengaturan' }));
    expect(await screen.findByRole('tablist', { name: 'Pengaturan sistem' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Pengaturan' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('keyboard: fokus lalu Enter pada item berpindah halaman', async () => {
    renderShell('/dashboard');
    screen.getByRole('radio', { name: 'Pengaturan' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('tablist', { name: 'Pengaturan sistem' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Pengaturan' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('keyboard: tanpa pilihan, hanya item pertama yang masuk urutan Tab', () => {
    renderShell('/dashboard');
    const [first, ...rest] = screen.getAllByRole('radio');
    expect(first).toHaveAttribute('tabindex', '0');
    for (const radio of rest) expect(radio).toHaveAttribute('tabindex', '-1');
  });

  it('sidebar diciutkan: menu administrasi kembali menjadi tautan ikon, tidak ada yang hilang', async () => {
    renderShell('/dashboard');
    await userEvent.click(screen.getByRole('button', { name: 'Ciutkan sidebar' }));
    const nav = screen.getByRole('navigation', { name: 'Navigasi utama' });
    expect(within(nav).queryByRole('radiogroup')).not.toBeInTheDocument();
    for (const name of ADMIN) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    }
  });

  it('Admin biasa tidak mendapat menu administrasi', () => {
    renderWithAuth(<App />, authValue({ context: kasirCtx, selectedOrgId: ORG_A }), '/dashboard');
    expect(screen.queryByRole('radiogroup', { name: 'Menu administrasi' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Navigasi utama' })).not.toHaveTextContent(
      'Pengguna',
    );
  });

  it('drawer mobile: memilih item menutup drawer dan berpindah halaman', async () => {
    renderShell('/dashboard');
    const dialog = await openDrawer();
    const group = within(dialog).getByRole('radiogroup', { name: 'Menu administrasi' });
    await userEvent.click(within(group).getByRole('radio', { name: 'Pengaturan' }));
    await expectDrawerClosed();
    expect(document.body.style.overflow).toBe('');
    expect(await screen.findByRole('tablist', { name: 'Pengaturan sistem' })).toBeInTheDocument();
  });
});
