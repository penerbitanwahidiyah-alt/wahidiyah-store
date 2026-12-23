import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORG_A, authValue, managerCtx, posCtx, renderWithAuth } from '../../test/helpers';

const listBundles = vi.fn();
const saveBundle = vi.fn();
const listProducts = vi.fn();

vi.mock('../../services/bundles', () => ({
  listBundles: (...a: unknown[]) => listBundles(...a),
  saveBundle: (...a: unknown[]) => saveBundle(...a),
  setBundleActive: vi.fn(),
}));
vi.mock('../../services/products', () => ({
  listProducts: (...a: unknown[]) => listProducts(...a),
}));

import { BundlesPage } from './BundlesPage';

const product = (id: string, name: string, stock: number) => ({
  id,
  name,
  stock_qty: stock,
  is_active: true,
});
const render = (ctx = managerCtx) =>
  renderWithAuth(<BundlesPage />, authValue({ context: ctx, selectedOrgId: ORG_A }));

beforeEach(() => {
  vi.clearAllMocks();
  listProducts.mockResolvedValue({
    ok: true,
    products: [product('nasi', 'Nasi Ayam', 2), product('teh', 'Es Teh', 9)],
  });
  listBundles.mockResolvedValue({ ok: true, bundles: [] });
  saveBundle.mockResolvedValue({ ok: true });
});

describe('BundlesPage', () => {
  it('tanpa product.manage tidak ada tombol tambah', async () => {
    render(posCtx);
    await screen.findByText('Belum ada paket bundling.');
    expect(screen.queryByRole('button', { name: /Paket baru/ })).not.toBeInTheDocument();
  });

  it('memvalidasi lalu menyimpan paket dengan harga desimal', async () => {
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Paket baru/ }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Nama paket wajib diisi');
    expect(saveBundle).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText('Nama paket'), 'Paket Hemat A');
    await userEvent.type(within(dialog).getByLabelText('Harga paket'), '20000');
    await userEvent.selectOptions(within(dialog).getByLabelText('Produk 1'), 'nasi');
    await userEvent.selectOptions(within(dialog).getByLabelText('Produk 2'), 'teh');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
    expect(saveBundle).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORG_A,
        price: '20000.00',
        components: [
          { product_id: 'nasi', quantity: 1 },
          { product_id: 'teh', quantity: 1 },
        ],
      }),
    );
  });
});
