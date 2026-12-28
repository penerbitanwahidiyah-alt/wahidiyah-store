import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ORG_A,
  ORG_B,
  authValue,
  posCtx,
  renderWithAuth,
  superAdminCtx,
  voidCtx,
} from '../../test/helpers';

const listTransactions = vi.fn();
const getTransaction = vi.fn();
const voidSale = vi.fn();

vi.mock('../../services/pos', () => ({
  listTransactions: (...a: unknown[]) => listTransactions(...a),
  getTransaction: (...a: unknown[]) => getTransaction(...a),
  voidSale: (...a: unknown[]) => voidSale(...a),
}));

import { TransactionDetailPage } from './TransactionDetailPage';
import { TransactionsPage } from './TransactionsPage';

const tx = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  organization_id: ORG_A,
  receipt_no: 'BTWP-00001',
  status: 'completed',
  total_amount: 20001,
  amount_received: 50000,
  change_amount: 29999,
  has_oversell: false,
  oversell_reason: null,
  created_by_name: 'Budi',
  created_at: '2026-11-20T08:30:00Z',
  voided_by_name: null,
  voided_at: null,
  void_reason: null,
  item_count: 3,
  ...over,
});
const items = [
  { product_id: 'k', product_name: 'Kopi', unit_price: 7500.5, quantity: 2, subtotal: 15001 },
  { product_id: 't', product_name: 'Teh', unit_price: 5000, quantity: 1, subtotal: 5000 },
];

beforeEach(() => {
  vi.clearAllMocks();
  listTransactions.mockResolvedValue({
    ok: true,
    rows: [
      tx(),
      tx({ id: 't2', receipt_no: 'BTWP-00002', status: 'voided', has_oversell: true }),
      tx({ id: 't3', receipt_no: 'BTWP-00003' }),
    ],
    hasMore: true,
  });
  getTransaction.mockResolvedValue({ ok: true, transaction: tx(), items });
  voidSale.mockResolvedValue({ ok: true });
});

describe('TransactionsPage (W-09)', () => {
  const render = () =>
    renderWithAuth(<TransactionsPage />, authValue({ context: posCtx, selectedOrgId: ORG_A }));

  it('daftar dengan tautan detail, total, status berikon+teks, dan penanda melebihi stok', async () => {
    render();
    expect(await screen.findByRole('link', { name: 'BTWP-00001' })).toHaveAttribute(
      'href',
      '/transaksi/t1',
    );
    const voided = screen.getByRole('link', { name: 'BTWP-00002' }).closest('tr')!;
    expect(within(voided).getByText('Dibatalkan')).toBeInTheDocument();
    expect(within(voided).getByText('Melebihi stok')).toBeInTheDocument();
    expect(
      within(screen.getByRole('link', { name: 'BTWP-00001' }).closest('tr')!).getByText('Rp20.001'),
    ).toBeInTheDocument();
  });

  it('filter diteruskan ke kueri dan mereset halaman; pagination', async () => {
    render();
    await screen.findByRole('link', { name: 'BTWP-00001' });
    await userEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
    await waitFor(() =>
      expect(listTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 })),
    );
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'voided');
    await waitFor(() =>
      expect(listTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'voided', page: 0 }),
      ),
    );
    await userEvent.click(screen.getByLabelText('Hanya yang melebihi stok'));
    await waitFor(() =>
      expect(listTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ oversellOnly: true }),
      ),
    );
    await userEvent.type(screen.getByLabelText('Cari nomor'), 'BTWP-0');
    await waitFor(() =>
      expect(listTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ receiptQuery: 'BTWP-0' }),
      ),
    );
  });

  it('filter gender tidak tersedia bagi non-Super Admin', async () => {
    render();
    await screen.findByRole('link', { name: 'BTWP-00001' });
    expect(screen.queryByLabelText('Gender kasir')).not.toBeInTheDocument();
  });

  it('pencarian nomor ditunda: satu permintaan, bukan satu per ketukan', async () => {
    render();
    await screen.findByRole('link', { name: 'BTWP-00001' });
    listTransactions.mockClear();

    await userEvent.type(screen.getByLabelText('Cari nomor'), 'BTWP-0');
    await waitFor(() =>
      expect(listTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ receiptQuery: 'BTWP-0' }),
      ),
    );
    const queries = listTransactions.mock.calls.map(
      (c) => (c[0] as { receiptQuery?: string }).receiptQuery,
    );
    expect(queries.filter((q) => q !== undefined)).toEqual(['BTWP-0']);
  });

  it('kosong dan error dengan Coba lagi', async () => {
    listTransactions.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
    listTransactions.mockResolvedValueOnce({ ok: true, rows: [], hasMore: false });
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText(/Belum ada transaksi/)).toBeInTheDocument();
  });
});

