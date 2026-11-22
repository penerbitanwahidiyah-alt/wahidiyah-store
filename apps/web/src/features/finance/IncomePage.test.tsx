import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, financeCtx, renderWithAuth, viewerCtx } from '../../test/helpers';

const listLedger = vi.fn();
const listFundBalances = vi.fn();
const loadAllocations = vi.fn();
const recordIncome = vi.fn();
const reverseCashTransaction = vi.fn();

vi.mock('../../services/finance', () => ({
  listLedger: (...a: unknown[]) => listLedger(...a),
  listFundBalances: (...a: unknown[]) => listFundBalances(...a),
  loadAllocations: (...a: unknown[]) => loadAllocations(...a),
  recordIncome: (...a: unknown[]) => recordIncome(...a),
  reverseCashTransaction: (...a: unknown[]) => reverseCashTransaction(...a),
}));

import { IncomePage } from './IncomePage';

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  organization_id: ORG_A,
  kind: 'income',
  direction: 'in',
  amount: 1_000_000,
  occurred_on: '2026-11-20',
  expense_category_id: null,
  expense_category_name: null,
  description: 'Modal awal event',
  reverses_id: null,
  receipt_path: null,
  created_by_name: 'Budi',
  created_at: '2026-11-20T01:00:00Z',
  is_reversed: false,
  ...over,
});
const fund = (
  id: string,
  type: string,
  name: string,
  org: string | null = ORG_A,
  active = true,
) => ({
  fund_source_id: id,
  organization_id: org,
  source_type: type,
  name,
  is_active: active,
  balance: 0,
});

beforeEach(() => {
  vi.clearAllMocks();
  listLedger.mockResolvedValue({
    ok: true,
    rows: [
      row('t1'),
      row('t2', { is_reversed: true, description: 'Salah catat', amount: 500 }),
      row('t3', { kind: 'income_reversal', direction: 'out', description: 'Pembalik' }),
    ],
    hasMore: true,
  });
  listFundBalances.mockResolvedValue({
    ok: true,
    funds: [
      fund('f1', 'initial_capital', 'Modal Awal BTWP'),
      fund('f2', 'additional_funds', 'Dana Tambahan BTWP'),
      fund('f3', 'sales_proceeds', 'Hasil Penjualan BTWP'),
      fund('f4', 'cash_variance', 'Selisih Kas BTWP'),
      fund('f5', 'initial_capital', 'Modal Bersama', null),
      fund('f6', 'other_income', 'Pemasukan Lain BTWP', ORG_A, false),
    ],
  });
  loadAllocations.mockResolvedValue({
    ok: true,
    allocations: [
      { cash_transaction_id: 't1', fund_source_id: 'f1', amount: 1_000_000 },
      { cash_transaction_id: 't2', fund_source_id: 'f2', amount: 500 },
    ],
  });
  recordIncome.mockResolvedValue({ ok: true });
  reverseCashTransaction.mockResolvedValue({ ok: true });
});

const render = (ctx = financeCtx) =>
  renderWithAuth(<IncomePage />, authValue({ context: ctx, selectedOrgId: ORG_A }));

