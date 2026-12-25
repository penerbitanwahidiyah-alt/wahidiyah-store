import type { MinorUnits } from '@wahidiyah/shared';
import { toDecimalString } from '@wahidiyah/shared';
import { getOfflineDb, getOrCreateDeviceId, isIndexedDbSupported } from './db';
import type {
  ConflictDetail,
  ConflictType,
  LocalLineComponent,
  LocalPaymentRecord,
  LocalSaleTransaction,
  LocalTransactionItem,
  StorageHealth,
  SyncLogEntry,
  SyncQueueEntry,
} from './types';

const LOW_SPACE_THRESHOLD = 0.85;
const FULL_SPACE_THRESHOLD = 0.97;
const MAX_SYNC_LOGS = 120;
const SYNCED_QUEUE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; inner?: { name?: string } };
  const name = e.name ?? e.inner?.name ?? '';
  const msg = e.message ?? '';
  return (
    name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(msg)
  );
}

export async function getStorageHealth(): Promise<StorageHealth> {
  if (!isIndexedDbSupported()) {
    return {
      available: false,
      usageBytes: null,
      quotaBytes: null,
      percentUsed: null,
      isLowSpace: false,
      isFull: true,
      persisted: null,
    };
  }
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let percentUsed: number | null = null;
  let persisted: boolean | null = null;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usageBytes = typeof est.usage === 'number' ? est.usage : null;
      quotaBytes = typeof est.quota === 'number' && est.quota > 0 ? est.quota : null;
      if (usageBytes !== null && quotaBytes !== null) {
        percentUsed = Math.min(1, usageBytes / quotaBytes);
      }
    }
    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    // Some restricted contexts reject storage.estimate(); IndexedDB itself may still work.
  }

  return {
    available: true,
    usageBytes,
    quotaBytes,
    percentUsed,
    isLowSpace: percentUsed !== null && percentUsed >= LOW_SPACE_THRESHOLD,
    isFull: percentUsed !== null && percentUsed >= FULL_SPACE_THRESHOLD,
    persisted,
  };
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Best-effort only.
  }
  return false;
}

export interface CreateLocalSaleInput {
  transactionId?: string;
  idempotencyKey?: string;
  organizationId: string;
  orgCode: string;
  userId: string;
  cashierName: string | null;
  salesSessionId?: string | null;
  items: Array<{
    productId: string;
    productName: string;
    unitPriceMinor: MinorUnits;
    quantity: number;
    kind?: 'product' | 'bundle';
    components?: LocalLineComponent[];
  }>;
  receivedMinor: MinorUnits;
  oversellReason: string | null;
  hasOversell: boolean;
}

export type SaveSaleResult =
  | {
      ok: true;
      transaction: LocalSaleTransaction;
      items: LocalTransactionItem[];
      queueEntry: SyncQueueEntry;
    }
  | {
      ok: false;
      code: 'STORAGE_FULL' | 'STORAGE_UNAVAILABLE' | 'VALIDATION_ERROR';
      message: string;
    };

function makeLocalReceiptNo(orgCode: string, transactionId: string, nowIso: string): string {
  const hhmmss = nowIso.slice(11, 19).replace(/:/g, '');
  const suffix = transactionId.replace(/-/g, '').slice(0, 4).toUpperCase();
  return `LOKAL-${orgCode}-${hhmmss}-${suffix}`;
}

/**
 * Saves a POS sale, its line items, payment record, and sync queue entry atomically in IndexedDB.
 * Never deletes local data until server confirmation.
 */
