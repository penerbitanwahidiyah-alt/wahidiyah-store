import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, financeCtx, renderWithAuth, viewerCtx } from '../../test/helpers';

const listFundBalances = vi.fn();
const listExpenseCategories = vi.fn();
const currentSessionStatus = vi.fn();
const recordExpense = vi.fn();
const uploadReceipt = vi.fn();

vi.mock('../../services/finance', () => ({
  listFundBalances: (...a: unknown[]) => listFundBalances(...a),
  listExpenseCategories: (...a: unknown[]) => listExpenseCategories(...a),
  currentSessionStatus: (...a: unknown[]) => currentSessionStatus(...a),
  recordExpense: (...a: unknown[]) => recordExpense(...a),
  uploadReceipt: (...a: unknown[]) => uploadReceipt(...a),
}));

import { ExpenseFormPage } from './ExpenseFormPage';

const fund = (
  id: string,
  type: string,
  name: string,
  balance: number,
  org: string | null = ORG_A,
  active = true,
) => ({
  fund_source_id: id,
  organization_id: org,
  source_type: type,
  name,
  is_active: active,
  balance,
});

beforeEach(() => {
  vi.clearAllMocks();
  listFundBalances.mockResolvedValue({
    ok: true,
    funds: [
      fund('modal', 'initial_capital', 'Modal Awal BTWP', 950_000),
      fund('jual', 'sales_proceeds', 'Hasil Penjualan BTWP', 200_000),
      fund('bersama', 'initial_capital', 'Modal Bersama', 480_000, null),
      fund('selisih', 'cash_variance', 'Selisih Kas BTWP', 10_000),
      fund('mati', 'other_income', 'Pemasukan Lain BTWP', 5_000, ORG_A, false),
    ],
  });
  listExpenseCategories.mockResolvedValue({
    ok: true,
    categories: [
      { id: 'c1', name: 'Transportasi', is_active: true, sort_order: 1 },
      { id: 'c2', name: 'Lama', is_active: false, sort_order: 2 },
    ],
  });
  currentSessionStatus.mockResolvedValue({
    ok: true,
    status: 'open',
    openedAt: '2026-11-20T01:00:00Z',
  });
  recordExpense.mockResolvedValue({ ok: true });
  uploadReceipt.mockResolvedValue({ ok: true, path: `${ORG_A}/nota-1.pdf` });
});

function render(ctx = financeCtx) {
  return renderWithAuth(
    <Routes>
      <Route path="/keuangan/pengeluaran" element={<p>Daftar pengeluaran</p>} />
      <Route path="/keuangan/pengeluaran/baru" element={<ExpenseFormPage />} />
    </Routes>,
    authValue({ context: ctx, selectedOrgId: ORG_A }),
    '/keuangan/pengeluaran/baru',
  );
}

const summary = () => screen.getByTestId('allocation-summary');
const save = () => screen.getByRole('button', { name: 'Simpan' });
async function ready() {
  await screen.findByRole('heading', { name: 'Pengeluaran Baru' });
}
async function fillBasics(user: ReturnType<typeof userEvent.setup>) {
  await user.selectOptions(screen.getByLabelText('Kategori *'), 'c1');
  await user.type(screen.getByLabelText('Keterangan *'), 'Ongkos angkut barang');
}

