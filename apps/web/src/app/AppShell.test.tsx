import userEvent from '@testing-library/user-event';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { visibleMenus } from '@wahidiyah/shared';
import { authValue, kasirCtx, renderWithAuth, superAdminCtx, ORG_A } from '../test/helpers';
import { App } from './App';
import { MENU } from './menu';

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

    await userEvent.click(within(dialog).getByRole('radio', { name: 'Produk' }));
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
  // Sidebar desktop dan drawer sama-sama berisi item menu; jsdom tidak menerapkan CSS Tailwind,
  // jadi ambil item pertama (sidebar desktop). Menu utama adalah RubberSegment (role radio).
  const menuLink = (name: string) => screen.getAllByRole('radio', { name })[0] as HTMLElement;

  it('berpindah rute tanpa meninggalkan halaman lama', async () => {
    renderShell();
    await userEvent.click(menuLink('Produk'));

    await waitFor(
      () => {
        expect(pageWrappers()).toHaveLength(1);
        expect(menuLink('Produk')).toHaveAttribute('aria-checked', 'true');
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
        expect(menuLink('Produk')).toHaveAttribute('aria-checked', 'true');
      },
      { timeout: 2000 },
    );
    expect(menuLink('Dashboard')).not.toHaveAttribute('aria-checked', 'true');
  });
});

describe('AppShell: menu utama sebagai RubberSegment vertikal', () => {
  const labelsFor = (ctx: typeof superAdminCtx) =>
    visibleMenus(ctx, ORG_A).map((id) => MENU[id].label);
  const radioNames = (root: HTMLElement) =>
    within(root)
      .getAllByRole('radio')
      .map((r) => r.textContent);

  it('seluruh menu utama berupa radiogroup di dalam navigasi, tanpa tautan ganda', () => {
    renderShell('/dashboard');
    const nav = screen.getByRole('navigation', { name: 'Navigasi utama' });
    const group = within(nav).getByRole('radiogroup', { name: 'Menu utama' });
    expect(radioNames(group)).toEqual(labelsFor(superAdminCtx));
    for (const name of labelsFor(superAdminCtx)) {
      expect(within(nav).queryByRole('link', { name })).not.toBeInTheDocument();
    }
    expect(group.className).toMatch(/grid-flow-row/);
  });

  it('menu mengikuti hak akses: Admin biasa tidak mendapat menu administrasi', () => {
    renderWithAuth(<App />, authValue({ context: kasirCtx, selectedOrgId: ORG_A }), '/dashboard');
    const group = screen.getByRole('radiogroup', { name: 'Menu utama' });
    expect(radioNames(group)).toEqual(labelsFor(kasirCtx));
    expect(radioNames(group)).not.toContain('Pengguna');
    expect(radioNames(group)).not.toContain('Keuangan');
  });

  it('item aktif mengikuti rute, termasuk saat halaman dibuka langsung lewat URL', () => {
    renderShell('/pengaturan');
    expect(screen.getByRole('radio', { name: 'Pengaturan' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Dashboard' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getByRole('tablist', { name: 'Pengaturan sistem' })).toBeInTheDocument();
  });

  it('hanya item aktif yang masuk urutan Tab', () => {
    renderShell('/dashboard');
    const radios = screen.getAllByRole('radio');
    const tabbable = radios.filter((r) => r.getAttribute('tabindex') === '0');
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toHaveAccessibleName('Dashboard');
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

  it('keyboard: End memilih item terakhir dan berpindah halaman', async () => {
    renderShell('/dashboard');
    screen.getByRole('radio', { name: 'Dashboard' }).focus();
    await userEvent.keyboard('{End}');
    expect(await screen.findByRole('tablist', { name: 'Pengaturan sistem' })).toBeInTheDocument();
  });

  it('sidebar diciutkan: segmen tetap dipakai, semua menu tetap ada, logo tetap tampil', async () => {
    renderShell('/dashboard');
    await userEvent.click(screen.getByRole('button', { name: 'Ciutkan sidebar' }));
    expect(screen.getByRole('button', { name: 'Perlebar sidebar' })).toBeInTheDocument();
    const group = screen.getByRole('radiogroup', { name: 'Menu utama' });
    expect(radioNames(group)).toEqual(labelsFor(superAdminCtx));
    expect(screen.getByAltText('Logo Wahidiyah Store')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Perlebar sidebar' }));
    expect(screen.getByRole('button', { name: 'Ciutkan sidebar' })).toBeInTheDocument();
  });

  it('posisi logo dan avatar sama saat sidebar diciutkan maupun dilebarkan', async () => {
    renderShell('/dashboard');
    const header = () => screen.getByAltText('Logo Wahidiyah Store').closest('div')!.parentElement!;
    const profile = () => screen.getByText('Akun aktif').closest('div')!.parentElement!;
    const before = { header: header().className, profile: profile().className };
    expect(before.header).toContain('px-3');
    expect(before.profile).toContain('px-2');
    await userEvent.click(screen.getByRole('button', { name: 'Ciutkan sidebar' }));
    expect(header().className).toBe(before.header);
    expect(profile().className).toBe(before.profile);
    await userEvent.click(screen.getByRole('button', { name: 'Perlebar sidebar' }));
    expect(header().className).toBe(before.header);
    expect(profile().className).toBe(before.profile);
  });

  it('drawer mobile: memilih item menutup drawer dan berpindah halaman', async () => {
    renderShell('/dashboard');
    const dialog = await openDrawer();
    const group = within(dialog).getByRole('radiogroup', { name: 'Menu utama' });
    await userEvent.click(within(group).getByRole('radio', { name: 'Pengaturan' }));
    await expectDrawerClosed();
    expect(document.body.style.overflow).toBe('');
    expect(await screen.findByRole('tablist', { name: 'Pengaturan sistem' })).toBeInTheDocument();
  });
});