export async function saveSaleAtomically(input: CreateLocalSaleInput): Promise<SaveSaleResult> {
  if (!isIndexedDbSupported()) {
    return {
      ok: false,
      code: 'STORAGE_UNAVAILABLE',
      message:
        'Penyimpanan lokal browser (IndexedDB) tidak tersedia. Transaksi tidak dapat disimpan.',
    };
  }
  if (input.items.length === 0) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'Keranjang kosong.' };
  }

  const health = await getStorageHealth();
  if (health.isFull) {
    return {
      ok: false,
      code: 'STORAGE_FULL',
      message:
        'Penyimpanan lokal penuh. Kosongkan ruang browser atau sinkronkan transaksi tertunda.',
    };
  }

  const db = getOfflineDb();
  const deviceId = await getOrCreateDeviceId();
  const nowIso = new Date().toISOString();
  const transactionId = input.transactionId ?? crypto.randomUUID();
  const idempotencyKey = input.idempotencyKey ?? transactionId;

  const lineItems: LocalTransactionItem[] = input.items.map((item) => {
    const subtotalMinor = item.unitPriceMinor * item.quantity;
    return {
      id: `${transactionId}:${item.productId}`,
      transaction_id: transactionId,
      organization_id: input.organizationId,
      product_id: item.productId,
      ...(item.kind === 'bundle' ? { kind: 'bundle' as const, components: item.components } : {}),
      product_name: item.productName,
      unit_price_minor: item.unitPriceMinor,
      unit_price_decimal: toDecimalString(item.unitPriceMinor),
      quantity: item.quantity,
      subtotal_minor: subtotalMinor,
    };
  });

  const totalMinor = lineItems.reduce((sum, l) => sum + l.subtotal_minor, 0);
  const changeMinor = input.receivedMinor - totalMinor;
  if (totalMinor <= 0 || changeMinor < 0) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'Nominal pembayaran tidak valid.' };
  }

  const localReceiptNo = makeLocalReceiptNo(input.orgCode, transactionId, nowIso);

  const saleTx: LocalSaleTransaction = {
    id: transactionId,
    idempotency_key: idempotencyKey,
    local_receipt_no: localReceiptNo,
    server_transaction_id: null,
    server_receipt_no: null,
    organization_id: input.organizationId,
    org_code: input.orgCode,
    user_id: input.userId,
    cashier_name: input.cashierName,
    sales_session_id: input.salesSessionId ?? null,
    total_minor: totalMinor,
    received_minor: input.receivedMinor,
    change_minor: changeMinor,
    has_oversell: input.hasOversell,
    oversell_reason: input.hasOversell ? input.oversellReason : null,
    sync_status: 'pending',
    client_created_at: nowIso,
    synced_at: null,
    device_id: deviceId,
    conflict_type: null,
    conflict_detail: null,
    last_error: null,
  };

  const payment: LocalPaymentRecord = {
    id: crypto.randomUUID(),
    transaction_id: transactionId,
    organization_id: input.organizationId,
    method: 'cash',
    total_minor: totalMinor,
    amount_received_minor: input.receivedMinor,
    change_minor: changeMinor,
    amount_received_decimal: toDecimalString(input.receivedMinor),
    client_created_at: nowIso,
  };

  const queueEntry: SyncQueueEntry = {
    id: crypto.randomUUID(),
    entity_type: 'sale',
    transaction_id: transactionId,
    idempotency_key: idempotencyKey,
    organization_id: input.organizationId,
    user_id: input.userId,
    status: 'pending',
    attempts: 0,
    next_retry_at: Date.now(),
    last_attempt_at: null,
    last_error: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  try {
    await db.transaction(
      'rw',
      [db.sales_transactions, db.transaction_items, db.payment_records, db.sync_queue],
      async () => {
        await db.sales_transactions.add(saleTx);
        await db.transaction_items.bulkAdd(lineItems);
        await db.payment_records.add(payment);
        await db.sync_queue.add(queueEntry);
      },
    );
    return { ok: true, transaction: saleTx, items: lineItems, queueEntry };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      return {
        ok: false,
        code: 'STORAGE_FULL',
        message:
          'Penyimpanan lokal penuh saat menyimpan transaksi. Bebaskan ruang browser terlebih dahulu.',
      };
    }
    return {
      ok: false,
      code: 'STORAGE_UNAVAILABLE',
      message: 'Gagal menyimpan transaksi ke penyimpanan lokal.',
    };
  }
}

export async function markSaleSyncing(queueId: string, transactionId: string): Promise<void> {
  const db = getOfflineDb();
  const nowIso = new Date().toISOString();
  await db.transaction('rw', [db.sales_transactions, db.sync_queue], async () => {
    await db.sales_transactions.update(transactionId, {
      sync_status: 'syncing',
      last_error: null,
    });
    await db.sync_queue.update(queueId, {
      status: 'syncing',
      last_attempt_at: nowIso,
      updated_at: nowIso,
    });
  });
}

