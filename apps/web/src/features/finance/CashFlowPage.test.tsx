import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, financeCtx, renderWithAuth } from '../../test/helpers';

const listCashSessions = vi.fn();
const cashFlowSummary = vi.fn();
const listFundBalances = vi.fn();
vi.mock('../../services/finance', () => ({
  listCashSessions: (...a: unknown[]) => listCashSessions(...a),
  cashFlowSummary: (...a: unknown[]) => cashFlowSummary(...a),
  listFundBalances: (...a: unknown[]) => listFundBalances(...a),
}));

import { CashFlowPage } from './CashFlowPage';

const flow = {
  session: {
    id: 's1',
    status: 'closed',
    opened_at: '2026-11-20T01:00:00Z',
    closed_at: '2026-11-20T10:00:00Z',
    opening_balance: 0,
    counted_cash: 964000,
    system_balance_at_close: 965001,
    difference: -1001,
  },
  inflow: {
    sales: 15001,
    income: 1_000_000,
    expense_reversal: 0,
    count_adjustment: 0,
    total: 1_015_001,
  },
  outflow: {
    expense: 50_000,
    sale_void: 0,
    income_reversal: 0,
    count_adjustment: 1001,
    total: 51_001,
  },
  ending_balance: 964_000,
  net_sales: 15001,
  net_expenses: 50_000,
  net_other_income: 1_000_000,
  operating_result: -34_999,
};

beforeEach(() => {
  vi.clearAllMocks();
  listCashSessions.mockResolvedValue({
    ok: true,
    sessions: [
      { id: 's1', status: 'closed', opened_at: '2026-11-20T01:00:00Z' },
      { id: 's2', status: 'open', opened_at: '2026-11-21T01:00:00Z' },
    ],
  });
  cashFlowSummary.mockResolvedValue({ ok: true, flow });
  listFundBalances.mockResolvedValue({
    ok: true,
    funds: [
      {
        fund_source_id: 'f1',
        organization_id: ORG_A,
        source_type: 'initial_capital',
        name: 'Modal Awal BTWP',
        is_active: true,
        balance: 950_000,
      },
    ],
  });
});

const render = () =>
  renderWithAuth(<CashFlowPage />, authValue({ context: financeCtx, selectedOrgId: ORG_A }));

