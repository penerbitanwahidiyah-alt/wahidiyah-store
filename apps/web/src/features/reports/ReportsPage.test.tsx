import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, renderWithAuth, superAdminCtx } from '../../test/helpers';

const loadSales = vi.fn().mockResolvedValue({
  ok: true,
  report: {
    summary: {
      total: 0,
      tx_count: 0,
      items_sold: 0,
      avg_per_tx: 0,
      voided_count: 0,
      voided_total: 0,
    },
    daily: [],
    best_sellers: [],
    by_category: [],
    voided: [],
  },
});
vi.mock('../../services/reportFilters', async (original) => ({
  ...(await original<object>()),
  loadSales: (...a: unknown[]) => loadSales(...a),
}));

import { ReportsPage } from './ReportsPage';

describe('Filter Laporan', () => {
  it('semua ekspor terkunci sampai filter diterapkan, dan terkunci lagi bila filter berubah', async () => {
    renderWithAuth(<ReportsPage />, authValue({ context: superAdminCtx, selectedOrgId: ORG_A }));
    const exports = () =>
      ['Ekspor CSV', 'Cetak / PDF', 'Unduh PDF', 'Unduh Excel'].map((name) =>
        screen.getByRole('button', { name }),
      );
    exports().forEach((b) => expect(b).toBeDisabled());

    await userEvent.selectOptions(screen.getByLabelText('Status transaksi'), 'completed');
    await userEvent.click(screen.getByRole('button', { name: 'Tampilkan' }));
    expect(loadSales).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }));
    exports().forEach((b) => expect(b).toBeEnabled());

    await userEvent.type(screen.getByLabelText('Nomor struk'), 'X');
    exports().forEach((b) => expect(b).toBeDisabled());
  });
});