export async function markSaleSynced(
  queueId: string,
  transactionId: string,
  serverResult: { serverTransactionId: string; serverReceiptNo: string; syncedAt?: string },
): Promise<void> {
  const db = getOfflineDb();
  const syncedAt = serverResult.syncedAt ?? new Date().toISOString();
  await db.transaction('rw', [db.sales_transactions, db.sync_queue], async () => {
    await db.sales_transactions.update(transactionId, {
      sync_status: 'synced',
      server_transaction_id: serverResult.serverTransactionId,
      server_receipt_no: serverResult.serverReceiptNo,
      synced_at: syncedAt,
      conflict_type: null,
      conflict_detail: null,
      last_error: null,
    });
    await db.sync_queue.update(queueId, {
      status: 'synced',
      last_error: null,
      updated_at: syncedAt,
    });

    // Prune only old already-synced queue items; never remove unsynced or recent records.
    const cutoffIso = new Date(Date.now() - SYNCED_QUEUE_RETENTION_MS).toISOString();
    const oldSynced = await db.sync_queue
      .where('status')
      .equals('synced')
      .filter((entry) => entry.updated_at < cutoffIso)
      .primaryKeys();
    if (oldSynced.length > 0) {
      await db.sync_queue.bulkDelete(oldSynced);
    }
  });
}

export async function markSaleFailed(
  queueId: string,
  transactionId: string,
  errorMessage: string,
  nextRetryAt: number,
  attempts: number,
  status: 'failed' | 'auth_required' = 'failed',
): Promise<void> {
  const db = getOfflineDb();
  const nowIso = new Date().toISOString();
  await db.transaction('rw', [db.sales_transactions, db.sync_queue], async () => {
    await db.sales_transactions.update(transactionId, {
      sync_status: status,
      last_error: errorMessage,
    });
    await db.sync_queue.update(queueId, {
      status,
      attempts,
      next_retry_at: nextRetryAt,
      last_attempt_at: nowIso,
      last_error: errorMessage,
      updated_at: nowIso,
    });
  });
}

export async function markSaleConflict(
  queueId: string,
  transactionId: string,
  conflictType: ConflictType,
  detail: ConflictDetail,
  attempts: number,
): Promise<void> {
  const db = getOfflineDb();
  const nowIso = new Date().toISOString();
  await db.transaction('rw', [db.sales_transactions, db.sync_queue], async () => {
    await db.sales_transactions.update(transactionId, {
      sync_status: 'conflict',
      conflict_type: conflictType,
      conflict_detail: detail,
      last_error: detail.message,
    });
    await db.sync_queue.update(queueId, {
      status: 'conflict',
      attempts,
      last_attempt_at: nowIso,
      last_error: detail.message,
      updated_at: nowIso,
    });
  });
}

/**
 * Re-queues a conflicted or failed transaction after the cashier/manager applies a resolution
 * (e.g. adding an oversell reason, acknowledging updated server price, or retrying after stock restock).
 * Always preserves the original idempotency_key.
 */
export async function requeueTransactionWithPatch(
  transactionId: string,
  patch: Partial<
    Pick<LocalSaleTransaction, 'has_oversell' | 'oversell_reason' | 'total_minor' | 'change_minor'>
  >,
  itemPatches?: Array<{
    product_id: string;
    unit_price_minor: MinorUnits;
    unit_price_decimal: string;
    subtotal_minor: MinorUnits;
  }>,
): Promise<void> {
  const db = getOfflineDb();
  const nowIso = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.sales_transactions, db.transaction_items, db.sync_queue],
    async () => {
      await db.sales_transactions.update(transactionId, {
        ...patch,
        sync_status: 'pending',
        conflict_type: null,
        conflict_detail: null,
        last_error: null,
      });
      if (itemPatches && itemPatches.length > 0) {
        for (const itemPatch of itemPatches) {
          await db.transaction_items.update(`${transactionId}:${itemPatch.product_id}`, {
            unit_price_minor: itemPatch.unit_price_minor,
            unit_price_decimal: itemPatch.unit_price_decimal,
            subtotal_minor: itemPatch.subtotal_minor,
          });
        }
      }
      const queueRows = await db.sync_queue.where('transaction_id').equals(transactionId).toArray();
      for (const q of queueRows) {
        await db.sync_queue.update(q.id, {
          status: 'pending',
          next_retry_at: Date.now(),
          last_error: null,
          updated_at: nowIso,
        });
      }
    },
  );
}

