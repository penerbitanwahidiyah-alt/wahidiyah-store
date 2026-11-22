import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, financeCtx, renderWithAuth, viewerCtx } from '../../test/helpers';

const listLedger = vi.fn();
const listFundBalances = vi.fn();
const loadAllocations = vi.fn();
const listExpenseCategories = vi.fn();
const signedReceiptUrl = vi.fn();
const reverseCashTransaction = vi.fn();

vi.mock('../../services/finance', () => ({
  listLedger: (...a: unknown[]) => listLedger(...a),
  listFundBalances: (...a: unknown[]) => listFundBalances(...a),
  loadAllocations: (...a: unknown[]) => loadAllocations(...a),
  listExpenseCategories: (...a: unknown[]) => listExpenseCategories(...a),
  signedReceiptUrl: (...a: unknown[]) => signedReceiptUrl(...a),
  reverseCashTransaction: (...a: unknown[]) => reverseCashTransaction(...a),
}));

import { ExpensesPage } from './ExpensesPage';

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  organization_id: ORG_A,
  kind: 'expense',
  direction: 'out',
  amount: 150_000,
  occurred_on: '2026-11-20',
  expense_category_id: 'c1',
  expense_category_name: 'Transportasi',
  description: 'Ongkos angkut',
  reverses_id: null,
  receipt_path: null,
  created_by_name: 'Budi',
  created_at: '2026-11-20T01:00:00Z',
  is_reversed: false,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  listLedger.mockResolvedValue({
    ok: true,
    rows: [
      row('e1', { receipt_path: `${ORG_A}/nota.png` }),
      row('e2', { description: 'Sudah dibalik', is_reversed: true, amount: 1000 }),
      row('e3', {
        kind: 'expense_reversal',
        direction: 'in',
        expense_category_id: null,
        expense_category_name: null,
        description: 'Pembalik e2',
      }),
    ],
    hasMore: false,
  });
  listFundBalances.mockResolvedValue({
    ok: true,
    funds: [
      {
        fund_source_id: 'f1',
        organization_id: ORG_A,
        source_type: 'initial_capital',
        name: 'Modal Awal BTWP',
        is_active: true,
        balance: 1,
      },
      {
        fund_source_id: 'f2',
        organization_id: ORG_A,
        source_type: 'sales_proceeds',
        name: 'Hasil Penjualan BTWP',
        is_active: true,
        balance: 1,
      },
    ],
  });
  loadAllocations.mockResolvedValue({
    ok: true,
    allocations: [
      { cash_transaction_id: 'e1', fund_source_id: 'f1', amount: 50_000 },
      { cash_transaction_id: 'e1', fund_source_id: 'f2', amount: 100_000 },
    ],
  });
  listExpenseCategories.mockResolvedValue({
    ok: true,
    categories: [{ id: 'c1', name: 'Transportasi', is_active: true, sort_order: 1 }],
  });
  signedReceiptUrl.mockResolvedValue('https://files.example.test/nota.png');
  reverseCashTransaction.mockResolvedValue({ ok: true });
});

const render = (ctx = financeCtx) =>
  renderWithAuth(<ExpensesPage />, authValue({ context: ctx, selectedOrgId: ORG_A }));

describe('ExpensesPage (W-12)', () => {
  it('menampilkan kategori, nominal keluar, rincian alokasi per sumber dana, dan penginput', async () => {
    render();
    const e1 = (await screen.findByText('Ongkos angkut')).closest('tr')!;
    expect(within(e1).getByText('Transportasi')).toBeInTheDocument();
    expect(within(e1).getByText('−Rp150.000')).toBeInTheDocument();
    expect(within(e1).getByText('Modal Awal BTWP: Rp50.000')).toBeInTheDocument();
    expect(within(e1).getByText('Hasil Penjualan BTWP: Rp100.000')).toBeInTheDocument();
    expect(within(e1).getByText('Budi')).toBeInTheDocument();
    const e3 = screen.getByText('Pembalik e2').closest('tr')!;
    expect(within(e3).getByText('Pembalikan pengeluaran')).toBeInTheDocument();
    expect(within(e3).getByText('+Rp150.000')).toBeInTheDocument();
  });

  it('tidak ada tombol hapus; Balik hanya untuk pengeluaran yang belum dibalik dan bagi pencatat', async () => {
    const { unmount } = render();
    await screen.findByText('Ongkos angkut');
    expect(screen.queryByRole('button', { name: /hapus/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Balik' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Pengeluaran baru/ })).toHaveAttribute(
      'href',
      '/keuangan/pengeluaran/baru',
    );
    unmount();
    render(viewerCtx);
    await screen.findByText('Ongkos angkut');
    expect(screen.queryByRole('button', { name: 'Balik' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Pengeluaran baru/ })).not.toBeInTheDocument();
  });

  it('Lihat nota membuka URL bertanda tangan di tab baru; gagal menampilkan pesan', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Lihat nota/ }));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        'https://files.example.test/nota.png',
        '_blank',
        'noopener,noreferrer',
      ),
    );
    signedReceiptUrl.mockResolvedValueOnce(null);
    await userEvent.click(screen.getByRole('button', { name: /Lihat nota/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nota tidak dapat dibuka.');
    open.mockRestore();
  });

  it('filter kategori dan rentang tanggal diteruskan ke kueri dan mereset halaman', async () => {
    render();
    await screen.findByText('Ongkos angkut');
    await userEvent.selectOptions(screen.getByLabelText('Kategori'), 'c1');
    await waitFor(() =>
      expect(listLedger).toHaveBeenLastCalledWith(
        expect.objectContaining({ categoryId: 'c1', page: 0 }),
      ),
    );
    await userEvent.type(screen.getByLabelText('Dari tanggal'), '2026-11-01');
    await userEvent.type(screen.getByLabelText('Sampai tanggal'), '2026-11-30');
    await waitFor(() =>
      expect(listLedger).toHaveBeenLastCalledWith(
        expect.objectContaining({
          fromDate: '2026-11-01',
          toDate: '2026-11-30',
          kinds: ['expense', 'expense_reversal'],
        }),
      ),
    );
  });

  it('membalik pengeluaran dengan alasan wajib', async () => {
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Balik' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Alasan *'), 'Nominal salah');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Balik catatan' }));
    await waitFor(() => expect(reverseCashTransaction).toHaveBeenCalledWith('e1', 'Nominal salah'));
    expect(await screen.findByRole('status')).toHaveTextContent('Saldo sumber dana dipulihkan');
  });

  it('kesalahan server saat membalik ditampilkan dan dialog tetap terbuka', async () => {
    reverseCashTransaction.mockResolvedValueOnce({
      ok: false,
      message: 'Catatan ini sudah dibalik sebelumnya.',
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Balik' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Alasan *'), 'Uji galat');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Balik catatan' }));
    expect(await within(dialog).findByText(/sudah dibalik sebelumnya/)).toBeInTheDocument();
  });

  it('kosong dan error dengan Coba lagi', async () => {
    listLedger.mockResolvedValueOnce({
      ok: false,
      message: 'Anda tidak memiliki izin untuk aksi ini.',
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('tidak memiliki izin');
    listLedger.mockResolvedValueOnce({ ok: true, rows: [], hasMore: false });
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText(/Belum ada pengeluaran/)).toBeInTheDocument();
  });
});
