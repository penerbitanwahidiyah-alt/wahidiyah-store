import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authValue, renderWithAuth, superAdminCtx } from '../../test/helpers';

const listExpenseCategories = vi.fn();
const createExpenseCategory = vi.fn();
const updateExpenseCategory = vi.fn();

vi.mock('../../services/finance', () => ({
  listExpenseCategories: (...a: unknown[]) => listExpenseCategories(...a),
  createExpenseCategory: (...a: unknown[]) => createExpenseCategory(...a),
  updateExpenseCategory: (...a: unknown[]) => updateExpenseCategory(...a),
}));

import { ExpenseCategoriesPanel } from './ExpenseCategoriesPanel';

beforeEach(() => {
  vi.clearAllMocks();
  listExpenseCategories.mockResolvedValue({
    ok: true,
    categories: [
      { id: 'c1', name: 'Transportasi', is_active: true, sort_order: 2 },
      { id: 'c2', name: 'Lainnya', is_active: false, sort_order: 6 },
    ],
  });
  createExpenseCategory.mockResolvedValue({ ok: true });
  updateExpenseCategory.mockResolvedValue({ ok: true });
});

const render = () =>
  renderWithAuth(
    <ExpenseCategoriesPanel />,
    authValue({ context: superAdminCtx, selectedOrgId: null }),
  );

describe('ExpenseCategoriesPanel', () => {
  it('daftar kategori dengan status ikon+teks dan tanpa tombol hapus', async () => {
    render();
    const row = (await screen.findByText('Transportasi')).closest('tr')!;
    expect(within(row).getByText('Aktif')).toBeInTheDocument();
    expect(
      within(screen.getByText('Lainnya').closest('tr')!).getByText('Nonaktif'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /hapus/i })).not.toBeInTheDocument();
  });

  it('kategori baru: validasi nama, lalu urutan = maksimum + 1', async () => {
    render();
    await screen.findByText('Transportasi');
    await userEvent.click(screen.getByRole('button', { name: /Kategori baru/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(within(dialog).getByText(/Nama wajib diisi/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Nama kategori'), ' Konsumsi tamu ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(() => expect(createExpenseCategory).toHaveBeenCalledWith('Konsumsi tamu', 7));
    expect(await screen.findByRole('status')).toHaveTextContent('Kategori dibuat.');
  });

  it('ubah nama dan aktif/nonaktif; galat server ditampilkan', async () => {
    render();
    const row = (await screen.findByText('Transportasi')).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Ubah nama' }));
    const dialog = screen.getByRole('dialog');
    const input = within(dialog).getByLabelText('Nama kategori');
    await userEvent.clear(input);
    await userEvent.type(input, 'Transport');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(() =>
      expect(updateExpenseCategory).toHaveBeenCalledWith('c1', { name: 'Transport' }),
    );

    await userEvent.click(
      within(screen.getByText('Lainnya').closest('tr')!).getByRole('button', { name: 'Aktifkan' }),
    );
    await waitFor(() =>
      expect(updateExpenseCategory).toHaveBeenCalledWith('c2', { is_active: true }),
    );

    updateExpenseCategory.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    await userEvent.click(
      within((await screen.findByText('Transportasi')).closest('tr')!).getByRole('button', {
        name: 'Nonaktifkan',
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
  });
});
