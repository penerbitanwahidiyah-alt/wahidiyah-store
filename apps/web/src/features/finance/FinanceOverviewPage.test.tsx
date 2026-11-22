import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, financeCtx, renderWithAuth, superAdminCtx } from '../../test/helpers';

const listFundBalances = vi.fn();
const currentSessionStatus = vi.fn();
const openCashSession = vi.fn();

vi.mock('../../services/finance', () => ({
  listFundBalances: (...a: unknown[]) => listFundBalances(...a),
  currentSessionStatus: (...a: unknown[]) => currentSessionStatus(...a),
  openCashSession: (...a: unknown[]) => openCashSession(...a),
}));

import { FinanceOverviewPage } from './FinanceOverviewPage';

const f = (
  id: string,
  type: string,
  name: string,
  balance: number | null,
  org: string | null = ORG_A,
) => ({
  fund_source_id: id,
  organization_id: org,
  source_type: type,
  name,
  is_active: true,
  balance,
});
const funds = [
  f('1', 'initial_capital', 'Modal Awal BTWP', 950_000),
  f('2', 'sales_proceeds', 'Hasil Penjualan BTWP', 200_000),
  f('3', 'cash_variance', 'Selisih Kas BTWP', -5_000),
  f('4', 'initial_capital', 'Modal Bersama', 480_000, null),
];

beforeEach(() => {
  vi.clearAllMocks();
  listFundBalances.mockResolvedValue({ ok: true, funds });
  currentSessionStatus.mockResolvedValue({
    ok: true,
    status: 'open',
    openedAt: '2026-11-20T01:00:00Z',
  });
  openCashSession.mockResolvedValue({ ok: true });
});

const render = (ctx = financeCtx, org: string | null = ORG_A) =>
  renderWithAuth(<FinanceOverviewPage />, authValue({ context: ctx, selectedOrgId: org }));

describe('FinanceOverviewPage', () => {
  it('mode Gabungan: meminta memilih organisasi', () => {
    render(financeCtx, null);
    expect(screen.getByText(/Pilih salah satu organisasi/)).toBeInTheDocument();
    expect(listFundBalances).not.toHaveBeenCalled();
  });

  it('menampilkan saldo per sumber dana, terpisah antara milik organisasi dan bersama; selisih kas bertanda sistem', async () => {
    render();
    expect(await screen.findByText('Rp950.000')).toBeInTheDocument();
    expect(screen.getByText('Rp200.000')).toBeInTheDocument();
    expect(screen.getByText('-Rp5.000')).toBeInTheDocument();
    expect(screen.getByText('Selisih kas (sistem)')).toBeInTheDocument();
    const shared = screen.getByRole('heading', { name: 'Sumber dana bersama' }).closest('section')!;
    expect(within(shared).getByText('Rp480.000')).toBeInTheDocument();
    expect(screen.getByText(/bukan pendapatan/)).toBeInTheDocument();
  });

  it('sesi terbuka: badge ikon+teks dan waktu WIB; tanpa tombol Buka Kas', async () => {
    render();
    expect(await screen.findByText('Kas Terbuka')).toBeInTheDocument();
    expect(screen.getByText(/sejak/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buka Kas' })).not.toBeInTheDocument();
  });

  it('sesi tertutup: Admin tidak punya tombol Buka Kas; Super Admin dapat membuka dan data dimuat ulang', async () => {
    currentSessionStatus.mockResolvedValue({ ok: true, status: 'closed', openedAt: null });
    const { unmount } = render();
    expect(await screen.findByText('Kas Tertutup')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buka Kas' })).not.toBeInTheDocument();
    unmount();

    render(superAdminCtx);
    await userEvent.click(await screen.findByRole('button', { name: 'Buka Kas' }));
    await waitFor(() => expect(openCashSession).toHaveBeenCalledWith(ORG_A));
    expect(await screen.findByRole('status')).toHaveTextContent('Kas dibuka.');
  });

  it('gagal membuka kas menampilkan pesan dari server', async () => {
    currentSessionStatus.mockResolvedValue({ ok: true, status: 'closed', openedAt: null });
    openCashSession.mockResolvedValueOnce({
      ok: false,
      message: 'Kas organisasi ini sudah terbuka.',
    });
    render(superAdminCtx);
    await userEvent.click(await screen.findByRole('button', { name: 'Buka Kas' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('sudah terbuka');
  });

  it('error memuat menampilkan Coba lagi', async () => {
    listFundBalances.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText('Rp950.000')).toBeInTheDocument();
  });
});
