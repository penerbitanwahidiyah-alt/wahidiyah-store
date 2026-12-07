import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, ORG_B, authValue, kasirCtx, managerCtx, renderWithAuth } from '../../test/helpers';

const createProduct = vi.fn();
const updateProduct = vi.fn();
const getProduct = vi.fn();
const listCategories = vi.fn();
const uploadProductImage = vi.fn();
const signedImageUrls = vi.fn();

vi.mock('../../services/products', () => ({
  createProduct: (...a: unknown[]) => createProduct(...a),
  updateProduct: (...a: unknown[]) => updateProduct(...a),
  getProduct: (...a: unknown[]) => getProduct(...a),
  listCategories: (...a: unknown[]) => listCategories(...a),
  uploadProductImage: (...a: unknown[]) => uploadProductImage(...a),
  signedImageUrls: (...a: unknown[]) => signedImageUrls(...a),
}));

import { ProductFormPage } from './ProductFormPage';

const product = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  organization_id: ORG_A,
  category_id: 'c1',
  name: 'Kopi Hitam',
  price: 7500,
  image_path: null,
  is_active: true,
  stock_qty: 0,
  low_stock_threshold: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  createProduct.mockResolvedValue({ ok: true });
  updateProduct.mockResolvedValue({ ok: true });
  getProduct.mockResolvedValue({ ok: true, product: product() });
  uploadProductImage.mockResolvedValue({ ok: true, path: `${ORG_A}/new.png` });
  signedImageUrls.mockResolvedValue({});
  listCategories.mockResolvedValue({
    ok: true,
    categories: [
      { id: 'c1', organization_id: ORG_A, name: 'Minuman', is_active: true },
      { id: 'c2', organization_id: ORG_A, name: 'Lama', is_active: false },
    ],
  });
});

function render(route: string, ctx = managerCtx) {
  return renderWithAuth(
    <Routes>
      <Route path="/produk" element={<p>Daftar produk</p>} />
      <Route path="/produk/baru" element={<ProductFormPage />} />
      <Route path="/produk/:id" element={<ProductFormPage />} />
    </Routes>,
    authValue({ context: ctx, selectedOrgId: ORG_A }),
    route,
  );
}

describe('ProductFormPage (W-05)', () => {
  it('Produk Baru tampil sebagai dialog modal; Batal kembali ke daftar produk', async () => {
    render('/produk/baru');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Produk Baru' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Nama produk/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Batal' }));
    expect(await screen.findByText('Daftar produk')).toBeInTheDocument();
  });

  it('pengguna tanpa product.manage mendapat Tidak ada akses', () => {
    render('/produk/baru', kasirCtx);
    expect(screen.getByRole('heading', { name: 'Tidak ada akses' })).toBeInTheDocument();
  });

  it('validasi: nama wajib; tidak memanggil service', async () => {
    render('/produk/baru');
    await screen.findByRole('heading', { name: 'Produk Baru' });
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(screen.getByText('Nama produk wajib diisi.')).toBeInTheDocument();
    expect(createProduct).not.toHaveBeenCalled();
  });

  it('membuat produk: harga dikirim sebagai string desimal, kategori nonaktif tidak ditawarkan, tanpa stok awal', async () => {
    render('/produk/baru');
    await screen.findByRole('heading', { name: 'Produk Baru' });
    expect(screen.queryByRole('option', { name: /Lama/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/stok/i)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Nama produk *'), '  Kopi Susu ');
    await userEvent.selectOptions(screen.getByLabelText('Kategori'), 'c1');
    await userEvent.type(screen.getByLabelText('Harga jual *'), '12500');
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    await waitFor(() =>
      expect(createProduct).toHaveBeenCalledWith(ORG_A, {
        category_id: 'c1',
        name: 'Kopi Susu',
        price: '12500.00',
        image_path: null,
        is_active: true,
      }),
    );
    expect(await screen.findByText('Daftar produk')).toBeInTheDocument();
  });

  it('gambar tidak valid ditolak di klien dan tidak diunggah', async () => {
    render('/produk/baru');
    await screen.findByRole('heading', { name: 'Produk Baru' });
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(
      screen.getByLabelText(/Gambar/),
      new File(['x'], 'a.gif', { type: 'image/gif' }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('JPG, PNG, atau WebP');
    expect(uploadProductImage).not.toHaveBeenCalled();
  });

  it('gambar valid diunggah saat simpan dan path-nya ikut disimpan', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:pratinjau');
    render('/produk/baru');
    await screen.findByRole('heading', { name: 'Produk Baru' });
    await userEvent.type(screen.getByLabelText('Nama produk *'), 'Teh');
    await userEvent.upload(
      screen.getByLabelText(/Gambar/),
      new File(['abc'], 'a.png', { type: 'image/png' }),
    );
    expect(screen.getByAltText('Pratinjau gambar produk')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    await waitFor(() => expect(uploadProductImage).toHaveBeenCalledWith(ORG_A, expect.any(File)));
    await waitFor(() =>
      expect(createProduct).toHaveBeenCalledWith(
        ORG_A,
        expect.objectContaining({ image_path: `${ORG_A}/new.png` }),
      ),
    );
  });

  it('gagal unggah menghentikan penyimpanan produk', async () => {
    uploadProductImage.mockResolvedValueOnce({
      ok: false,
      message: 'Gagal mengunggah gambar. Coba lagi.',
    });
    URL.createObjectURL = vi.fn(() => 'blob:pratinjau');
    render('/produk/baru');
    await screen.findByRole('heading', { name: 'Produk Baru' });
    await userEvent.type(screen.getByLabelText('Nama produk *'), 'Teh');
    await userEvent.upload(
      screen.getByLabelText(/Gambar/),
      new File(['abc'], 'a.png', { type: 'image/png' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(await screen.findByText('Gagal mengunggah gambar. Coba lagi.')).toBeInTheDocument();
    expect(createProduct).not.toHaveBeenCalled();
  });

  it('mengubah produk: memuat data, menampilkan catatan harga, dan menyimpan perubahan', async () => {
    render('/produk/p1');
    expect(await screen.findByDisplayValue('Kopi Hitam')).toBeInTheDocument();
    expect(screen.getByLabelText('Harga jual *')).toHaveValue('7.500');
    expect(screen.getByText('Perubahan harga tidak mengubah transaksi lama.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Harga jual *'));
    await userEvent.type(screen.getByLabelText('Harga jual *'), '8000');
    await userEvent.click(screen.getByRole('radio', { name: /Nonaktif/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    await waitFor(() =>
      expect(updateProduct).toHaveBeenCalledWith('p1', {
        category_id: 'c1',
        name: 'Kopi Hitam',
        price: '8000.00',
        image_path: null,
        is_active: false,
      }),
    );
  });

  it('produk dari organisasi lain atau tidak ada: pesan tidak ditemukan', async () => {
    getProduct.mockResolvedValueOnce({ ok: true, product: product({ organization_id: ORG_B }) });
    render('/produk/p1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Produk tidak ditemukan.');
  });

  it('error dari server ditampilkan dan pengguna tetap di formulir', async () => {
    createProduct.mockResolvedValueOnce({
      ok: false,
      message: 'Nama sudah digunakan di organisasi ini.',
    });
    render('/produk/baru');
    await screen.findByRole('heading', { name: 'Produk Baru' });
    await userEvent.type(screen.getByLabelText('Nama produk *'), 'Kopi Hitam');
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(await screen.findByText('Nama sudah digunakan di organisasi ini.')).toBeInTheDocument();
    expect(screen.queryByText('Daftar produk')).not.toBeInTheDocument();
  });
});
