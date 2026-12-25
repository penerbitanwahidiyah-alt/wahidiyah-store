import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getOfflineDb } from './db';
import { cacheBundlesForOrgs, loadLocalBundles } from './masterSync';
import { localBundles } from './saleLines';
import { getPendingQtyByProduct, saveSaleAtomically } from './storage';

const createSale = vi.fn();

vi.mock('../services/pos', () => ({
  createSale: (...a: unknown[]) => createSale(...a),
  listSaleProducts: vi.fn(async () => ({ ok: true, products: [] })),
  listAllSaleProducts: vi.fn(async () => ({ ok: true, products: [] })),
}));
vi.mock('../services/products', () => ({
  listCategories: vi.fn(async () => ({ ok: true, categories: [] })),
}));
vi.mock('../services/finance', () => ({
  currentSessionStatus: vi.fn(async () => ({
    ok: true,
    status: 'open',
    openedAt: null,
    salesSessionId: 'ss1',
  })),
}));
vi.mock('../services/bundles', () => ({
  listBundles: vi.fn(async () => ({ ok: false, message: 'tidak tersedia' })),
}));

import { runSyncCycle } from './syncEngine';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const USER_1 = '00000000-0000-4000-8000-000000000001';

const savePackageSale = () =>
  saveSaleAtomically({
    organizationId: ORG_A,
    orgCode: 'BTWP',
    userId: USER_1,
    cashierName: 'Kasir Uji',
    items: [
      {
        productId: 'b1',
        productName: 'Paket Hemat A',
        kind: 'bundle',
        components: [
          { product_id: 'nasi', product_name: 'Nasi Ayam', quantity_per_bundle: 1 },
          { product_id: 'teh', product_name: 'Es Teh', quantity_per_bundle: 2 },
        ],
        unitPriceMinor: 2000000,
        quantity: 3,
      },
    ],
    receivedMinor: 6000000,
    hasOversell: false,
    oversellReason: null,
  });

const okSale = {
  ok: true,
  sale: {
    transaction_id: 'srv-1',
    receipt_no: 'BTWP-00011',
    status: 'completed',
    total_amount: 60000,
    amount_received: 60000,
    change_amount: 0,
    has_oversell: false,
    created_at: '2026-12-23T01:00:00Z',
    created_by_name: 'Kasir Uji',
    replayed: false,
    items: [],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

describe('paket bundling offline', () => {
  it('master paket tersimpan lokal; paket nonaktif tidak ditawarkan', async () => {
    const row = {
      id: 'b1',
      organization_id: ORG_A,
      name: 'Paket Hemat A',
      sku: null,
      price: 20000,
      is_active: true,
      components: [{ product_id: 'nasi', product_name: 'Nasi Ayam', quantity: 1 }],
    };
    await cacheBundlesForOrgs([ORG_A], [row, { ...row, id: 'b2', name: 'Lama', is_active: false }]);
    const loaded = await loadLocalBundles([ORG_A]);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({ id: 'b1', price: '20000.00' });
  });

  it('menyimpan snapshot komposisi dan mengurangi stok lokal komponen', async () => {
    const saved = await savePackageSale();
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(await getPendingQtyByProduct([ORG_A])).toEqual({ nasi: 3, teh: 6 });

    // Dibaca ulang dari IndexedDB (seperti setelah aplikasi dibuka lagi).
    const items = await getOfflineDb()
      .transaction_items.where('transaction_id')
      .equals(saved.transaction.id)
      .toArray();
    expect(localBundles(items)).toMatchObject([
      {
        bundle_name: 'Paket Hemat A',
        quantity: 3,
        subtotal: '60000.00',
        components: [
          { product_name: 'Nasi Ayam', total_quantity: 3 },
          { product_name: 'Es Teh', total_quantity: 6 },
        ],
      },
    ]);
  });

  it('percobaan ulang memakai kunci idempotency dan isi yang sama', async () => {
    const saved = await savePackageSale();
    if (!saved.ok) throw new Error('gagal menyimpan');
    createSale.mockResolvedValueOnce({ ok: false, message: 'jaringan putus', definitive: false });
    await runSyncCycle({ userId: USER_1, organizationIds: [ORG_A] });
    createSale.mockResolvedValueOnce(okSale);
    await runSyncCycle({ userId: USER_1, organizationIds: [ORG_A], manual: true });

    expect(createSale).toHaveBeenCalledTimes(2);
    const first = createSale.mock.calls[0]![0] as { idempotencyKey: string; items: unknown };
    const second = createSale.mock.calls[1]![0] as { idempotencyKey: string; items: unknown };
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(second.items).toEqual(first.items);
    expect(second.items).toEqual([
      {
        bundle_id: 'b1',
        quantity: 3,
        expected_unit_price: '20000.00',
        expected_components: [
          { product_id: 'nasi', quantity: 1 },
          { product_id: 'teh', quantity: 2 },
        ],
      },
    ]);
    const tx = await getOfflineDb().sales_transactions.get(saved.transaction.id);
    expect(tx?.sync_status).toBe('synced');
    expect(await getPendingQtyByProduct([ORG_A])).toEqual({});
  });

  for (const [errorCode, type] of [
    ['PRICE_CONFLICT', 'price_changed'],
    ['BUNDLE_CHANGED', 'bundle_changed'],
    ['BUNDLE_INACTIVE', 'bundle_inactive'],
    ['INSUFFICIENT_STOCK', 'insufficient_stock'],
    ['SESSION_CLOSED', 'session_closed'],
    ['SALES_SESSION_CLOSED', 'sales_session_closed'],
    ['SALES_SESSION_REQUIRED', 'sales_session_missing'],
    ['FORBIDDEN', 'forbidden'],
  ] as const) {
    it(`konflik ${errorCode}: transaksi lokal dipertahankan utuh`, async () => {
      const saved = await savePackageSale();
      if (!saved.ok) throw new Error('gagal menyimpan');
      createSale.mockResolvedValueOnce({
        ok: false,
        message: errorCode,
        errorCode,
        definitive: true,
      });
      await runSyncCycle({ userId: USER_1, organizationIds: [ORG_A] });

      const db = getOfflineDb();
      const tx = await db.sales_transactions.get(saved.transaction.id);
      expect(tx?.sync_status).toBe('conflict');
      expect(tx?.conflict_type).toBe(type);
      expect(tx?.total_minor).toBe(6000000);
      const items = await db.transaction_items
        .where('transaction_id')
        .equals(saved.transaction.id)
        .toArray();
      expect(items[0]?.components).toHaveLength(2);
      expect(await getPendingQtyByProduct([ORG_A])).toEqual({ nasi: 3, teh: 6 });
    });
  }
});
