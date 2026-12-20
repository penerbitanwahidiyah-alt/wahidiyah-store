import userEvent from '@testing-library/user-event';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { authValue, renderWithAuth, superAdminCtx, ORG_A } from '../test/helpers';
import { App } from './App';

function renderShell(path = '/dashboard') {
  return renderWithAuth(
    <App />,
    authValue({ context: superAdminCtx, selectedOrgId: ORG_A }),
    path,
  );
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
