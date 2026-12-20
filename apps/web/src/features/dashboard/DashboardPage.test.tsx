import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, posCtx, renderWithAuth, superAdminCtx } from '../../test/helpers';

const dashboardSummary = vi.fn();
vi.mock('../../services/finance', () => ({
  dashboardSummary: (...a: unknown[]) => dashboardSummary(...a),
}));

import { DashboardPage } from './DashboardPage';

const data = (over: Record<string, unknown> = {}) => ({
  sales: { total: 150000.5, tx_count: 12, voided_count: 2, items_sold: 40 },
  daily: [
    { day: '2026-11-19', total: 50000, count: 4 },
    { day: '2026-11-20', total: 100000.5, count: 8 },
  ],
  best_sellers: [
    { product_name: 'Kopi', qty: 25, revenue: 187500 },
    { product_name: 'Teh', qty: 10, revenue: 50000 },
  ],
  recent: [
    {
      id: 't1',
      receipt_no: 'BTWP-00012',
      total_amount: 20001,
      status: 'completed',
      created_at: '2026-11-20T08:30:00Z',
    },
  ],
  finance_visible: true,
  expenses_net: 50000,
  cash_balance: 964000,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  dashboardSummary.mockResolvedValue({ ok: true, data: data() });
});

describe('DashboardPage (W-02)', () => {
  it('kartu penjualan terpisah dari kartu keuangan; pembatalan disebut; kartu keuangan hanya bila berhak', async () => {
    const { unmount } = renderWithAuth(
      <DashboardPage />,
      authValue({ context: superAdminCtx, selectedOrgId: ORG_A }),
    );
    expect(await screen.findByText('Rp150.000,50')).toBeInTheDocument();
    expect(screen.getByText('2 dibatalkan')).toBeInTheDocument();
    expect(screen.getByText('Pengeluaran')).toBeInTheDocument();
    expect(screen.getByText('Saldo kas')).toBeInTheDocument();
    expect(screen.getByText(/Termasuk modal dan dana tambahan/)).toBeInTheDocument();
    unmount();

    dashboardSummary.mockResolvedValue({
      ok: true,
      data: data({ finance_visible: false, expenses_net: null, cash_balance: null }),
    });
    renderWithAuth(<DashboardPage />, authValue({ context: posCtx, selectedOrgId: ORG_A }));
    expect(await screen.findByText('Rp150.000,50')).toBeInTheDocument();
    expect(screen.queryByText('Saldo kas')).not.toBeInTheDocument();
    expect(screen.queryByText('Pengeluaran')).not.toBeInTheDocument();
  });

  it('grafik punya teks alternatif dan tabel; produk terlaris berurutan; transaksi terbaru bertautan', async () => {
    renderWithAuth(<DashboardPage />, authValue({ context: superAdminCtx, selectedOrgId: ORG_A }));
    expect(await screen.findByRole('img', { name: 'Grafik penjualan harian' })).toBeInTheDocument();
    expect(screen.getByText('Lihat sebagai tabel')).toBeInTheDocument();
    const best = screen.getByRole('region', { name: 'Produk terlaris' });
    expect(
      within(best)
        .getAllByRole('listitem')
        .map((li) => li.textContent)[0],
    ).toMatch(/1\. Kopi/);
    expect(screen.getByRole('link', { name: 'BTWP-00012' })).toHaveAttribute(
      'href',
      '/transaksi/t1',
    );
  });

  it('periode diteruskan sebagai rentang WIB ke RPC; mode Gabungan memakai organisasi null', async () => {
    renderWithAuth(<DashboardPage />, authValue({ context: superAdminCtx, selectedOrgId: null }));
    await screen.findByText('Rp150.000,50');
    expect(dashboardSummary).toHaveBeenLastCalledWith(
      null,
      expect.stringMatching(/T17:00:00\.000Z$/),
      expect.stringMatching(/T17:00:00\.000Z$/),
    );
    await userEvent.selectOptions(screen.getByLabelText('Periode'), '7d');
    await waitFor(() => expect(dashboardSummary).toHaveBeenCalledTimes(2));
  });

  it('tanpa penjualan: pesan kosong; error dengan Coba lagi', async () => {
    dashboardSummary.mockResolvedValueOnce({
      ok: true,
      data: data({
        daily: [],
        best_sellers: [],
        recent: [],
        sales: { total: 0, tx_count: 0, voided_count: 0, items_sold: 0 },
      }),
    });
    const { unmount } = renderWithAuth(
      <DashboardPage />,
      authValue({ context: superAdminCtx, selectedOrgId: ORG_A }),
    );
    expect(await screen.findByText('Belum ada penjualan pada periode ini.')).toBeInTheDocument();
    unmount();
    dashboardSummary.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    renderWithAuth(<DashboardPage />, authValue({ context: superAdminCtx, selectedOrgId: ORG_A }));
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
  });

  it('akses cepat: kartu MagicBento berupa tautan SPA sesuai hak akses; menu Dashboard tidak ditampilkan', async () => {
    const { unmount } = renderWithAuth(
      <DashboardPage />,
      authValue({ context: superAdminCtx, selectedOrgId: ORG_A }),
    );
    await screen.findByText('Rp150.000,50');
    const quick = screen.getByRole('region', { name: 'Akses cepat' });
    expect(within(quick).getByRole('link', { name: /Buka Kasir/ })).toHaveAttribute(
      'href',
      '/kasir',
    );
    expect(within(quick).getByRole('link', { name: /Buka Keuangan/ })).toHaveAttribute(
      'href',
      '/keuangan',
    );
    expect(within(quick).queryByRole('link', { name: /Buka Dashboard/ })).not.toBeInTheDocument();
    unmount();

    renderWithAuth(<DashboardPage />, authValue({ context: posCtx, selectedOrgId: ORG_A }));
    await screen.findByText('Rp150.000,50');
    const limited = screen.getByRole('region', { name: 'Akses cepat' });
    expect(within(limited).getByRole('link', { name: /Buka Kasir/ })).toBeInTheDocument();
    expect(within(limited).queryByRole('link', { name: /Buka Keuangan/ })).not.toBeInTheDocument();
  });

  it('keadaan galat memakai token danger tanpa warna hardcoded', async () => {
    dashboardSummary.mockResolvedValueOnce({ ok: false, message: 'Gagal memuat.' });
    renderWithAuth(<DashboardPage />, authValue({ context: superAdminCtx, selectedOrgId: ORG_A }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveClass('bg-danger-soft', 'text-danger');
    expect(alert.className).not.toMatch(/neutral|white/);
  });

  it('respons basi dari periode sebelumnya diabaikan', async () => {
    let resolveFirst: (v: unknown) => void = () => undefined;
    dashboardSummary
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce({
        ok: true,
        data: data({ sales: { total: 777000, tx_count: 1, voided_count: 0, items_sold: 1 } }),
      });
    renderWithAuth(<DashboardPage />, authValue({ context: superAdminCtx, selectedOrgId: ORG_A }));

    await userEvent.selectOptions(screen.getByLabelText('Periode'), '7d');
    expect(await screen.findByText('Rp777.000')).toBeInTheDocument();

    // Respons periode lama datang terlambat: tidak boleh menimpa data terbaru.
    resolveFirst({ ok: true, data: data() });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText('Rp777.000')).toBeInTheDocument();
    expect(screen.queryByText('Rp150.000,50')).not.toBeInTheDocument();
  });
});
