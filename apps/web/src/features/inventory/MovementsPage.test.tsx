import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, kasirCtx, renderWithAuth } from '../../test/helpers';

const loadMovements = vi.fn();
const listStock = vi.fn();

vi.mock('../../services/inventory', () => ({
  loadMovements: (...a: unknown[]) => loadMovements(...a),
  listStock: (...a: unknown[]) => listStock(...a),
}));

import { MovementsPage } from './MovementsPage';

const mv = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  organization_id: ORG_A,
  product_id: 'p1',
  product_name: 'Kopi',
  movement_type: 'stock_in',
  quantity_delta: 5,
  balance_after: 15,
  reason: 'Belanja',
  transaction_id: null,
  created_by_name: 'Budi',
  created_at: '2026-11-20T08:30:00Z',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  listStock.mockResolvedValue({
    ok: true,
    rows: [
      { product_id: 'p1', name: 'Kopi' },
      { product_id: 'p2', name: 'Teh' },
    ],
  });
  loadMovements.mockResolvedValue({
    ok: true,
    rows: [
      mv(3, {
        movement_type: 'sale',
        quantity_delta: -2,
        balance_after: 13,
        reason: null,
        transaction_id: 't1',
        created_by_name: null,
      }),
      mv(2, { movement_type: 'stock_out', quantity_delta: -1, balance_after: 15 }),
      mv(1),
    ],
    hasMore: false,
  });
});

const render = () =>
  renderWithAuth(<MovementsPage />, authValue({ context: kasirCtx, selectedOrgId: ORG_A }));

describe('MovementsPage (W-08)', () => {
  it('menampilkan jenis berlabel, jumlah bertanda, saldo, alasan, penginput, dan waktu WIB', async () => {
    render();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('Stok masuk')).toBeInTheDocument();
    expect(within(table).getByText('+5')).toBeInTheDocument();
    expect(within(table).getByText('-2')).toBeInTheDocument();
    expect(within(table).getByText('Penjualan')).toBeInTheDocument();
    expect(within(table).getByText('Transaksi penjualan')).toBeInTheDocument(); // tanpa alasan, ada transaksi
    expect(within(table).getAllByText('Budi').length).toBeGreaterThan(0);
    expect(within(table).getAllByText(/15[.:]30/).length).toBeGreaterThan(0);
  });

  it('hanya-baca: tanpa tombol ubah, hapus, atau sesuaikan', async () => {
    render();
    await screen.findByRole('table');
    expect(
      screen.queryByRole('button', { name: /ubah|hapus|sesuaikan|edit/i }),
    ).not.toBeInTheDocument();
  });

  it('filter memuat ulang dengan parameter yang benar (produk, jenis, rentang tanggal WIB)', async () => {
    render();
    await screen.findByRole('table');
    await userEvent.selectOptions(screen.getByLabelText('Produk'), 'p2');
    await waitFor(() =>
      expect(loadMovements).toHaveBeenLastCalledWith(
        expect.objectContaining({ organizationId: ORG_A, productId: 'p2' }),
      ),
    );
    await userEvent.selectOptions(screen.getByLabelText('Jenis'), 'adjustment');
    await waitFor(() =>
      expect(loadMovements).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'adjustment' }),
      ),
    );
    await userEvent.type(screen.getByLabelText('Dari tanggal'), '2026-11-20');
    await userEvent.type(screen.getByLabelText('Sampai tanggal'), '2026-11-20');
    await waitFor(() =>
      expect(loadMovements).toHaveBeenLastCalledWith(
        expect.objectContaining({
          fromIso: '2026-11-19T17:00:00.000Z',
          toIso: '2026-11-20T17:00:00.000Z',
        }),
      ),
    );
  });

  it('Muat lebih banyak memakai kursor id terakhir dan menambahkan baris', async () => {
    loadMovements.mockResolvedValueOnce({
      ok: true,
      rows: [mv(60, { reason: 'Halaman satu' })],
      hasMore: true,
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Muat lebih banyak' }));
    await waitFor(() =>
      expect(loadMovements).toHaveBeenLastCalledWith(expect.objectContaining({ before: 60 })),
    );
    expect(await screen.findByText('Halaman satu')).toBeInTheDocument();
  });

  it('kosong dan error', async () => {
    loadMovements.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
    loadMovements.mockResolvedValueOnce({ ok: true, rows: [], hasMore: false });
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText(/Belum ada pergerakan stok/)).toBeInTheDocument();
  });
});
