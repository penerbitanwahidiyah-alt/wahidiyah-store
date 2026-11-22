import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, renderWithAuth, viewerCtx } from '../../test/helpers';

const listFundBalances = vi.fn();
vi.mock('../../services/finance', () => ({
  listFundBalances: (...a: unknown[]) => listFundBalances(...a),
}));

import { FundsPage } from './FundsPage';

beforeEach(() => {
  listFundBalances.mockResolvedValue({
    ok: true,
    funds: [
      {
        fund_source_id: '1',
        organization_id: ORG_A,
        source_type: 'initial_capital',
        name: 'Modal Awal BTWP',
        is_active: true,
        balance: 1000,
      },
      {
        fund_source_id: '2',
        organization_id: null,
        source_type: 'initial_capital',
        name: 'Modal Bersama',
        is_active: true,
        balance: 250_000,
      },
      {
        fund_source_id: '3',
        organization_id: ORG_A,
        source_type: 'other_income',
        name: 'Pemasukan Lain BTWP',
        is_active: false,
        balance: null,
      },
    ],
  });
});

describe('FundsPage', () => {
  it('menampilkan jenis, cakupan (Organisasi atau Bersama), saldo, dan status dengan ikon+teks', async () => {
    renderWithAuth(<FundsPage />, authValue({ context: viewerCtx, selectedOrgId: ORG_A }));
    const bersama = (await screen.findByText('Modal Bersama')).closest('tr')!;
    expect(within(bersama).getByText('Bersama')).toBeInTheDocument();
    expect(within(bersama).getByText('Rp250.000')).toBeInTheDocument();
    const mati = screen.getByText('Pemasukan Lain BTWP').closest('tr')!;
    expect(within(mati).getByText('Nonaktif')).toBeInTheDocument();
    expect(within(mati).getByText('—')).toBeInTheDocument(); // saldo tidak berhak = tanda hubung
    expect(
      within(screen.getByText('Modal Awal BTWP').closest('tr')!).getByText('Organisasi'),
    ).toBeInTheDocument();
  });
});
