import userEvent from '@testing-library/user-event';
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as FinanceServices from '../services/finance';
import {
  authValue,
  kasirCtx,
  managerCtx,
  renderWithAuth,
  superAdminCtx,
  ORG_A,
  financeCtx,
  viewerCtx,
} from '../test/helpers';
vi.mock('../services/finance', async (importOriginal) => {
  const actual = await importOriginal<typeof FinanceServices>();

  return {
    ...actual,

    listFundBalances: async () => ({
      ok: false as const,
      message: 'Aplikasi belum dikonfigurasi.',
    }),

    listExpenseCategories: async () => ({
      ok: false as const,
      message: 'Aplikasi belum dikonfigurasi.',
    }),

    currentSessionStatus: async () => ({
      ok: false as const,
      message: 'Aplikasi belum dikonfigurasi.',
    }),
  };
});
import { App } from './App';

describe('App (routing dan guard)', () => {
  describe('layar loading awal', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('tidak langsung tampil; baru muncul jika pengecekan sesi lama', () => {
      // CountUp (framer-motion useInView) memakai IntersectionObserver yang tidak ada di jsdom.
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
          takeRecords() {
            return [];
          }
        },
      );
      vi.useFakeTimers();
      renderWithAuth(<App />, authValue({ status: 'loading', context: null }));
      expect(screen.queryByRole('status', { name: 'Memuat Wahidiyah Store' })).toBeNull();
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(screen.getByRole('status', { name: 'Memuat Wahidiyah Store' })).toBeInTheDocument();
    });
  });

  it('belum login: diarahkan ke halaman Masuk', () => {
    renderWithAuth(<App />, authValue({ status: 'signed_out', context: null }), '/produk');

    expect(screen.getByRole('heading', { name: 'Selamat datang' })).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Masuk' })).toBeInTheDocument();
  });

  it('config belum diisi: pesan konfigurasi', () => {
    renderWithAuth(<App />, authValue({ status: 'config_missing', context: null }));
    expect(screen.getByText('Aplikasi belum dikonfigurasi')).toBeInTheDocument();
  });

  it('akun nonaktif dan tanpa profil menampilkan pesan khusus', () => {
    renderWithAuth(<App />, authValue({ status: 'inactive', context: null }));
    expect(screen.getByText('Akun tidak aktif')).toBeInTheDocument();
  });

  it('wajib ganti kata sandi sebelum masuk aplikasi', () => {
    renderWithAuth(<App />, authValue({ mustChangePassword: true }));
    expect(screen.getByRole('heading', { name: 'Ganti kata sandi' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('kasir: menu operasional saja, tanpa menu administrasi', () => {
    renderWithAuth(<App />, authValue({ context: kasirCtx, selectedOrgId: ORG_A }), '/dashboard');
    const nav = screen.getByRole('navigation', { name: 'Navigasi utama' });
    expect(nav).toHaveTextContent('Kasir');
    expect(nav).not.toHaveTextContent('Pengguna');
    expect(nav).not.toHaveTextContent('Keuangan');
    expect(nav).not.toHaveTextContent('Laporan');
  });

  it('Admin yang membuka /pengguna langsung mendapat halaman Tidak ada akses', () => {
    renderWithAuth(<App />, authValue({ context: kasirCtx, selectedOrgId: ORG_A }), '/pengguna');
    expect(screen.getByRole('heading', { name: 'Tidak ada akses' })).toBeInTheDocument();
  });

  it('Super Admin melihat menu Pengguna dan pemilih Gabungan', () => {
    renderWithAuth(
      <App />,
      authValue({ context: superAdminCtx, selectedOrgId: null }),
      '/dashboard',
    );
    expect(screen.getByRole('navigation', { name: 'Navigasi utama' })).toHaveTextContent(
      'Pengguna',
    );
    expect(screen.getAllByRole('option', { name: 'Gabungan' })).toHaveLength(2);
  });

  it('Super Admin membuka Pengaturan dan Organisasi; Admin ditolak', () => {
    const { unmount } = renderWithAuth(
      <App />,
      authValue({ context: superAdminCtx, selectedOrgId: null }),
      '/pengaturan',
    );
    expect(screen.getByRole('tablist', { name: 'Pengaturan sistem' })).toBeInTheDocument();
    unmount();
    renderWithAuth(<App />, authValue({ context: kasirCtx, selectedOrgId: ORG_A }), '/organisasi');
    expect(screen.getByRole('heading', { name: 'Tidak ada akses' })).toBeInTheDocument();
  });

  it('/produk/kategori membuka halaman Kategori (bukan form produk dinamis)', () => {
    renderWithAuth(
      <App />,
      authValue({ context: managerCtx, selectedOrgId: ORG_A }),
      '/produk/kategori',
    );
    expect(screen.getByRole('heading', { name: /^Kategori/ })).toBeInTheDocument();
  });

  it('/inventori/pergerakan membuka halaman Pergerakan Stok', () => {
    renderWithAuth(
      <App />,
      authValue({ context: kasirCtx, selectedOrgId: ORG_A }),
      '/inventori/pergerakan',
    );
    expect(screen.getByRole('heading', { name: /^Pergerakan Stok/ })).toBeInTheDocument();
  });

  it('rute keuangan: pencatat membuka form pengeluaran (bukan halaman ditolak); pemegang hak lihat saja ditolak', async () => {
    const { unmount } = renderWithAuth(
      <App />,
      authValue({ context: financeCtx, selectedOrgId: ORG_A }),
      '/keuangan/pengeluaran/baru',
    );
    // Tanpa Supabase terkonfigurasi, form memuat lalu menampilkan galat muat; yang penting bukan halaman ditolak.
    expect(await screen.findByRole('alert')).toHaveTextContent('Aplikasi belum dikonfigurasi.');
    expect(screen.queryByRole('heading', { name: 'Tidak ada akses' })).not.toBeInTheDocument();
    unmount();
    renderWithAuth(
      <App />,
      authValue({ context: viewerCtx, selectedOrgId: ORG_A }),
      '/keuangan/pengeluaran/baru',
    );
    expect(screen.getByRole('heading', { name: 'Tidak ada akses' })).toBeInTheDocument();
  });

  it('kasir (pos.sell saja) tidak dapat membuka /keuangan', () => {
    renderWithAuth(<App />, authValue({ context: kasirCtx, selectedOrgId: ORG_A }), '/keuangan');
    expect(screen.getByRole('heading', { name: 'Tidak ada akses' })).toBeInTheDocument();
  });

  it('konten halaman dibungkus penanda transisi dan dipasang ulang saat berpindah halaman', async () => {
    const { container } = renderWithAuth(
      <App />,
      authValue({ context: superAdminCtx, selectedOrgId: ORG_A }),
      '/dashboard',
    );
    const before = container.querySelector('main > div[data-page-transition]');
    expect(before).not.toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Produk' }));
    // Mode "wait": halaman lama keluar dulu (±120 ms), baru halaman baru dipasang.
    await waitFor(() => {
      const after = container.querySelector('main > div[data-page-transition]');
      expect(after).not.toBeNull();
      expect(after).not.toBe(before); // elemen baru: animasi masuk diputar ulang
    });
  });

  it('/laporan membuka halaman Laporan untuk Super Admin', () => {
    renderWithAuth(
      <App />,
      authValue({ context: superAdminCtx, selectedOrgId: ORG_A }),
      '/laporan',
    );
    expect(screen.getByRole('heading', { name: /^Laporan/ })).toBeInTheDocument();
  });
});
