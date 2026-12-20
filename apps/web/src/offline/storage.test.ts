import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { getOfflineDb, resetOfflineDbForTests } from './db';
import {
  discardUnsyncedLocalSale,
  getPendingQtyByProduct,
  markSaleConflict,
  markSaleSynced,
  saveSaleAtomically,
} from './storage';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const USER_1 = '00000000-0000-4000-8000-000000000001';

afterEach(async () => {
  await resetOfflineDbForTests();
});

describe('offline storage (Phase 2)', () => {
  it('saves sale, items, payment record, and sync queue entry atomically in IndexedDB', async () => {
    const res = await saveSaleAtomically({
      organizationId: ORG_A,
      orgCode: 'BTWP',
      userId: USER_1,
      cashierName: 'Kasir Uji',
      items: [{ productId: 'p1', productName: 'Kopi', unitPriceMinor: 750050, quantity: 2 }],
      receivedMinor: 2000000,
      hasOversell: false,
      oversellReason: null,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const db = getOfflineDb();
    const tx = await db.sales_transactions.get(res.transaction.id);
    const items = await db.transaction_items
      .where('transaction_id')
      .equals(res.transaction.id)
      .toArray();
    const payments = await db.payment_records
      .where('transaction_id')
      .equals(res.transaction.id)
      .toArray();
    const queue = await db.sync_queue.where('transaction_id').equals(res.transaction.id).toArray();

    expect(tx).toBeDefined();
    expect(tx?.sync_status).toBe('pending');
    expect(tx?.idempotency_key).toBe(res.transaction.id);
    expect(tx?.total_minor).toBe(1500100);
    expect(tx?.change_minor).toBe(499900);
    expect(items).toHaveLength(1);
    expect(items[0]?.unit_price_decimal).toBe('7500.50');
    expect(payments).toHaveLength(1);
    expect(payments[0]?.amount_received_decimal).toBe('20000.00');
    expect(queue).toHaveLength(1);
    expect(queue[0]?.status).toBe('pending');
  });

  it('tracks pending quantity per product and clears it only after server confirmation', async () => {
    const res = await saveSaleAtomically({
      organizationId: ORG_A,
      orgCode: 'BTWP',
      userId: USER_1,
      cashierName: 'Kasir Uji',
      items: [{ productId: 'p1', productName: 'Kopi', unitPriceMinor: 500000, quantity: 3 }],
      receivedMinor: 1500000,
      hasOversell: false,
      oversellReason: null,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(await getPendingQtyByProduct([ORG_A])).toEqual({ p1: 3 });

    await markSaleConflict(
      res.queueEntry.id,
      res.transaction.id,
      'insufficient_stock',
      { code: 'INSUFFICIENT_STOCK', message: 'Stok habis', detected_at: new Date().toISOString() },
      1,
    );
    // Conflicted transactions still count toward pending local deductions until resolved or discarded.
    expect(await getPendingQtyByProduct([ORG_A])).toEqual({ p1: 3 });

    await markSaleSynced(res.queueEntry.id, res.transaction.id, {
      serverTransactionId: 'srv-1',
      serverReceiptNo: 'BTWP-00042',
    });
    expect(await getPendingQtyByProduct([ORG_A])).toEqual({});

    const db = getOfflineDb();
    const tx = await db.sales_transactions.get(res.transaction.id);
    expect(tx?.sync_status).toBe('synced');
    expect(tx?.server_receipt_no).toBe('BTWP-00042');
    // Confirmed sales cannot be discarded locally.
    expect(await discardUnsyncedLocalSale(res.transaction.id, 'test')).toBe(false);
  });
});
