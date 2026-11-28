import { screen, waitFor } from '@testing-library/react';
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
});
