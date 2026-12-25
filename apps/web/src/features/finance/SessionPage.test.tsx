import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ORG_A,
  authValue,
  counterCtx,
  financeCtx,
  renderWithAuth,
  superAdminCtx,
} from '../../test/helpers';

const listCashSessions = vi.fn();
const cashFlowSummary = vi.fn();
const submitCashCount = vi.fn();
const closeCashSession = vi.fn();
const openCashSession = vi.fn();
const currentSessionStatus = vi.fn();

vi.mock('../../services/finance', () => ({
  listCashSessions: (...a: unknown[]) => listCashSessions(...a),
  cashFlowSummary: (...a: unknown[]) => cashFlowSummary(...a),
  submitCashCount: (...a: unknown[]) => submitCashCount(...a),
  closeCashSession: (...a: unknown[]) => closeCashSession(...a),
  openCashSession: (...a: unknown[]) => openCashSession(...a),
  currentSessionStatus: (...a: unknown[]) => currentSessionStatus(...a),
}));

import { differenceLabel } from './difference';
import { SessionPage } from './SessionPage';

const session = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  organization_id: ORG_A,
  status: 'open',
  opening_balance: 0,
  opened_at: '2026-11-20T01:00:00Z',
  opened_by_name: 'Super',
  counted_cash: null,
  counted_by_name: null,
  system_balance_at_close: null,
  difference: null,
  closed_at: null,
  closed_by_name: null,
  close_note: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  listCashSessions.mockResolvedValue({ ok: true, sessions: [session()] });
  cashFlowSummary.mockResolvedValue({
    ok: true,
    flow: { ending_balance: 965001, session: { id: 's1', status: 'open' } },
  });
  submitCashCount.mockResolvedValue({ ok: true });
  closeCashSession.mockResolvedValue({ ok: true });
  openCashSession.mockResolvedValue({ ok: true });
  currentSessionStatus.mockResolvedValue({
    ok: true,
    status: 'open',
    openedAt: null,
    salesSessionId: null,
  });
});

const render = (ctx = superAdminCtx) =>
  renderWithAuth(<SessionPage />, authValue({ context: ctx, selectedOrgId: ORG_A }));

describe('differenceLabel', () => {
  it('cocok, lebih, dan kurang dengan teks (bukan hanya warna)', () => {
    expect(differenceLabel(0)).toEqual({ text: 'Cocok', tone: 'success' });
    expect(differenceLabel(70_000).text).toBe('Lebih Rp700');
    expect(differenceLabel(-100_100).text).toBe('Kurang Rp1.001');
  });
});

describe('SessionPage (W-14b)', () => {
  it('sesi penjualan masih terbuka: tutup kas nonaktif walau uang fisik sudah diinput', async () => {
    listCashSessions.mockResolvedValue({
      ok: true,
      sessions: [session({ counted_cash: 965001 })],
    });
    currentSessionStatus.mockResolvedValue({
      ok: true,
      status: 'open',
      openedAt: null,
      salesSessionId: 'ss1',
    });
    render();
    expect(await screen.findByText(/Sesi penjualan masih terbuka/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mulai Tutup Kas' })).toBeDisabled();
  });

  it('sesi terbuka: saldo sistem tampil; tutup kas nonaktif sampai uang fisik diinput', async () => {
    render();
    expect(await screen.findByTestId('system-balance')).toHaveTextContent('Rp965.001');
    expect(screen.getByText('Uang fisik belum diinput.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mulai Tutup Kas' })).toBeDisabled();
  });

  it('petugas cash.count menginput uang fisik sebagai string desimal', async () => {
    render(counterCtx);
    await userEvent.type(await screen.findByLabelText('Uang fisik (hasil hitung)'), '964000');
    await userEvent.click(screen.getByRole('button', { name: 'Simpan hitungan' }));
    await waitFor(() => expect(submitCashCount).toHaveBeenCalledWith('s1', '964000.00'));
    expect(await screen.findByRole('status')).toHaveTextContent('Uang fisik disimpan.');
  });

  it('petugas cash.count tidak melihat tombol tutup atau buka kas; pencatat biasa tidak dapat menginput uang fisik', async () => {
    const { unmount } = render(counterCtx);
    await screen.findByTestId('system-balance');
    expect(screen.queryByRole('button', { name: 'Mulai Tutup Kas' })).not.toBeInTheDocument();
    unmount();
    render(financeCtx);
    await screen.findByTestId('system-balance');
    expect(screen.queryByLabelText('Uang fisik (hasil hitung)')).not.toBeInTheDocument();
  });

  it('Super Admin: selisih ditampilkan, konfirmasi bertahap, lalu tutup kas dengan catatan', async () => {
    listCashSessions.mockResolvedValue({
      ok: true,
      sessions: [session({ counted_cash: 964000, counted_by_name: 'Budi' })],
    });
    render();
    expect(await screen.findByTestId('difference')).toHaveTextContent('Kurang Rp1.001');
    await userEvent.click(screen.getByRole('button', { name: 'Mulai Tutup Kas' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByTestId('confirm-difference')).toHaveTextContent('Kurang Rp1.001');
    expect(within(dialog).getByText(/tidak dapat diubah/)).toBeInTheDocument();
    await userEvent.type(
      within(dialog).getByLabelText('Catatan (opsional)'),
      ' Uang pecahan kurang ',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Tutup Kas' }));
    await waitFor(() => expect(closeCashSession).toHaveBeenCalledWith('s1', 'Uang pecahan kurang'));
    expect(await screen.findByRole('status')).toHaveTextContent('Kas ditutup.');
  });

  it('kesalahan server saat menutup ditampilkan (mis. hitungan belum ada)', async () => {
    listCashSessions.mockResolvedValue({ ok: true, sessions: [session({ counted_cash: 965001 })] });
    closeCashSession.mockResolvedValueOnce({
      ok: false,
      message: 'Uang fisik belum diinput. Minta petugas menghitung uang fisik dulu.',
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Mulai Tutup Kas' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Tutup Kas' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Uang fisik belum diinput');
  });

  it('sesi tertutup: Super Admin dapat Buka Kas; riwayat menampilkan selisih dan pelaku', async () => {
    listCashSessions.mockResolvedValue({
      ok: true,
      sessions: [
        session({
          id: 's0',
          status: 'closed',
          counted_cash: 964000,
          system_balance_at_close: 965001,
          difference: -1001,
          closed_at: '2026-11-20T10:00:00Z',
          closed_by_name: 'Super',
        }),
      ],
    });
    cashFlowSummary.mockResolvedValue({ ok: true, flow: null });
    render();
    expect(await screen.findByText('Kas Tertutup')).toBeInTheDocument();
    expect(screen.getByText('Kurang Rp1.001')).toBeInTheDocument();
    expect(screen.getByText('Ditutup: Super')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Buka Kas' }));
    await waitFor(() => expect(openCashSession).toHaveBeenCalledWith(ORG_A));
  });

  it('error memuat menampilkan Coba lagi', async () => {
    listCashSessions.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
  });
});
