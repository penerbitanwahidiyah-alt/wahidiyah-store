import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, oversellCtx, posCtx, renderWithAuth } from '../../test/helpers';

const listSaleProducts = vi.fn();
const createSale = vi.fn();
const listCategories = vi.fn();
const signedImageUrls = vi.fn();
const currentSessionStatus = vi.fn();

vi.mock('../../services/pos', () => ({
  listSaleProducts: (...a: unknown[]) => listSaleProducts(...a),
  createSale: (...a: unknown[]) => createSale(...a),
}));
vi.mock('../../services/products', () => ({
  listCategories: (...a: unknown[]) => listCategories(...a),
  signedImageUrls: (...a: unknown[]) => signedImageUrls(...a),
}));
vi.mock('../../services/finance', () => ({
  currentSessionStatus: (...a: unknown[]) => currentSessionStatus(...a),
}));

import { PosPage } from './PosPage';

const product = (
  id: string,
  name: string,
  price: number,
  stock: number,
  category: string | null = null,
) => ({
  id,
  name,
  price,
  category_id: category,
  image_path: null,
  stock_qty: stock,
});
const sale = (over: Record<string, unknown> = {}) => ({
  transaction_id: 't1',
  receipt_no: 'BTWP-00007',
  status: 'completed',
  total_amount: 15001,
  amount_received: 20000,
  change_amount: 4999,
  has_oversell: false,
  created_at: '2026-11-20T08:30:00Z',
  created_by_name: 'Kasir Uji',
  replayed: false,
  items: [
    { product_id: 'k', product_name: 'Kopi', unit_price: 7500.5, quantity: 2, subtotal: 15001 },
  ],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  listSaleProducts.mockResolvedValue({
    ok: true,
    products: [
      product('k', 'Kopi', 7500.5, 10, 'c1'),
      product('t', 'Teh', 5000, 1, 'c1'),
      product('r', 'Roti', 10000, 0, 'c2'),
    ],
  });
  listCategories.mockResolvedValue({
    ok: true,
    categories: [
      { id: 'c1', organization_id: ORG_A, name: 'Minuman', is_active: true },
      { id: 'c2', organization_id: ORG_A, name: 'Makanan', is_active: true },
    ],
  });
  signedImageUrls.mockResolvedValue({});
  currentSessionStatus.mockResolvedValue({ ok: true, status: 'open', openedAt: null });
  createSale.mockResolvedValue({ ok: true, sale: sale() });
});

const render = (ctx = posCtx, org: string | null = ORG_A) =>
  renderWithAuth(<PosPage />, authValue({ context: ctx, selectedOrgId: org }));
const tap = (name: string) =>
  userEvent.click(screen.getByRole('button', { name: `Tambah ${name}` }));

