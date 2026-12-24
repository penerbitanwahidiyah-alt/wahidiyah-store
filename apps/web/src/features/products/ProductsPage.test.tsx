import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, kasirCtx, managerCtx, renderWithAuth } from '../../test/helpers';

const listProducts = vi.fn();
const listCategories = vi.fn();
const signedImageUrls = vi.fn();

const getProduct = vi.fn();
const createProduct = vi.fn();
const updateProduct = vi.fn();
const uploadProductImage = vi.fn();

vi.mock('../../services/products', () => ({
  getProduct: (...a: unknown[]) => getProduct(...a),
  createProduct: (...a: unknown[]) => createProduct(...a),
  updateProduct: (...a: unknown[]) => updateProduct(...a),
  uploadProductImage: (...a: unknown[]) => uploadProductImage(...a),
  listProducts: (...a: unknown[]) => listProducts(...a),
  listCategories: (...a: unknown[]) => listCategories(...a),
  signedImageUrls: (...a: unknown[]) => signedImageUrls(...a),
}));

import { ProductsPage } from './ProductsPage';
import { productsPageCache } from './productsPageCache';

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
  productsPageCache.clear();
  getProduct.mockResolvedValue({ ok: true, product: products[0] });
  updateProduct.mockResolvedValue({ ok: true });
  uploadProductImage.mockResolvedValue({ ok: true, path: `${ORG_A}/baru.png` });
  URL.createObjectURL = vi.fn(() => 'blob:pratinjau');
  listProducts.mockResolvedValue({ ok: true, products });
  listCategories.mockResolvedValue({
    ok: true,
    categories: [{ id: CAT_1, organization_id: ORG_A, name: 'Minuman', is_active: true }],
  });
  signedImageUrls.mockResolvedValue({ [`${ORG_A}/a.png`]: 'https://img.example.test/a.png' });
});

function Path() {
  const { pathname } = useLocation();
  return <output data-testid="path">{pathname}</output>;
}

const render = (ctx = managerCtx, selectedOrgId: string | null = ORG_A) =>
  renderWithAuth(
    <>
      <ProductsPage />
      <Path />
    </>,
    authValue({ context: ctx, selectedOrgId }),
    '/produk',
  );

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
    expect(screen.getByRole('button', { name: /Produk baru/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Ubah' })).toHaveLength(3);
    unmount();
    render(kasirCtx);
    await screen.findByText('Kopi Hitam');
    expect(screen.queryByRole('button', { name: /Produk baru/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ubah' })).not.toBeInTheDocument();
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

describe('ProductsPage: ubah produk di dialog', () => {
  async function openFirst() {
    await screen.findByText('Kopi Hitam');
    await userEvent.click(screen.getAllByRole('button', { name: 'Ubah' })[0]!);
    const dialog = screen.getByRole('dialog', { name: 'Ubah Produk' });
    await within(dialog).findByLabelText('Nama produk *');
    return dialog;
  }
  const closed = () => expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  it('memuat data produk dengan daftar tetap tampil', async () => {
    render();
    const dialog = await openFirst();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/produk$/);
    expect(getProduct).toHaveBeenCalledWith('p1');
    expect(within(dialog).getByLabelText('Nama produk *')).toHaveValue('Kopi Hitam');
    expect(screen.getByText('Teh Manis')).toBeInTheDocument();
  });

  it('Batal menutup tanpa menyimpan', async () => {
    render();
    const dialog = await openFirst();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Batal' }));
    closed();
    expect(updateProduct).not.toHaveBeenCalled();
  });

  it('simpan menutup dialog, memuat ulang daftar, dan mempertahankan filter', async () => {
    render();
    await screen.findByText('Kopi Hitam');
    await userEvent.type(screen.getByLabelText('Cari'), 'kopi');
    const dialog = await openFirst();
    listProducts.mockResolvedValue({
      ok: true,
      products: [{ ...products[0], name: 'Kopi Susu' }, products[2]],
    });
    const name = within(dialog).getByLabelText('Nama produk *');
    await userEvent.clear(name);
    await userEvent.type(name, 'Kopi Susu');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(await screen.findByText('Kopi Susu')).toBeInTheDocument();
    closed();
    expect(updateProduct).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Cari')).toHaveValue('kopi');
    expect(screen.queryByText('Teh Manis')).not.toBeInTheDocument();
  });

  it('pesan validasi tetap di dialog', async () => {
    render();
    const dialog = await openFirst();
    await userEvent.clear(within(dialog).getByLabelText('Nama produk *'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(within(dialog).getByText('Nama produk wajib diisi.')).toBeInTheDocument();
    expect(updateProduct).not.toHaveBeenCalled();
  });

  it('hapus lalu unggah gambar baru', async () => {
    render();
    const dialog = await openFirst();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hapus gambar' }));
    expect(within(dialog).queryByAltText('Pratinjau gambar produk')).not.toBeInTheDocument();
    await userEvent.upload(
      within(dialog).getByLabelText(/Gambar/),
      new File(['x'], 'a.png', { type: 'image/png' }),
    );
    expect(within(dialog).getByAltText('Pratinjau gambar produk')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(closed);
    expect(updateProduct).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ image_path: `${ORG_A}/baru.png` }),
    );
  });
});
