import { render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../app/auth/AuthContext';
import {
  ORG_A,
  ORG_B,
  authValue,
  combinedCtx,
  oversellCtx,
  posCtx,
  renderWithAuth,
} from '../../test/helpers';

const listSaleProducts = vi.fn();
const listAllSaleProducts = vi.fn();
const createSale = vi.fn();
const listCategories = vi.fn();
const signedImageUrls = vi.fn();
const currentSessionStatus = vi.fn();

vi.mock('../../services/pos', () => ({
  listSaleProducts: (...a: unknown[]) => listSaleProducts(...a),
  listAllSaleProducts: (...a: unknown[]) => listAllSaleProducts(...a),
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
  currentSessionStatus.mockResolvedValue({
    ok: true,
    status: 'open',
    openedAt: null,
    salesSessionId: 'ss1',
  });
  createSale.mockResolvedValue({ ok: true, sale: sale() });
});

const render = (ctx = posCtx, org: string | null = ORG_A) =>
  renderWithAuth(<PosPage />, authValue({ context: ctx, selectedOrgId: org }));
const tap = (name: string) =>
  userEvent.click(screen.getByRole('button', { name: `Tambah ${name}` }));

describe('PosPage (W-03)', () => {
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
    currentSessionStatus.mockResolvedValue({
      ok: true,
      status: 'closed',
      openedAt: null,
      salesSessionId: null,
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('Kas belum dibuka');
    expect(screen.getByRole('button', { name: /Bayar/ })).toBeDisabled();
  });

  it('kas terbuka tetapi sesi penjualan tertutup: POS terkunci dan pesan menyebut sesi penjualan', async () => {
    currentSessionStatus.mockResolvedValue({
      ok: true,
      status: 'open',
      openedAt: null,
      salesSessionId: null,
    });
    render();
    expect(await screen.findByRole('alert')).toHaveTextContent('Sesi penjualan belum dibuka');
    expect(screen.getByRole('button', { name: /Bayar/ })).toBeDisabled();
    expect(createSale).not.toHaveBeenCalled();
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
        salesSessionId: 'ss1',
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

describe('PosPage mode Gabungan dan pergantian organisasi', () => {
  const prod = (id: string, org: string, name: string, price: number) => ({
    id,
    organization_id: org,
    name,
    price,
    category_id: null,
    image_path: null,
    stock_qty: 50,
  });
  const combinedValue = (over: Record<string, unknown> = {}) =>
    authValue({ context: combinedCtx, selectedOrgId: null, ...over });

  beforeEach(() => {
    listAllSaleProducts.mockResolvedValue({
      ok: true,
      products: [prod('k', ORG_A, 'Kopi', 7500.5), prod('kb', ORG_B, 'Kopi BUWP', 5000)],
    });
    createSale.mockImplementation(
      async (input: { organizationId: string; amountReceived: string }) => ({
        ok: true,
        sale: sale({
          transaction_id: `t-${input.organizationId}`,
          receipt_no: input.organizationId === ORG_A ? 'BTWP-00001' : 'BUWP-00001',
          amount_received: Number(input.amountReceived),
        }),
      }),
    );
  });

  it('Kasir tampil di mode Gabungan (bukan "Tidak ada akses"): produk lintas organisasi dengan label organisasi', async () => {
    renderWithAuth(<PosPage />, combinedValue());
    expect(await screen.findByText('Kopi')).toBeInTheDocument();
    expect(screen.getByText('Kopi BUWP')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Kasir/ })).toHaveTextContent('Gabungan');
    expect(listAllSaleProducts).toHaveBeenCalledWith([ORG_A, ORG_B]);
    expect(listSaleProducts).not.toHaveBeenCalled();
    expect(screen.getByText('BTWP')).toBeInTheDocument();
    expect(screen.getByText('BUWP')).toBeInTheDocument();
  });

  it('hanya organisasi berizin pos.sell yang dimuat dan dapat dijual', async () => {
    const onlyA = {
      ...combinedCtx,
      memberships: [
        combinedCtx.memberships[0]!,
        { ...combinedCtx.memberships[1]!, permissions: ['report.view' as const] },
      ],
    };
    renderWithAuth(<PosPage />, authValue({ context: onlyA, selectedOrgId: null }));
    await screen.findByText('Kopi');
    expect(listAllSaleProducts).toHaveBeenCalledWith([ORG_A]);
  });

  it('tanpa organisasi berizin: pesan jelas dan tidak memuat produk', () => {
    const none = {
      ...combinedCtx,
      memberships: [{ ...combinedCtx.memberships[0]!, permissions: ['report.view' as const] }],
    };
    renderWithAuth(<PosPage />, authValue({ context: none, selectedOrgId: null }));
    expect(screen.getByText(/tidak memiliki izin berjualan/)).toBeInTheDocument();
    expect(listAllSaleProducts).not.toHaveBeenCalled();
  });

  it('checkout lintas organisasi: satu penjualan per organisasi dengan kunci berbeda; uang diterima dipisah; satu panel sukses', async () => {
    renderWithAuth(<PosPage />, combinedValue());
    await screen.findByText('Kopi');
    await userEvent.click(screen.getByRole('button', { name: 'Tambah Kopi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Tambah Kopi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Tambah Kopi BUWP' }));
    const subtotals = screen.getByRole('list', { name: 'Subtotal per organisasi' });
    expect(within(subtotals).getByText('Rp15.001')).toBeInTheDocument();
    expect(within(subtotals).getByText('Rp5.000')).toBeInTheDocument();
    expect(screen.getByText(/satu struk per organisasi/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Bayar/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Uang diterima'), '50000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Selesaikan' }));
    await screen.findByText('Transaksi berhasil');

    expect(createSale).toHaveBeenCalledTimes(2);
    type Call = {
      organizationId: string;
      idempotencyKey: string;
      items: Array<{ product_id: string; quantity: number }>;
      amountReceived: string;
    };
    const calls = createSale.mock.calls.map((c) => c[0] as Call);
    const a = calls[0]!;
    const b = calls[1]!;
    expect(a).toMatchObject({
      organizationId: ORG_A,
      items: [{ product_id: 'k', quantity: 2 }],
      amountReceived: '15001.00',
    }); // tepat subtotalnya
    expect(b).toMatchObject({
      organizationId: ORG_B,
      items: [{ product_id: 'kb', quantity: 1 }],
      amountReceived: '34999.00',
    }); // sisa (kembalian) di organisasi terakhir
    expect(a.idempotencyKey).not.toBe(b.idempotencyKey);
    expect(a.items.some((i) => i.product_id === 'kb')).toBe(false); // barang organisasi lain tidak ikut
    expect(screen.getByText(/BTWP-00001 · No\. BUWP-00001/)).toBeInTheDocument();
  });

  it('sebagian gagal: yang tersimpan keluar dari keranjang dan tidak dikirim ulang; sisa dapat dicoba lagi', async () => {
    createSale.mockImplementation(async (input: { organizationId: string }) =>
      input.organizationId === ORG_B
        ? { ok: false, message: 'Stok tidak mencukupi.', definitive: true }
        : { ok: true, sale: sale({ transaction_id: 't-a', receipt_no: 'BTWP-00009' }) },
    );
    renderWithAuth(<PosPage />, combinedValue());
    await screen.findByText('Kopi');
    await userEvent.click(screen.getByRole('button', { name: 'Tambah Kopi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Tambah Kopi BUWP' }));
    await userEvent.click(screen.getByRole('button', { name: /Bayar/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Uang pas' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Selesaikan' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('BUWP: Stok tidak mencukupi.');
    expect(alert).toHaveTextContent('Sudah tersimpan: BTWP (BTWP-00009); jangan diulang.');
    expect(screen.getByTestId('cart-total')).toHaveTextContent('Rp5.000'); // hanya BUWP tersisa
    const cartRegion = screen.getByLabelText('Keranjang');
    expect(
      within(cartRegion).queryByRole('button', { name: 'Hapus Kopi' }),
    ).not.toBeInTheDocument(); // BTWP sudah tersimpan
    expect(within(cartRegion).getByRole('button', { name: 'Hapus Kopi BUWP' })).toBeInTheDocument();

    createSale.mockClear();
    createSale.mockResolvedValue({
      ok: true,
      sale: sale({ transaction_id: 't-b', receipt_no: 'BUWP-00002' }),
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Uang pas' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Selesaikan' }));
    await screen.findByText('Transaksi berhasil');
    expect(createSale).toHaveBeenCalledTimes(1); // BTWP tidak dikirim ulang
    expect(createSale.mock.calls[0]![0]).toMatchObject({ organizationId: ORG_B });
  });

  it('kas satu organisasi tertutup: produknya terkunci dan tidak dapat dijual, organisasi lain tetap bisa', async () => {
    currentSessionStatus.mockImplementation(async (id: string) => ({
      ok: true,
      status: id === ORG_B ? 'closed' : 'open',
      openedAt: null,
      salesSessionId: id === ORG_B ? null : 'ss1',
    }));
    renderWithAuth(<PosPage />, combinedValue());
    await screen.findByText('Kopi');
    expect(screen.getByRole('alert')).toHaveTextContent('Kas belum dibuka untuk: BUWP');
    expect(screen.getByRole('button', { name: 'Tambah Kopi BUWP' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tambah Kopi' })).toBeEnabled();
  });

  it('oversell dinilai per organisasi: izin pos.oversell BTWP tidak berlaku untuk BUWP', async () => {
    listAllSaleProducts.mockResolvedValue({
      ok: true,
      products: [
        { ...prod('k', ORG_A, 'Kopi', 7500.5), stock_qty: 0 },
        { ...prod('kb', ORG_B, 'Kopi BUWP', 5000), stock_qty: 0 },
      ],
    });
    renderWithAuth(<PosPage />, combinedValue());
    await screen.findByText('Kopi');
    expect(screen.getByRole('button', { name: 'Tambah Kopi' })).toBeEnabled(); // BTWP berizin oversell
    expect(screen.getByRole('button', { name: 'Tambah Kopi BUWP' })).toBeDisabled(); // BUWP tidak
  });

  it('berganti organisasi mereset keranjang, dialog bayar, dan struk; keranjang lama tidak pernah terkirim ke organisasi baru', async () => {
    function Harness() {
      const [org, setOrg] = useState<string | null>(ORG_A);
      return (
        <AuthContext.Provider
          value={authValue({ context: combinedCtx, selectedOrgId: org, setSelectedOrgId: setOrg })}
        >
          <button onClick={() => setOrg(ORG_B)}>ke BUWP</button>
          <button onClick={() => setOrg(null)}>ke Gabungan</button>
          <PosPage />
        </AuthContext.Provider>
      );
    }
    listSaleProducts.mockImplementation(async (id: string) => ({
      ok: true,
      products:
        id === ORG_A ? [prod('k', ORG_A, 'Kopi', 7500.5)] : [prod('kb', ORG_B, 'Kopi BUWP', 5000)],
    }));
    rtlRender(
      <MemoryRouter>
        <Harness />
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Tambah Kopi' }));
    await userEvent.click(screen.getByRole('button', { name: /Bayar/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('cart-total')).toHaveTextContent('Rp7.500,50');

    await userEvent.click(screen.getByRole('button', { name: 'ke BUWP' }));
    expect(await screen.findByRole('button', { name: 'Tambah Kopi BUWP' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); // dialog pembayaran tertutup
    expect(screen.getByTestId('cart-total')).toHaveTextContent('Rp0'); // keranjang kosong
    expect(screen.getByText('Ketuk produk untuk menambah.')).toBeInTheDocument();
    expect(createSale).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'ke Gabungan' }));
    await screen.findByText('Kopi BUWP');
    expect(screen.getByTestId('cart-total')).toHaveTextContent('Rp0');
  });

  it('struk dan kunci idempotensi tidak terbawa saat organisasi berganti', async () => {
    function Harness() {
      const [org, setOrg] = useState<string | null>(ORG_A);
      return (
        <AuthContext.Provider
          value={authValue({ context: combinedCtx, selectedOrgId: org, setSelectedOrgId: setOrg })}
        >
          <button onClick={() => setOrg(ORG_B)}>ke BUWP</button>
          <PosPage />
        </AuthContext.Provider>
      );
    }
    listSaleProducts.mockImplementation(async (id: string) => ({
      ok: true,
      products:
        id === ORG_A ? [prod('k', ORG_A, 'Kopi', 7500.5)] : [prod('kb', ORG_B, 'Kopi BUWP', 5000)],
    }));
    rtlRender(
      <MemoryRouter>
        <Harness />
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Tambah Kopi' }));
    await userEvent.click(screen.getByRole('button', { name: /Bayar/ }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Uang pas' }),
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Selesaikan' }),
    );
    await screen.findByText('Transaksi berhasil');
    await userEvent.click(screen.getByRole('button', { name: 'ke BUWP' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Tambah Kopi BUWP' }));
    await userEvent.click(screen.getByRole('button', { name: /Bayar/ }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Uang pas' }),
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Selesaikan' }),
    );
    await screen.findByText('Transaksi berhasil');
    const keys = createSale.mock.calls.map(
      (c) => (c[0] as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
    expect(createSale.mock.calls[1]![0]).toMatchObject({ organizationId: ORG_B });
  });
});