describe('PosPage (W-03)', () => {
  it('mode Gabungan: meminta memilih organisasi', () => {
    render(posCtx, null);
    expect(screen.getByText(/Pilih salah satu organisasi/)).toBeInTheDocument();
    expect(listSaleProducts).not.toHaveBeenCalled();
  });

  it('produk habis tidak dapat ditambah oleh kasir biasa, tetapi dapat oleh yang berizin oversell', async () => {
    const { unmount } = render();
    await screen.findByText('Kopi');
    expect(screen.getByRole('button', { name: 'Tambah Roti' })).toBeDisabled();
    expect(screen.getByText('HABIS')).toBeInTheDocument();
    unmount();
    render(oversellCtx);
    await screen.findByText('Kopi');
    expect(screen.getByRole('button', { name: 'Tambah Roti' })).toBeEnabled();
  });

  it('keranjang: tambah, ubah jumlah, hapus; total dalam rupiah', async () => {
    render();
    await screen.findByText('Kopi');
    await tap('Kopi');
    await tap('Kopi');
    expect(screen.getByTestId('cart-total')).toHaveTextContent('Rp15.001');
    await userEvent.click(screen.getByRole('button', { name: 'Tambah Kopi satu' }));
    expect(screen.getByLabelText('Jumlah Kopi')).toHaveValue('3');
    await userEvent.click(screen.getByRole('button', { name: 'Kurangi Kopi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Hapus Kopi' }));
    expect(screen.getByText('Ketuk produk untuk menambah.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bayar/ })).toBeDisabled();
  });

  it('filter pencarian dan kategori', async () => {
    render();
    await screen.findByText('Kopi');
    await userEvent.type(screen.getByPlaceholderText(/Cari produk/), 'teh');
    expect(screen.queryByText('Kopi')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByPlaceholderText(/Cari produk/));
    await userEvent.click(screen.getByRole('button', { name: 'Makanan' }));
    expect(screen.getByText('Roti')).toBeInTheDocument();
    expect(screen.queryByText('Kopi')).not.toBeInTheDocument();
  });

  it('kas tertutup: banner, area produk terkunci, Bayar nonaktif', async () => {
    currentSessionStatus.mockResolvedValue({ ok: true, status: 'closed', openedAt: null });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('Kas belum dibuka');
    expect(screen.getByRole('button', { name: /Bayar/ })).toBeDisabled();
  });

  it('stok kurang: kasir biasa diblokir; yang berizin dapat membayar dengan alasan wajib', async () => {
    const { unmount } = render();
    await screen.findByText('Kopi');
    await tap('Teh');
    await userEvent.click(screen.getByRole('button', { name: 'Tambah Teh satu' })); // stok 1, jumlah 2
    expect(screen.getByText(/Stok tidak cukup/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bayar/ })).toBeDisabled();
    unmount();

    render(oversellCtx);
    await screen.findByText('Kopi');
    await tap('Teh');
    await userEvent.click(screen.getByRole('button', { name: 'Tambah Teh satu' }));
    await userEvent.click(screen.getByRole('button', { name: /Bayar/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Uang pas' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Selesaikan' }));
    expect(within(dialog).getByText(/Alasan wajib diisi/)).toBeInTheDocument();
    expect(createSale).not.toHaveBeenCalled();
    await userEvent.type(
      within(dialog).getByLabelText(/Alasan penjualan melebihi stok/),
      'Stok belum diinput',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Selesaikan' }));
    await waitFor(() =>
      expect(createSale).toHaveBeenCalledWith(
        expect.objectContaining({
          oversellReason: 'Stok belum diinput',
          items: [{ product_id: 't', quantity: 2 }],
        }),
      ),
    );
  });

  it('pembayaran tunai: kembalian, Selesaikan nonaktif sampai cukup, lalu panel sukses dan struk', async () => {
    render();
    await screen.findByText('Kopi');
    await tap('Kopi');
    await tap('Kopi');
    await userEvent.click(screen.getByRole('button', { name: /Bayar/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByTestId('pay-total')).toHaveTextContent('Rp15.001');
    const done = within(dialog).getByRole('button', { name: 'Selesaikan' });
    expect(done).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Uang diterima'), '20000');
    expect(within(dialog).getByTestId('pay-change')).toHaveTextContent('Rp4.999');
    expect(done).toBeEnabled();
    await userEvent.click(done);
    await waitFor(() =>
      expect(createSale).toHaveBeenCalledWith({
        organizationId: ORG_A,
        idempotencyKey: expect.any(String),
        items: [{ product_id: 'k', quantity: 2 }],
        amountReceived: '20000.00',
        oversellReason: null,
      }),
    );
    expect(await screen.findByText('Transaksi berhasil')).toBeInTheDocument();
    expect(screen.getByText('Kembalian Rp4.999')).toBeInTheDocument();
    expect(screen.getAllByText(/BTWP-00007/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Transaksi baru' }));
    expect(await screen.findByText('Ketuk produk untuk menambah.')).toBeInTheDocument();
  });

  it('kegagalan jaringan: kunci idempotency dipertahankan saat mencoba ulang; penolakan pasti: kunci baru', async () => {
    createSale
      .mockResolvedValueOnce({ ok: false, message: 'Koneksi terputus.', definitive: false })
      .mockResolvedValueOnce({
        ok: false,
        message: 'Stok tidak mencukupi. Pengurangan tidak boleh membuat stok negatif.',
        definitive: true,
      })
      .mockResolvedValueOnce({ ok: true, sale: sale() });
    render();
    await screen.findByText('Kopi');
    await tap('Kopi');
    await userEvent.click(screen.getByRole('button', { name: /Bayar/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Uang pas' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Selesaikan' }));
    expect(await within(dialog).findByText('Koneksi terputus.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Selesaikan' }));
    expect(await within(dialog).findByText(/Stok tidak mencukupi/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Selesaikan' }));
    await screen.findByText('Transaksi berhasil');
    const keys = createSale.mock.calls.map(
      (c) => (c[0] as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys[1]).toBe(keys[0]); // jaringan putus: coba ulang aman
    expect(keys[2]).not.toBe(keys[1]); // penolakan pasti: kunci baru
  });

  it('pintasan keyboard: "/" memfokuskan pencarian, F2 membuka pembayaran bila keranjang terisi', async () => {
    render();
    await screen.findByText('Kopi');
    await userEvent.keyboard('/');
    expect(screen.getByPlaceholderText(/Cari produk/)).toHaveFocus();
    await userEvent.click(document.body);
    await userEvent.keyboard('{F2}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); // keranjang kosong
    await tap('Kopi');
    await userEvent.keyboard('{F2}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('error memuat produk menampilkan Coba lagi', async () => {
    listSaleProducts.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText('Kopi')).toBeInTheDocument();
  });
});