describe('CashFlowPage (W-14)', () => {
  it('kartu arus kas dan rumus saldo akhir; hasil operasional tidak memuat modal', async () => {
    render();
    expect(await screen.findByText('Rp964.000')).toBeInTheDocument(); // saldo akhir
    expect(screen.getByText('Rp1.015.001')).toBeInTheDocument();
    expect(
      screen.getByText(/Saldo akhir = saldo awal \+ kas masuk − kas keluar/),
    ).toBeInTheDocument();
    expect(screen.getByTestId('operating-result')).toHaveTextContent('-Rp34.999');
    expect(screen.getByText(/Tidak termasuk modal awal/)).toBeInTheDocument();
    expect(screen.getByText(/uang fisik Rp964\.000/)).toBeInTheDocument();
  });

  it('pilih sesi memuat ulang dengan id sesi; saldo per sumber dana ditampilkan', async () => {
    render();
    await screen.findByText('Rp964.000');
    expect(screen.getByText('Modal Awal BTWP')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Sesi kas'), 's2');
    await waitFor(() => expect(cashFlowSummary).toHaveBeenLastCalledWith(ORG_A, 's2'));
  });

  it('belum ada sesi dan error', async () => {
    cashFlowSummary.mockResolvedValueOnce({ ok: true, flow: null });
    const { unmount } = render();
    expect(await screen.findByText('Belum ada sesi kas.')).toBeInTheDocument();
    unmount();
    cashFlowSummary.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
  });

  describe('Rincian sesi: penjualan dan pembatalan dipisah', () => {
    const voidFlow = {
      session: {
        id: 's3',
        status: 'open',
        opened_at: '2026-11-22T01:00:00Z',
        closed_at: null,
        opening_balance: 100_000,
        counted_cash: null,
        system_balance_at_close: null,
        difference: null,
      },
      inflow: {
        sales: 108_000,
        income: 1_000_000,
        expense_reversal: 2000,
        count_adjustment: 300,
        total: 1_110_300,
      },
      outflow: {
        expense: 50_000,
        sale_void: 108_000,
        income_reversal: 5000,
        count_adjustment: 0,
        total: 163_000,
      },
      ending_balance: 1_047_300,
      net_sales: 0,
      net_expenses: 48_000,
      net_other_income: 995_000,
      operating_result: -48_000,
    };

    const cells = (label: string) => {
      const row = screen.getByText(label, { selector: 'td' }).closest('tr');
      expect(row).not.toBeNull();
      const [, inn, out] = within(row as HTMLElement).getAllByRole('cell');
      return { inn: inn?.textContent, out: out?.textContent };
    };

    it('sale tampil sebagai Penjualan di kolom Masuk; sale_void sebagai Pembatalan penjualan di kolom Keluar', async () => {
      cashFlowSummary.mockResolvedValue({ ok: true, flow: voidFlow });
      render();
      await screen.findByText('Pembatalan penjualan');
      expect(cells('Penjualan')).toEqual({ inn: 'Rp108.000', out: 'Rp0' });
      expect(cells('Pembatalan penjualan')).toEqual({ inn: 'Rp0', out: 'Rp108.000' });
    });

    it('nilai pembatalan tidak lagi tampil pada baris Penjualan dan tidak dihitung dua kali', async () => {
      cashFlowSummary.mockResolvedValue({ ok: true, flow: voidFlow });
      render();
      await screen.findByText('Pembatalan penjualan');
      expect(cells('Penjualan').out).toBe('Rp0');
      const tbody = screen.getByText('Penjualan', { selector: 'td' }).closest('tbody');
      const rows = within(tbody as HTMLElement).getAllByRole('row');
      const sum = (col: 1 | 2) =>
        rows.reduce((acc, r) => {
          const txt = within(r).getAllByRole('cell')[col]?.textContent ?? '';
          return acc + Number(txt.replace(/[^0-9]/g, ''));
        }, 0);
      // Jumlah kolom = total arus kas dari RPC: tidak ada nilai yang tampil dua kali.
      expect(sum(1)).toBe(voidFlow.inflow.total);
      expect(sum(2)).toBe(voidFlow.outflow.total);
    });

    it('pembalikan pemasukan/pengeluaran tetap terpisah dan penyesuaian kas mengikuti arah', async () => {
      cashFlowSummary.mockResolvedValue({ ok: true, flow: voidFlow });
      render();
      await screen.findByText('Pembatalan penjualan');
      expect(cells('Modal, dana tambahan, pemasukan lain')).toEqual({
        inn: 'Rp1.000.000',
        out: 'Rp0',
      });
      expect(cells('Pembalikan pemasukan')).toEqual({ inn: 'Rp0', out: 'Rp5.000' });
      expect(cells('Pengeluaran')).toEqual({ inn: 'Rp0', out: 'Rp50.000' });
      expect(cells('Pembalikan pengeluaran')).toEqual({ inn: 'Rp2.000', out: 'Rp0' });
      expect(cells('Selisih kas (penyesuaian)')).toEqual({ inn: 'Rp300', out: 'Rp0' });
    });

    it('selisih kas keluar tampil di kolom Keluar', async () => {
      cashFlowSummary.mockResolvedValue({
        ok: true,
        flow: {
          ...voidFlow,
          inflow: { ...voidFlow.inflow, count_adjustment: 0 },
          outflow: { ...voidFlow.outflow, count_adjustment: 1001 },
        },
      });
      render();
      await screen.findByText('Pembatalan penjualan');
      expect(cells('Selisih kas (penyesuaian)')).toEqual({ inn: 'Rp0', out: 'Rp1.001' });
    });

    it('kartu total, saldo akhir (saldo awal + masuk − keluar) dan hasil operasional tidak berubah', async () => {
      cashFlowSummary.mockResolvedValue({ ok: true, flow: voidFlow });
      render();
      await screen.findByText('Pembatalan penjualan');
      expect(screen.getByText('Rp1.110.300')).toBeInTheDocument(); // kas masuk
      expect(screen.getByText('Rp163.000')).toBeInTheDocument(); // kas keluar
      expect(screen.getByText('Rp1.047.300')).toBeInTheDocument(); // saldo akhir
      expect(
        voidFlow.session.opening_balance + voidFlow.inflow.total - voidFlow.outflow.total,
      ).toBe(voidFlow.ending_balance);
      // penjualan bersih (108.000 − 108.000) − pengeluaran bersih (50.000 − 2.000)
      expect(voidFlow.net_sales - voidFlow.net_expenses).toBe(voidFlow.operating_result);
      expect(screen.getByTestId('operating-result')).toHaveTextContent('-Rp48.000');
    });

    it('tanpa pembatalan penjualan, baris tetap tampil dengan Rp0', async () => {
      render(); // fixture awal: sale_void = 0
      await screen.findByText('Pembatalan penjualan');
      expect(cells('Penjualan')).toEqual({ inn: 'Rp15.001', out: 'Rp0' });
      expect(cells('Pembatalan penjualan')).toEqual({ inn: 'Rp0', out: 'Rp0' });
    });
  });
});
