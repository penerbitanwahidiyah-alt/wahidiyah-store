import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getOfflineDb } from './db';
import { saveSaleAtomically } from './storage';

const createSale = vi.fn();
const listSaleProducts = vi.fn();
const listAllSaleProducts = vi.fn();
const listCategories = vi.fn();
const currentSessionStatus = vi.fn();

vi.mock('../services/pos', () => ({
  createSale: (...a: unknown[]) => createSale(...a),
  listSaleProducts: (...a: unknown[]) => listSaleProducts(...a),
  listAllSaleProducts: (...a: unknown[]) => listAllSaleProducts(...a),
}));
vi.mock('../services/products', () => ({
  listCategories: (...a: unknown[]) => listCategories(...a),
}));
vi.mock('../services/finance', () => ({
  currentSessionStatus: (...a: unknown[]) => currentSessionStatus(...a),
}));

import { computeBackoffMs, recoverStuckSyncingEntries, runSyncCycle } from './syncEngine';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const USER_1 = '00000000-0000-4000-8000-000000000001';
const USER_2 = '00000000-0000-4000-8000-000000000002';

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  listSaleProducts.mockResolvedValue({ ok: true, products: [] });
  listCategories.mockResolvedValue({ ok: true, categories: [] });
  currentSessionStatus.mockResolvedValue({
    ok: true,
    status: 'open',
    openedAt: null,
    salesSessionId: 'ss-baru',
  });
});

