import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, posCtx, renderWithAuth } from '../../test/helpers';

const createSale = vi.fn();
const listSaleProducts = vi.fn();
const listBundles = vi.fn();

vi.mock('../../services/pos', () => ({
  listSaleProducts: (...a: unknown[]) => listSaleProducts(...a),
  listAllSaleProducts: vi.fn(),
  createSale: (...a: unknown[]) => createSale(...a),
}));
vi.mock('../../services/bundles', () => ({
  listBundles: (...a: unknown[]) => listBundles(...a),
}));
vi.mock('../../services/products', () => ({
  listCategories: vi.fn(async () => ({ ok: true, categories: [] })),
  signedImageUrls: vi.fn(async () => ({})),
}));
vi.mock('../../services/finance', () => ({
  currentSessionStatus: vi.fn(async () => ({
    ok: true,
    status: 'open',
    openedAt: null,
    salesSessionId: 'ss1',
  })),
}));

import { PosPage } from './PosPage';

const product = (id: string, name: string, stock: number) => ({
  id,
  name,
  price: 15000,
  category_id: null,
  image_path: null,
  stock_qty: stock,
});

beforeEach(() => {
  vi.clearAllMocks();
  listSaleProducts.mockResolvedValue({
    ok: true,
    products: [product('nasi', 'Nasi Ayam', 2), product('teh', 'Es Teh', 9)],
  });
  listBundles.mockResolvedValue({
    ok: true,
    bundles: [
      {
        id: 'b1',
        organization_id: ORG_A,
        name: 'Paket Hemat A',
        sku: null,
        price: 20000,
        is_active: true,
        components: [
          { product_id: 'nasi', product_name: 'Nasi Ayam', quantity: 1 },
          { product_id: 'teh', product_name: 'Es Teh', quantity: 1 },
        ],
      },
    ],
  });
  createSale.mockResolvedValue({ ok: false, message: 'Uji.', definitive: true });
});

describe('PosPage paket bundling', () => {
  it('menambah paket sebagai satu baris dan mengirim bundle_id tanpa harga', async () => {
    renderWithAuth(<PosPage />, authValue({ context: posCtx, selectedOrgId: ORG_A }));
    await userEvent.click(await screen.findByRole('button', { name: 'Tambah Paket Hemat A' }));
    expect(screen.getByTestId('cart-total')).toHaveTextContent('Rp20.000');
    const cart = screen.getByLabelText('Keranjang');
    expect(within(cart).getByText(/Nasi Ayam ×1/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Bayar/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Uang pas' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Selesaikan' }));
    await within(dialog).findByRole('alert');

    const call = createSale.mock.calls[0]![0] as { items: Array<Record<string, unknown>> };
    expect(call.items).toHaveLength(1);
    expect(call.items[0]).toMatchObject({ bundle_id: 'b1', quantity: 1 });
    expect(call.items[0]).not.toHaveProperty('expected_unit_price');
  });
});
