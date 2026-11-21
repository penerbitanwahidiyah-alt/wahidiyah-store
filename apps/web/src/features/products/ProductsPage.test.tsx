import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, kasirCtx, managerCtx, renderWithAuth } from '../../test/helpers';

const listProducts = vi.fn();
const listCategories = vi.fn();
const signedImageUrls = vi.fn();

vi.mock('../../services/products', () => ({
  listProducts: (...a: unknown[]) => listProducts(...a),
  listCategories: (...a: unknown[]) => listCategories(...a),
  signedImageUrls: (...a: unknown[]) => signedImageUrls(...a),
}));

import { ProductsPage } from './ProductsPage';

const CAT_1 = 'c1';
const products = [
  {
    id: 'p1',
    organization_id: ORG_A,
    category_id: CAT_1,
    name: 'Kopi Hitam',
    price: 7500.5,
    image_path: `${ORG_A}/a.png`,
    is_active: true,
    stock_qty: 12,
    low_stock_threshold: null,
  },
  {
    id: 'p2',
    organization_id: ORG_A,
    category_id: null,
    name: 'Roti Bakar',
    price: 10000,
    image_path: null,
    is_active: false,
    stock_qty: 0,
    low_stock_threshold: null,
  },
  {
    id: 'p3',
    organization_id: ORG_A,
    category_id: CAT_1,
    name: 'Teh Manis',
    price: 5000,
    image_path: null,
    is_active: true,
    stock_qty: 3,
    low_stock_threshold: null,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  listProducts.mockResolvedValue({ ok: true, products });
  listCategories.mockResolvedValue({
    ok: true,
    categories: [{ id: CAT_1, organization_id: ORG_A, name: 'Minuman', is_active: true }],
  });
  signedImageUrls.mockResolvedValue({ [`${ORG_A}/a.png`]: 'https://img.example.test/a.png' });
});

const render = (ctx = managerCtx, selectedOrgId: string | null = ORG_A) =>
  renderWithAuth(<ProductsPage />, authValue({ context: ctx, selectedOrgId }));

describe('ProductsPage (W-04)', () => {
  it('mode Gabungan: meminta memilih organisasi dan tidak memuat data', () => {
    render(managerCtx, null);
    expect(screen.getByText(/Pilih salah satu organisasi/)).toBeInTheDocument();
    expect(listProducts).not.toHaveBeenCalled();
  });

  it('menampilkan harga dalam rupiah, kategori, stok, status dengan ikon+teks, dan foto', async () => {
    render();
    const row = (await screen.findByText('Kopi Hitam')).closest('tr')!;
    expect(within(row).getByText('Rp7.500,50')).toBeInTheDocument();
    expect(within(row).getByText('Minuman')).toBeInTheDocument();
    expect(within(row).getByText('12')).toBeInTheDocument();
    expect(within(row).getByText('Aktif')).toBeInTheDocument();
    await waitFor(() =>
      expect(row.querySelector('img')).toHaveAttribute('src', 'https://img.example.test/a.png'),
    );
    expect(
      within(screen.getByText('Roti Bakar').closest('tr')!).getByText('Nonaktif'),
    ).toBeInTheDocument();
  });

  it('pengelola melihat Produk baru dan Ubah; kasir hanya membaca', async () => {
    const { unmount } = render();
    await screen.findByText('Kopi Hitam');
    expect(screen.getByRole('link', { name: /Produk baru/ })).toHaveAttribute(
      'href',
      '/produk/baru',
    );
    expect(screen.getAllByRole('link', { name: 'Ubah' })).toHaveLength(3);
    unmount();
    render(kasirCtx);
    await screen.findByText('Kopi Hitam');
    expect(screen.queryByRole('link', { name: /Produk baru/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ubah' })).not.toBeInTheDocument();
  });

  it('filter pencarian, kategori, dan status', async () => {
    render();
    await screen.findByText('Kopi Hitam');
    await userEvent.type(screen.getByLabelText('Cari'), 'teh');
    expect(screen.getByText('Teh Manis')).toBeInTheDocument();
    expect(screen.queryByText('Kopi Hitam')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Cari'));
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'inactive');
    expect(screen.getByText('Roti Bakar')).toBeInTheDocument();
    expect(screen.queryByText('Teh Manis')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'all');
    await userEvent.selectOptions(screen.getByLabelText('Kategori'), CAT_1);
    expect(screen.queryByText('Roti Bakar')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Cari'), 'zzz');
    expect(screen.getByText('Tidak ada produk yang cocok dengan filter.')).toBeInTheDocument();
  });

  it('keadaan kosong menyesuaikan hak pengguna', async () => {
    listProducts.mockResolvedValue({ ok: true, products: [] });
    const { unmount } = render();
    expect(await screen.findByText('Belum ada produk')).toBeInTheDocument();
    expect(screen.getByText(/Tambahkan produk pertama/)).toBeInTheDocument();
    unmount();
    render(kasirCtx);
    expect(await screen.findByText(/setelah ditambahkan/)).toBeInTheDocument();
  });

  it('error memuat menampilkan Coba lagi yang memuat ulang', async () => {
    listProducts.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText('Kopi Hitam')).toBeInTheDocument();
  });
});