/**
 * Cancels an unsynced local transaction that cannot be synced (e.g. product permanently deactivated).
 * Only allowed when the transaction has NOT been confirmed by the server.
 */
export async function discardUnsyncedLocalSale(
  transactionId: string,
  reason: string,
): Promise<boolean> {
  const db = getOfflineDb();
  const tx = await db.sales_transactions.get(transactionId);
  if (!tx || tx.sync_status === 'synced') return false;

  await db.transaction(
    'rw',
    [db.sales_transactions, db.transaction_items, db.payment_records, db.sync_queue, db.sync_logs],
    async () => {
      await db.sales_transactions.delete(transactionId);
      await db.transaction_items.where('transaction_id').equals(transactionId).delete();
      await db.payment_records.where('transaction_id').equals(transactionId).delete();
      await db.sync_queue.where('transaction_id').equals(transactionId).delete();
      await db.sync_logs.add({
        created_at: new Date().toISOString(),
        level: 'warn',
        transaction_id: transactionId,
        local_receipt_no: tx.local_receipt_no,
        code: 'LOCAL_DISCARDED',
        message: `Antrean lokal dibatalkan: ${reason}`,
      });
    },
  );
  return true;
}

/**
 * Returns total quantity per product across all unsynced local sales for an organization.
 * Used to compute effective local available stock (`server_stock_qty - pending_qty`) without
 * mutating the server stock snapshot.
 */
export async function getPendingQtyByProduct(
  organizationIds: string[],
): Promise<Record<string, number>> {
  if (!isIndexedDbSupported() || organizationIds.length === 0) return {};
  const db = getOfflineDb();
  const orgSet = new Set(organizationIds);
  const unsyncedStatuses = new Set(['pending', 'syncing', 'failed', 'conflict', 'auth_required']);
  const txs = await db.sales_transactions
    .filter((t) => orgSet.has(t.organization_id) && unsyncedStatuses.has(t.sync_status))
    .toArray();
  if (txs.length === 0) return {};

  const txIds = txs.map((t) => t.id);
  const items = await db.transaction_items.where('transaction_id').anyOf(txIds).toArray();
  const result: Record<string, number> = {};
  for (const item of items) {
    // Paket memakai stok komponennya, bukan "stok paket".
    const usage =
      item.kind === 'bundle'
        ? (item.components ?? []).map((c) => [c.product_id, c.quantity_per_bundle] as const)
        : [[item.product_id, 1] as const];
    for (const [productId, perUnit] of usage) {
      result[productId] = (result[productId] ?? 0) + perUnit * item.quantity;
    }
  }
  return result;
}

export async function appendSyncLog(entry: Omit<SyncLogEntry, 'id' | 'created_at'>): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const db = getOfflineDb();
  try {
    await db.transaction('rw', [db.sync_logs], async () => {
      await db.sync_logs.add({
        ...entry,
        created_at: new Date().toISOString(),
      });
      const count = await db.sync_logs.count();
      if (count > MAX_SYNC_LOGS) {
        const oldest = await db.sync_logs
          .orderBy('id')
          .limit(count - MAX_SYNC_LOGS)
          .primaryKeys();
        await db.sync_logs.bulkDelete(oldest);
      }
    });
  } catch {
    // Logging must never crash sync.
  }
}

export async function listSyncLogs(limit = 50): Promise<SyncLogEntry[]> {
  if (!isIndexedDbSupported()) return [];
  const db = getOfflineDb();
  return db.sync_logs.orderBy('id').reverse().limit(limit).toArray();
}

export async function setSyncMeta(key: string, value: unknown): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const db = getOfflineDb();
  await db.sync_metadata.put({ key, value, updated_at: new Date().toISOString() });
}

export async function getSyncMeta<T>(key: string): Promise<T | null> {
  if (!isIndexedDbSupported()) return null;
  const db = getOfflineDb();
  const row = await db.sync_metadata.get(key);
  return row ? (row.value as T) : null;
}
