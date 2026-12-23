import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, kasirCtx, renderWithAuth, stockCtx } from '../../test/helpers';

const listStock = vi.fn();
const adjustStock = vi.fn();
const listCategories = vi.fn();

vi.mock('../../services/inventory', () => ({
  listStock: (...a: unknown[]) => listStock(...a),
  adjustStock: (...a: unknown[]) => adjustStock(...a),
  loadMovements: vi.fn(),
}));
vi.mock('../../services/products', () => ({
  listCategories: (...a: unknown[]) => listCategories(...a),
}));

import { InventoryPage } from './InventoryPage';

const row = (over: Record<string, unknown>) => ({
  product_id: 'p',
  organization_id: ORG_A,
  name: 'X',
  category_id: null,
  is_active: true,
  stock_qty: 10,
  threshold: null,
  status: 'available',
  has_deficit: false,
  ...over,
});
const rows = [
  row({ product_id: 'p1', name: 'Kopi', category_id: 'c1', stock_qty: 12 }),
  row({
    product_id: 'p2',
    name: 'Teh',
    category_id: 'c1',
    stock_qty: 3,
    threshold: 5,
    status: 'low',
  }),
  row({ product_id: 'p3', name: 'Roti', stock_qty: 0, status: 'out' }),
  row({
    product_id: 'p4',
    name: 'Susu',
    stock_qty: -2,
    status: 'out',
    has_deficit: true,
  }),
  row({ product_id: 'p5', name: 'Gula', is_active: false }),
];

beforeEach(() => {
  vi.clearAllMocks();
  listStock.mockResolvedValue({ ok: true, rows });
  listCategories.mockResolvedValue({
    ok: true,
    categories: [{ id: 'c1', organization_id: ORG_A, name: 'Minuman', is_active: true }],
  });
  adjustStock.mockResolvedValue({ ok: true, balanceAfter: 15 });
});

const render = (ctx = stockCtx, selectedOrgId: string | null = ORG_A) =>
  renderWithAuth(<InventoryPage />, authValue({ context: ctx, selectedOrgId }));

describe('InventoryPage (W-07)', () => {
  it('mode Gabungan: meminta memilih organisasi', () => {
    render(stockCtx, null);
    expect(screen.getByText(/Pilih salah satu organisasi/)).toBeInTheDocument();
    expect(listStock).not.toHaveBeenCalled();
  });

  it('menampilkan stok dengan status berikon+teks, tanda Selisih untuk stok negatif, tanpa produk nonaktif', async () => {
    render();
    const kopi = (await screen.findByText('Kopi')).closest('tr')!;
    expect(within(kopi).getByText('Tersedia')).toBeInTheDocument();
    expect(within(kopi).getByText('Minuman')).toBeInTheDocument();
    expect(within(screen.getByText('Teh').closest('tr')!).getByText('Menipis')).toBeInTheDocument();
    expect(within(screen.getByText('Roti').closest('tr')!).getByText('Habis')).toBeInTheDocument();
    const susu = screen.getByText('Susu').closest('tr')!;
    expect(within(susu).getByText('Selisih')).toBeInTheDocument();
    expect(within(susu).getByText('-2')).toBeInTheDocument();
    expect(screen.queryByText('Gula')).not.toBeInTheDocument();
  });

  it('filter status: Menipis, Habis, Selisih (aria-pressed)', async () => {
    render();
    await screen.findByText('Kopi');
    await userEvent.click(screen.getByRole('button', { name: 'Menipis' }));
    expect(screen.getByRole('button', { name: 'Menipis' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Teh')).toBeInTheDocument();
    expect(screen.queryByText('Kopi')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Habis' }));
    expect(screen.getByText('Roti')).toBeInTheDocument();
    expect(screen.getByText('Susu')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Selisih' }));
    expect(screen.queryByText('Roti')).not.toBeInTheDocument();
    expect(screen.getByText('Susu')).toBeInTheDocument();
  });

  it('tombol Sesuaikan hanya untuk pemilik inventory.adjust', async () => {
    const { unmount } = render();
    await screen.findByText('Kopi');
    expect(screen.getAllByRole('button', { name: 'Sesuaikan' })).toHaveLength(4);
    unmount();
    render(kasirCtx);
    await screen.findByText('Kopi');
    expect(screen.queryByRole('button', { name: 'Sesuaikan' })).not.toBeInTheDocument();
  });

  it('dialog: pratinjau sebelum/sesudah, alasan wajib, lalu memanggil adjust_stock', async () => {
    render();
    const kopi = (await screen.findByText('Kopi')).closest('tr')!;
    await userEvent.click(within(kopi).getByRole('button', { name: 'Sesuaikan' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Simpan' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Jumlah'), '3');
    expect(within(dialog).getByText(/sesudah:/)).toHaveTextContent(
      'Stok sebelum: 12 → sesudah: 15',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(within(dialog).getByText(/Alasan wajib diisi/)).toBeInTheDocument();
    expect(adjustStock).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText('Alasan *'), '  Belanja tambahan ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(() =>
      expect(adjustStock).toHaveBeenCalledWith('p1', 'stock_in', 3, 'Belanja tambahan'),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Stok Kopi diperbarui menjadi 15.');
  });

  it('dialog: pengurangan melebihi stok ditolak di klien; penyesuaian bertanda dikirim sebagai selisih', async () => {
    render();
    const teh = (await screen.findByText('Teh')).closest('tr')!;
    await userEvent.click(within(teh).getByRole('button', { name: 'Sesuaikan' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Kurangi stok' }));
    await userEvent.type(within(dialog).getByLabelText('Jumlah'), '4');
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/tidak boleh negatif/);
    expect(within(dialog).getByRole('button', { name: 'Simpan' })).toBeDisabled();

    await userEvent.click(within(dialog).getByRole('radio', { name: /Penyesuaian/ }));
    await userEvent.type(within(dialog).getByLabelText(/Selisih/), '-2');
    expect(within(dialog).getByText(/sesudah:/)).toHaveTextContent('Stok sebelum: 3 → sesudah: 1');
    await userEvent.type(within(dialog).getByLabelText('Alasan *'), 'Hitung ulang');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(() =>
      expect(adjustStock).toHaveBeenCalledWith('p2', 'adjustment', -2, 'Hitung ulang'),
    );
  });

  it('error dari server ditampilkan di dialog dan dialog tetap terbuka', async () => {
    adjustStock.mockResolvedValueOnce({
      ok: false,
      message: 'Stok tidak mencukupi. Pengurangan tidak boleh membuat stok negatif.',
    });
    render();
    const kopi = (await screen.findByText('Kopi')).closest('tr')!;
    await userEvent.click(within(kopi).getByRole('button', { name: 'Sesuaikan' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Jumlah'), '1');
    await userEvent.type(within(dialog).getByLabelText('Alasan *'), 'Uji galat');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(await within(dialog).findByText(/Stok tidak mencukupi/)).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keadaan kosong dan error dengan Coba lagi', async () => {
    listStock.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
    listStock.mockResolvedValueOnce({ ok: true, rows: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText('Belum ada produk aktif')).toBeInTheDocument();
  });
});
