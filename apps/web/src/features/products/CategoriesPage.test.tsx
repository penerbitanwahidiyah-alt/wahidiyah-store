import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, kasirCtx, managerCtx, renderWithAuth } from '../../test/helpers';

const listCategories = vi.fn();
const listProducts = vi.fn();
const createCategory = vi.fn();
const updateCategory = vi.fn();

vi.mock('../../services/products', () => ({
  listCategories: (...a: unknown[]) => listCategories(...a),
  listProducts: (...a: unknown[]) => listProducts(...a),
  createCategory: (...a: unknown[]) => createCategory(...a),
  updateCategory: (...a: unknown[]) => updateCategory(...a),
}));

import { CategoriesPage } from './CategoriesPage';

beforeEach(() => {
  vi.clearAllMocks();
  listCategories.mockResolvedValue({
    ok: true,
    categories: [
      { id: 'c1', organization_id: ORG_A, name: 'Minuman', is_active: true },
      { id: 'c2', organization_id: ORG_A, name: 'Lama', is_active: false },
    ],
  });
  listProducts.mockResolvedValue({
    ok: true,
    products: [
      { id: 'p1', category_id: 'c1' },
      { id: 'p2', category_id: 'c1' },
      { id: 'p3', category_id: null },
    ],
  });
  createCategory.mockResolvedValue({ ok: true });
  updateCategory.mockResolvedValue({ ok: true });
});

const render = (ctx = managerCtx) =>
  renderWithAuth(<CategoriesPage />, authValue({ context: ctx, selectedOrgId: ORG_A }));

describe('CategoriesPage (W-06)', () => {
  it('menampilkan jumlah produk dan status tiap kategori', async () => {
    render();
    const row = (await screen.findByText('Minuman')).closest('tr')!;
    expect(within(row).getByText('2')).toBeInTheDocument();
    expect(within(row).getByText('Aktif')).toBeInTheDocument();
    const old = screen.getByText('Lama').closest('tr')!;
    expect(within(old).getByText('0')).toBeInTheDocument();
    expect(within(old).getByText('Nonaktif')).toBeInTheDocument();
  });

  it('tidak ada tombol hapus; kasir tidak melihat aksi apa pun', async () => {
    const { unmount } = render();
    await screen.findByText('Minuman');
    expect(screen.queryByRole('button', { name: /hapus/i })).not.toBeInTheDocument();
    unmount();
    render(kasirCtx);
    await screen.findByText('Minuman');
    expect(
      screen.queryByRole('button', { name: /Kategori baru|Ubah nama|Nonaktifkan|Aktifkan/ }),
    ).not.toBeInTheDocument();
  });

  it('membuat kategori dengan validasi nama', async () => {
    render();
    await screen.findByText('Minuman');
    await userEvent.click(screen.getByRole('button', { name: /Kategori baru/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(within(dialog).getByText(/Nama wajib diisi/)).toBeInTheDocument();
    expect(createCategory).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByLabelText('Nama kategori'), ' Makanan ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(() => expect(createCategory).toHaveBeenCalledWith(ORG_A, 'Makanan'));
    expect(await screen.findByRole('status')).toHaveTextContent('Kategori dibuat.');
  });

  it('mengganti nama dan menonaktifkan/mengaktifkan', async () => {
    render();
    const row = (await screen.findByText('Minuman')).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Ubah nama' }));
    const dialog = screen.getByRole('dialog');
    const input = within(dialog).getByLabelText('Nama kategori');
    await userEvent.clear(input);
    await userEvent.type(input, 'Minuman Panas');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(() =>
      expect(updateCategory).toHaveBeenCalledWith('c1', { name: 'Minuman Panas' }),
    );

    await userEvent.click(
      within((await screen.findByText('Minuman')).closest('tr')!).getByRole('button', {
        name: 'Nonaktifkan',
      }),
    );
    await waitFor(() => expect(updateCategory).toHaveBeenCalledWith('c1', { is_active: false }));
    await userEvent.click(
      within(screen.getByText('Lama').closest('tr')!).getByRole('button', { name: 'Aktifkan' }),
    );
    await waitFor(() => expect(updateCategory).toHaveBeenCalledWith('c2', { is_active: true }));
  });

  it('error dari server saat mengubah status ditampilkan', async () => {
    updateCategory.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    const row = (await screen.findByText('Minuman')).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Nonaktifkan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
  });
});