describe('TransactionsPage mode Gabungan', () => {
  const ids = superAdminCtx.memberships.map((m) => m.organization_id);
  const render = () =>
    renderWithAuth(
      <TransactionsPage />,
      authValue({ context: superAdminCtx, selectedOrgId: null }),
    );

  it('memuat semua organisasi, menampilkan organisasi asal, filter, dan urutan', async () => {
    listTransactions.mockResolvedValue({
      ok: true,
      rows: [tx(), tx({ id: 'b1', organization_id: ORG_B, receipt_no: 'BUWP-00001' })],
      hasMore: false,
    });
    render();
    const row = (await screen.findByRole('link', { name: 'BUWP-00001' })).closest('tr')!;
    expect(within(row).getByText('BUWP')).toBeInTheDocument();
    expect(listTransactions).toHaveBeenLastCalledWith(
      expect.objectContaining({ organizationId: ids, ascending: false, page: 0 }),
    );

    await userEvent.selectOptions(screen.getByLabelText('Organisasi'), ORG_B);
    await waitFor(() =>
      expect(listTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ organizationId: [ORG_B] }),
      ),
    );
    await userEvent.click(await screen.findByRole('button', { name: /Urutkan tanggal/ }));
    await waitFor(() =>
      expect(listTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ ascending: true }),
      ),
    );
  });

  it('filter gender diteruskan bersama filter organisasi', async () => {
    render();
    await userEvent.selectOptions(await screen.findByLabelText('Organisasi'), ORG_B);
    await userEvent.selectOptions(screen.getByLabelText('Gender kasir'), 'unset');
    await waitFor(() =>
      expect(listTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ organizationId: [ORG_B], gender: 'unset', page: 0 }),
      ),
    );
  });

  it('detail transaksi organisasi mana pun dapat dibuka dan menampilkan asalnya', async () => {
    getTransaction.mockResolvedValue({
      ok: true,
      transaction: tx({ organization_id: ORG_B, receipt_no: 'BUWP-00001' }),
      items,
    });
    renderWithAuth(
      <Routes>
        <Route path="/transaksi/:id" element={<TransactionDetailPage />} />
      </Routes>,
      authValue({ context: superAdminCtx, selectedOrgId: null }),
      '/transaksi/t1',
    );
    expect(await screen.findByRole('heading', { name: 'BUWP-00001' })).toBeInTheDocument();
    expect(screen.getByText(/BUWP \(/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Batalkan transaksi' })).toBeInTheDocument();
  });
});

/** Menahan tombol HoldButton sampai selesai (jam palsu; holdTime 1500 ms). */
async function holdButton(button: HTMLElement, ms = 1700) {
  vi.useFakeTimers();
  try {
    fireEvent.pointerDown(button, { button: 0, isPrimary: true, pointerId: 1 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
    fireEvent.pointerUp(button, { pointerId: 1 });
  } finally {
    vi.useRealTimers();
  }
}

describe('TransactionDetailPage (W-10)', () => {
  const render = (ctx = voidCtx) =>
    renderWithAuth(
      <Routes>
        <Route path="/transaksi/:id" element={<TransactionDetailPage />} />
      </Routes>,
      authValue({ context: ctx, selectedOrgId: ORG_A }),
      '/transaksi/t1',
    );

  it('menampilkan item dengan harga saat transaksi, total, uang diterima, dan kembalian', async () => {
    render();
    expect(await screen.findByRole('heading', { name: 'BTWP-00001' })).toBeInTheDocument();
    const kopi = screen.getByText('Kopi').closest('tr')!;
    expect(within(kopi).getByText('Rp7.500,50')).toBeInTheDocument();
    expect(within(kopi).getByText('Rp15.001')).toBeInTheDocument();
    expect(screen.getByText('Rp50.000')).toBeInTheDocument();
    expect(screen.getByText('Rp29.999')).toBeInTheDocument();
  });

  it('struk digital dapat dibuka dengan tombol cetak dan bagikan', async () => {
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Lihat struk/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('No. Struk')).toBeInTheDocument();
    expect(within(dialog).getByText('BTWP-00001')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Cetak/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Bagikan/ })).toBeInTheDocument();
  });

  it('pembatalan hanya untuk pos.void dan transaksi selesai; alasan wajib; memanggil voidSale', async () => {
    const { unmount } = render(posCtx);
    await screen.findByRole('heading', { name: 'BTWP-00001' });
    expect(screen.queryByRole('button', { name: 'Batalkan transaksi' })).not.toBeInTheDocument();
    unmount();

    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Batalkan transaksi' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Stok produk dikembalikan/)).toBeInTheDocument();
    const hold = within(dialog).getByRole('button', { name: /Tahan untuk batalkan transaksi/ });
    expect(hold).toBeDisabled();
    await holdButton(hold);
    expect(voidSale).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByLabelText('Alasan *'), 'Pembeli batal');
    expect(hold).toBeEnabled();
    await holdButton(hold);
    await waitFor(() => expect(voidSale).toHaveBeenCalledWith('t1', 'Pembeli batal'));
    expect(await screen.findByRole('status')).toHaveTextContent('Transaksi dibatalkan');
  });

  it('melepas tombol sebelum selesai tidak membatalkan transaksi', async () => {
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Batalkan transaksi' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Alasan *'), 'Pembeli batal');
    await holdButton(
      within(dialog).getByRole('button', { name: /Tahan untuk batalkan transaksi/ }),
      600,
    );
    expect(voidSale).not.toHaveBeenCalled();
  });

  it('transaksi dibatalkan: info pembatalan tampil dan tombol batalkan hilang', async () => {
    getTransaction.mockResolvedValue({
      ok: true,
      transaction: tx({
        status: 'voided',
        voided_by_name: 'Siti',
        voided_at: '2026-11-20T09:00:00Z',
        void_reason: 'Salah input',
      }),
      items,
    });
    render();
    expect(await screen.findByText(/oleh Siti/)).toHaveTextContent('Salah input');
    expect(screen.queryByRole('button', { name: 'Batalkan transaksi' })).not.toBeInTheDocument();
  });

  it('kesalahan server saat membatalkan ditampilkan di dialog', async () => {
    voidSale.mockResolvedValueOnce({ ok: false, message: 'Saldo sumber dana tidak mencukupi.' });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Batalkan transaksi' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Alasan *'), 'Coba batal');
    await holdButton(
      within(dialog).getByRole('button', { name: /Tahan untuk batalkan transaksi/ }),
    );
    expect(
      await within(dialog).findByText(/Saldo sumber dana tidak mencukupi/),
    ).toBeInTheDocument();
  });

  it('transaksi dari organisasi lain atau tidak ada: pesan tidak ditemukan', async () => {
    getTransaction.mockResolvedValue({
      ok: true,
      transaction: tx({ organization_id: ORG_B }),
      items,
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('Transaksi tidak ditemukan.');
  });
});