describe('IncomePage (W-11)', () => {
  it('menampilkan sumber dana, nominal berpanah (Masuk/Keluar), penginput, dan status Dibalik; menyebut penjualan otomatis', async () => {
    render();
    const t1 = (await screen.findByText('Modal awal event')).closest('tr')!;
    expect(within(t1).getByText('Modal Awal BTWP')).toBeInTheDocument();
    expect(within(t1).getByText('Rp1.000.000')).toBeInTheDocument();
    expect(within(t1).getByLabelText('Masuk')).toBeInTheDocument();
    expect(within(t1).getByText('Budi')).toBeInTheDocument();
    const t2 = screen.getByText('Salah catat').closest('tr')!;
    expect(within(t2).getByText('Dibalik')).toBeInTheDocument();
    expect(
      within(screen.getByText('Pembalik').closest('tr')!).getByLabelText('Keluar'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Pendapatan penjualan \(otomatis/)).toBeInTheDocument();
  });

  it('pemegang hak lihat saja tidak melihat Pemasukan baru maupun Balik', async () => {
    render(viewerCtx);
    await screen.findByText('Modal awal event');
    expect(screen.queryByRole('button', { name: /Pemasukan baru/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Balik' })).not.toBeInTheDocument();
  });

  it('Balik hanya untuk pemasukan yang belum dibalik (bukan pembalikan, bukan yang sudah dibalik)', async () => {
    render();
    await screen.findByText('Modal awal event');
    expect(screen.getAllByRole('button', { name: 'Balik' })).toHaveLength(1);
  });

  it('dialog pemasukan: hanya sumber dana jenis pemasukan manual (bukan hasil penjualan, selisih, atau nonaktif); catatan bukan pendapatan', async () => {
    render();
    await screen.findByText('Modal awal event');
    await userEvent.click(screen.getByRole('button', { name: /Pemasukan baru/ }));
    const dialog = screen.getByRole('dialog');
    const names = within(dialog)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(names.join('|')).toMatch(/Modal Awal BTWP/);
    expect(names.join('|')).toMatch(/Modal Bersama/);
    expect(names.join('|')).not.toMatch(/Hasil Penjualan|Selisih Kas|Pemasukan Lain BTWP/);
    await userEvent.selectOptions(within(dialog).getByLabelText('Sumber dana *'), 'f1');
    expect(within(dialog).getByText(/Bukan pendapatan/)).toBeInTheDocument();
  });

  it('validasi dialog, lalu mengirim nominal sebagai string desimal', async () => {
    render();
    await screen.findByText('Modal awal event');
    await userEvent.click(screen.getByRole('button', { name: /Pemasukan baru/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(within(dialog).getByText('Pilih sumber dana.')).toBeInTheDocument();
    expect(within(dialog).getByText('Nominal harus lebih dari nol.')).toBeInTheDocument();
    expect(within(dialog).getByText('Keterangan minimal 3 karakter.')).toBeInTheDocument();
    expect(recordIncome).not.toHaveBeenCalled();

    await userEvent.selectOptions(within(dialog).getByLabelText('Sumber dana *'), 'f2');
    await userEvent.type(within(dialog).getByLabelText('Nominal *'), '250000');
    await userEvent.type(
      within(dialog).getByLabelText('Keterangan *'),
      ' Tambahan dari bendahara ',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    await waitFor(() =>
      expect(recordIncome).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: ORG_A,
          fundSourceId: 'f2',
          amount: '250000.00',
          description: 'Tambahan dari bendahara',
        }),
      ),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Pemasukan dicatat.');
  });

  it('kesalahan server (kas tertutup) tampil di dialog', async () => {
    recordIncome.mockResolvedValueOnce({
      ok: false,
      message: 'Kas belum dibuka. Hubungi Super Admin untuk membuka kas.',
    });
    render();
    await screen.findByText('Modal awal event');
    await userEvent.click(screen.getByRole('button', { name: /Pemasukan baru/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText('Sumber dana *'), 'f1');
    await userEvent.type(within(dialog).getByLabelText('Nominal *'), '1000');
    await userEvent.type(within(dialog).getByLabelText('Keterangan *'), 'Setoran');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(await within(dialog).findByText(/Kas belum dibuka/)).toBeInTheDocument();
  });

  it('membalik pemasukan: alasan wajib, lalu memanggil reverse dan memuat ulang', async () => {
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Balik' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Catatan asli tetap tersimpan/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Balik catatan' }));
    expect(within(dialog).getByText(/Alasan wajib diisi/)).toBeInTheDocument();
    expect(reverseCashTransaction).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByLabelText('Alasan *'), 'Salah input');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Balik catatan' }));
    await waitFor(() => expect(reverseCashTransaction).toHaveBeenCalledWith('t1', 'Salah input'));
    expect(await screen.findByRole('status')).toHaveTextContent('Pemasukan dibalik');
  });

  it('pagination: Berikutnya memuat halaman 1; Sebelumnya kembali', async () => {
    render();
    await screen.findByText('Modal awal event');
    await userEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
    await waitFor(() =>
      expect(listLedger).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 })),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Sebelumnya' }));
    await waitFor(() =>
      expect(listLedger).toHaveBeenLastCalledWith(expect.objectContaining({ page: 0 })),
    );
  });

  it('kosong dan error', async () => {
    listLedger.mockResolvedValueOnce({ ok: true, rows: [], hasMore: false });
    const { unmount } = render();
    expect(await screen.findByText('Belum ada pemasukan yang dicatat.')).toBeInTheDocument();
    unmount();
    listLedger.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
  });
});