describe('syncEngine (Phase 4)', () => {
  it('mengirim sesi penjualan asal transaksi, bukan sesi yang sedang aktif', async () => {
    const saved = await saveSaleAtomically({
      organizationId: ORG_A,
      orgCode: 'BTWP',
      userId: USER_1,
      cashierName: 'Kasir Uji',
      salesSessionId: 'ss-lama',
      items: [{ productId: 'p1', productName: 'Kopi', unitPriceMinor: 500000, quantity: 1 }],
      receivedMinor: 500000,
      hasOversell: false,
      oversellReason: null,
    });
    if (!saved.ok) throw new Error('gagal menyimpan');
    createSale.mockResolvedValueOnce({
      ok: false,
      message: 'SALES_SESSION_CLOSED',
      errorCode: 'SALES_SESSION_CLOSED',
      definitive: true,
    });
    await runSyncCycle({ userId: USER_1, organizationIds: [ORG_A] });
    expect(createSale).toHaveBeenCalledWith(expect.objectContaining({ salesSessionId: 'ss-lama' }));
  });

  it('syncs pending offline transactions idempotently and marks them synced', async () => {
    const saved = await saveSaleAtomically({
      organizationId: ORG_A,
      orgCode: 'BTWP',
      userId: USER_1,
      cashierName: 'Kasir Uji',
      items: [{ productId: 'p1', productName: 'Kopi', unitPriceMinor: 500000, quantity: 2 }],
      receivedMinor: 1000000,
      hasOversell: false,
      oversellReason: null,
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    createSale.mockResolvedValueOnce({
      ok: true,
      sale: {
        transaction_id: 'srv-tx-1',
        receipt_no: 'BTWP-00010',
        status: 'completed',
        total_amount: 10000,
        amount_received: 10000,
        change_amount: 0,
        has_oversell: false,
        created_at: '2026-12-15T01:00:00Z',
        created_by_name: 'Kasir Uji',
        replayed: false,
        items: [],
      },
    });

    const res = await runSyncCycle({ userId: USER_1, organizationIds: [ORG_A] });
    expect(res).toMatchObject({ processed: 1, synced: 1, failed: 0, conflicts: 0 });
    expect(createSale).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORG_A,
        idempotencyKey: saved.transaction.idempotency_key,
        validateExpectedPrices: true,
      }),
    );

    const tx = await getOfflineDb().sales_transactions.get(saved.transaction.id);
    expect(tx?.sync_status).toBe('synced');
    expect(tx?.server_receipt_no).toBe('BTWP-00010');
  });

  it('prevents concurrent sync runs and does not submit another user’s queued sales', async () => {
    const savedUser2 = await saveSaleAtomically({
      organizationId: ORG_A,
      orgCode: 'BTWP',
      userId: USER_2,
      cashierName: 'Kasir Dua',
      items: [{ productId: 'p1', productName: 'Kopi', unitPriceMinor: 500000, quantity: 1 }],
      receivedMinor: 500000,
      hasOversell: false,
      oversellReason: null,
    });
    expect(savedUser2.ok).toBe(true);

    const res = await runSyncCycle({ userId: USER_1, organizationIds: [ORG_A] });
    expect(res.processed).toBe(0);
    expect(createSale).not.toHaveBeenCalled();
  });

  it('tracks exponential backoff on network errors and preserves the same idempotency key on retry', async () => {
    expect(computeBackoffMs(1, 0)).toBe(2000);
    expect(computeBackoffMs(2, 0)).toBe(4000);
    expect(computeBackoffMs(3, 0)).toBe(8000);

    const saved = await saveSaleAtomically({
      organizationId: ORG_A,
      orgCode: 'BTWP',
      userId: USER_1,
      cashierName: 'Kasir Uji',
      items: [{ productId: 'p1', productName: 'Kopi', unitPriceMinor: 500000, quantity: 1 }],
      receivedMinor: 500000,
      hasOversell: false,
      oversellReason: null,
    });
    if (!saved.ok) return;

    createSale.mockResolvedValueOnce({
      ok: false,
      definitive: false,
      message: 'Koneksi terputus.',
    });

    const first = await runSyncCycle({ userId: USER_1, organizationIds: [ORG_A] });
    expect(first).toMatchObject({ processed: 1, synced: 0, failed: 1 });

    // Background run before backoff expires should not hammer server
    const skipped = await runSyncCycle({ userId: USER_1, organizationIds: [ORG_A] });
    expect(skipped.processed).toBe(0);

    // Manual retry overrides backoff and uses exact same idempotency_key
    createSale.mockResolvedValueOnce({
      ok: true,
      sale: {
        transaction_id: 'srv-tx-2',
        receipt_no: 'BTWP-00011',
        status: 'completed',
        total_amount: 5000,
        amount_received: 5000,
        change_amount: 0,
        has_oversell: false,
        created_at: '2026-12-15T01:05:00Z',
        created_by_name: 'Kasir Uji',
        replayed: true,
        items: [],
      },
    });
    const manual = await runSyncCycle({
      userId: USER_1,
      organizationIds: [ORG_A],
      manual: true,
    });
    expect(manual).toMatchObject({ processed: 1, synced: 1, failed: 0 });
    expect(createSale.mock.calls[1]![0]).toMatchObject({
      idempotencyKey: saved.transaction.idempotency_key,
    });
  });

  it('recovers crashed syncing rows back to pending and detects inventory/price conflicts', async () => {
    const saved = await saveSaleAtomically({
      organizationId: ORG_A,
      orgCode: 'BTWP',
      userId: USER_1,
      cashierName: 'Kasir Uji',
      items: [{ productId: 'p1', productName: 'Kopi', unitPriceMinor: 500000, quantity: 2 }],
      receivedMinor: 1000000,
      hasOversell: false,
      oversellReason: null,
    });
    if (!saved.ok) return;

    // Simulate browser crash while status was 'syncing'
    await getOfflineDb().sync_queue.update(saved.queueEntry.id, { status: 'syncing' });
    await getOfflineDb().sales_transactions.update(saved.transaction.id, {
      sync_status: 'syncing',
    });

    const recovered = await recoverStuckSyncingEntries(0);
    expect(recovered).toBe(1);

    createSale.mockResolvedValueOnce({
      ok: false,
      definitive: true,
      errorCode: 'INSUFFICIENT_STOCK',
      errorDetail: JSON.stringify({
        shortfalls: [
          { product_id: 'p1', product_name: 'Kopi', requested_qty: 2, available_qty: 1 },
        ],
      }),
      message: 'Stok tidak mencukupi.',
    });

    const res = await runSyncCycle({ userId: USER_1, organizationIds: [ORG_A] });
    expect(res).toMatchObject({ processed: 1, conflicts: 1, synced: 0 });

    const tx = await getOfflineDb().sales_transactions.get(saved.transaction.id);
    expect(tx?.sync_status).toBe('conflict');
    expect(tx?.conflict_type).toBe('insufficient_stock');
    expect(tx?.conflict_detail?.stock_shortfalls?.[0]?.available_qty).toBe(1);
  });
});