describe('ExpenseFormPage (W-13)', () => {
  it('pengguna tanpa finance.record mendapat Tidak ada akses', () => {
    render(viewerCtx);
    expect(screen.getByRole('heading', { name: 'Tidak ada akses' })).toBeInTheDocument();
  });

  it('tampil sebagai dialog modal berjudul Pengeluaran Baru dan Batal kembali ke daftar', async () => {
    render();
    await ready();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Pengeluaran Baru' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Nominal *')).toBeInTheDocument(); // formulir berada di dalam dialog
    await userEvent.click(within(dialog).getByRole('button', { name: 'Batal' }));
    expect(await screen.findByText('Daftar pengeluaran')).toBeInTheDocument();
  });

  it('opsi sumber dana: tanpa selisih kas dan nonaktif; saldo ditampilkan; kategori nonaktif tidak ditawarkan; Simpan nonaktif', async () => {
    render();
    await ready();
    const names = within(screen.getByLabelText('Sumber dana 1'))
      .getAllByRole('option')
      .map((o) => o.textContent ?? '');
    expect(names.join('|')).toMatch(/Modal Awal BTWP.*saldo Rp950\.000/);
    expect(names.join('|')).toMatch(/Modal Bersama.*\(Bersama\)/);
    expect(names.join('|')).not.toMatch(/Selisih Kas|Pemasukan Lain BTWP/);
    expect(screen.queryByRole('option', { name: 'Lama' })).not.toBeInTheDocument();
    expect(save()).toBeDisabled();
    expect(summary()).toHaveTextContent('Belum seimbang');
  });

  it('skenario PRD: Rp150.000 = Rp50.000 modal awal + Rp100.000 hasil penjualan; menyimpan dengan string desimal', async () => {
    const user = userEvent.setup();
    render();
    await ready();
    await user.type(screen.getByLabelText('Nominal *'), '150000');
    await user.selectOptions(screen.getByLabelText('Sumber dana 1'), 'modal');
    await user.type(screen.getByLabelText('Nominal alokasi 1'), '50000');
    expect(summary()).toHaveTextContent('Sisa: Rp100.000');
    expect(save()).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Tambah sumber dana/ }));
    await user.selectOptions(screen.getByLabelText('Sumber dana 2'), 'jual');
    await user.type(screen.getByLabelText('Nominal alokasi 2'), '100000');
    expect(summary()).toHaveTextContent('Teralokasi Rp150.000 dari Rp150.000');
    expect(summary()).toHaveTextContent('Sisa: Rp0');
    expect(summary()).toHaveTextContent('Seimbang');
    expect(save()).toBeEnabled();

    await fillBasics(user);
    await user.click(save());
    await waitFor(() =>
      expect(recordExpense).toHaveBeenCalledWith({
        organizationId: ORG_A,
        occurredOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        expenseCategoryId: 'c1',
        description: 'Ongkos angkut barang',
        amount: '150000.00',
        allocations: [
          { fund_source_id: 'modal', amount: '50000.00' },
          { fund_source_id: 'jual', amount: '100000.00' },
        ],
        receiptPath: null,
      }),
    );
    expect(await screen.findByText('Daftar pengeluaran')).toBeInTheDocument();
  });

  it('total alokasi kurang atau lebih dari nominal menonaktifkan Simpan', async () => {
    const user = userEvent.setup();
    render();
    await ready();
    await user.type(screen.getByLabelText('Nominal *'), '100000');
    await user.selectOptions(screen.getByLabelText('Sumber dana 1'), 'modal');
    await user.type(screen.getByLabelText('Nominal alokasi 1'), '120000');
    expect(summary()).toHaveTextContent('Sisa: -Rp20.000');
    expect(save()).toBeDisabled();
  });

  it('alokasi melebihi saldo ditandai "Melebihi saldo." dan Simpan nonaktif', async () => {
    const user = userEvent.setup();
    render();
    await ready();
    await user.type(screen.getByLabelText('Nominal *'), '250000');
    await user.selectOptions(screen.getByLabelText('Sumber dana 1'), 'jual'); // saldo 200rb
    await user.type(screen.getByLabelText('Nominal alokasi 1'), '250000');
    expect(screen.getByText('Melebihi saldo.')).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it('sumber dana yang sudah dipakai tidak dapat dipilih lagi di baris lain; tombol tambah mati saat semua terpakai', async () => {
    const user = userEvent.setup();
    render();
    await ready();
    await user.selectOptions(screen.getByLabelText('Sumber dana 1'), 'modal');
    await user.click(screen.getByRole('button', { name: /Tambah sumber dana/ }));
    const row2 = within(screen.getByLabelText('Sumber dana 2'));
    expect(row2.getByRole('option', { name: /Modal Awal BTWP/ })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Sumber dana 2'), 'jual');
    await user.click(screen.getByRole('button', { name: /Tambah sumber dana/ }));
    await user.selectOptions(screen.getByLabelText('Sumber dana 3'), 'bersama');
    expect(screen.getByRole('button', { name: /Tambah sumber dana/ })).toBeDisabled();
  });

  it('menghapus baris alokasi; baris terakhir tidak dapat dihapus', async () => {
    const user = userEvent.setup();
    render();
    await ready();
    expect(screen.getByRole('button', { name: 'Hapus sumber dana 1' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Tambah sumber dana/ }));
    expect(screen.getByLabelText('Sumber dana 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hapus sumber dana 2' }));
    expect(screen.queryByLabelText('Sumber dana 2')).not.toBeInTheDocument();
  });

  it('Bagi otomatis mengisi baris berurutan sesuai saldo hingga seimbang', async () => {
    const user = userEvent.setup();
    render();
    await ready();
    await user.type(screen.getByLabelText('Nominal *'), '1200000');
    await user.click(screen.getByRole('button', { name: 'Bagi otomatis' }));
    expect(screen.getByLabelText('Nominal alokasi 1')).toHaveValue('950.000');
    expect(screen.getByLabelText('Nominal alokasi 2')).toHaveValue('200.000');
    expect(screen.getByLabelText('Nominal alokasi 3')).toHaveValue('50.000');
    expect(summary()).toHaveTextContent('Sisa: Rp0');
  });

  it('Bagi otomatis dengan total melebihi seluruh saldo menampilkan pesan dan tidak mengubah baris', async () => {
    const user = userEvent.setup();
    render();
    await ready();
    await user.type(screen.getByLabelText('Nominal *'), '5000000');
    await user.click(screen.getByRole('button', { name: 'Bagi otomatis' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Total saldo sumber dana tidak cukup');
    expect(screen.queryByLabelText('Sumber dana 2')).not.toBeInTheDocument();
  });

  it('kas tertutup: banner peringatan dan Simpan tetap nonaktif walau alokasi seimbang', async () => {
    currentSessionStatus.mockResolvedValue({ ok: true, status: 'closed', openedAt: null });
    const user = userEvent.setup();
    render();
    await screen.findByText(/Kas belum dibuka/);
    await user.type(screen.getByLabelText('Nominal *'), '1000');
    await user.selectOptions(screen.getByLabelText('Sumber dana 1'), 'modal');
    await user.type(screen.getByLabelText('Nominal alokasi 1'), '1000');
    expect(summary()).toHaveTextContent('Seimbang');
    expect(save()).toBeDisabled();
  });

  it('kategori dan keterangan wajib diisi saat menyimpan (alokasi seimbang tidak cukup)', async () => {
    const user = userEvent.setup();
    render();
    await ready();
    await user.type(screen.getByLabelText('Nominal *'), '1000');
    await user.selectOptions(screen.getByLabelText('Sumber dana 1'), 'modal');
    await user.type(screen.getByLabelText('Nominal alokasi 1'), '1000');
    await user.click(save());
    expect(screen.getByText('Pilih kategori.')).toBeInTheDocument();
    expect(screen.getByText('Keterangan minimal 3 karakter.')).toBeInTheDocument();
    expect(recordExpense).not.toHaveBeenCalled();
  });

  it('kesalahan server ditampilkan dan pengguna tetap di formulir (mis. dana bersama tanpa izin)', async () => {
    recordExpense.mockResolvedValueOnce({
      ok: false,
      message:
        'Dana bersama hanya dapat dipakai Super Admin atau pengguna yang berizin mencatat keuangan di semua organisasi.',
    });
    const user = userEvent.setup();
    render();
    await ready();
    await user.type(screen.getByLabelText('Nominal *'), '1000');
    await user.selectOptions(screen.getByLabelText('Sumber dana 1'), 'bersama');
    await user.type(screen.getByLabelText('Nominal alokasi 1'), '1000');
    await fillBasics(user);
    await user.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent(/Dana bersama hanya dapat dipakai/);
    expect(screen.queryByText('Daftar pengeluaran')).not.toBeInTheDocument();
  });

  it('nota tidak valid ditolak di klien; nota valid diunggah dulu lalu path-nya dikirim', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render();
    await ready();
    await user.upload(
      screen.getByLabelText(/Nota/),
      new File(['x'], 'a.gif', { type: 'image/gif' }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('JPG, PNG, WebP, atau PDF');
    expect(uploadReceipt).not.toHaveBeenCalled();

    await user.upload(
      screen.getByLabelText(/Nota/),
      new File(['abc'], 'nota.pdf', { type: 'application/pdf' }),
    );
    await user.type(screen.getByLabelText('Nominal *'), '1000');
    await user.selectOptions(screen.getByLabelText('Sumber dana 1'), 'modal');
    await user.type(screen.getByLabelText('Nominal alokasi 1'), '1000');
    await fillBasics(user);
    await user.click(save());
    await waitFor(() => expect(uploadReceipt).toHaveBeenCalledWith(ORG_A, expect.any(File)));
    await waitFor(() =>
      expect(recordExpense).toHaveBeenCalledWith(
        expect.objectContaining({ receiptPath: `${ORG_A}/nota-1.pdf` }),
      ),
    );
  });

  it('gagal mengunggah nota menghentikan pencatatan', async () => {
    uploadReceipt.mockResolvedValueOnce({
      ok: false,
      message: 'Gagal mengunggah nota. Coba lagi.',
    });
    const user = userEvent.setup();
    render();
    await ready();
    await user.upload(
      screen.getByLabelText(/Nota/),
      new File(['abc'], 'nota.png', { type: 'image/png' }),
    );
    await user.type(screen.getByLabelText('Nominal *'), '1000');
    await user.selectOptions(screen.getByLabelText('Sumber dana 1'), 'modal');
    await user.type(screen.getByLabelText('Nominal alokasi 1'), '1000');
    await fillBasics(user);
    await user.click(save());
    expect(await screen.findByText('Gagal mengunggah nota. Coba lagi.')).toBeInTheDocument();
    expect(recordExpense).not.toHaveBeenCalled();
  });
});
