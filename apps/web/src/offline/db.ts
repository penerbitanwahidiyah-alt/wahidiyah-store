import Dexie from 'dexie';
import type { EntityTable } from 'dexie';
import type {
  LocalBundle,
  LocalCategory,
  LocalPaymentRecord,
  LocalProduct,
  LocalSaleTransaction,
  LocalTransactionItem,
  ReferenceDataRecord,
  SyncLogEntry,
  SyncMetadataEntry,
  SyncQueueEntry,
} from './types';

export const OFFLINE_DB_NAME = 'wahidiyah_store_offline';

export class WahidiyahOfflineDB extends Dexie {
  products!: EntityTable<LocalProduct, 'id'>;
  categories!: EntityTable<LocalCategory, 'id'>;
  bundles!: EntityTable<LocalBundle, 'id'>;
  reference_data!: EntityTable<ReferenceDataRecord, 'key'>;
  sales_transactions!: EntityTable<LocalSaleTransaction, 'id'>;
  transaction_items!: EntityTable<LocalTransactionItem, 'id'>;
  payment_records!: EntityTable<LocalPaymentRecord, 'id'>;
  sync_queue!: EntityTable<SyncQueueEntry, 'id'>;
  sync_metadata!: EntityTable<SyncMetadataEntry, 'key'>;
  sync_logs!: EntityTable<SyncLogEntry, 'id'>;

  constructor(name = OFFLINE_DB_NAME) {
    super(name);
    this.version(1).stores({
      products:
        'id, organization_id, category_id, is_active, updated_at, [organization_id+is_active]',
      categories: 'id, organization_id, is_active, [organization_id+is_active]',
      reference_data: 'key',
      sales_transactions:
        'id, idempotency_key, organization_id, user_id, sync_status, client_created_at, [organization_id+sync_status], [user_id+sync_status]',
      transaction_items: 'id, transaction_id, organization_id, product_id',
      payment_records: 'id, transaction_id, organization_id, client_created_at',
      sync_queue:
        'id, transaction_id, organization_id, user_id, status, next_retry_at, created_at, [status+next_retry_at]',
      sync_metadata: 'key',
      sync_logs: '++id, created_at, level, transaction_id',
    });
    // v2: master paket bundling. Tabel lama tidak berubah, antrean transaksi tetap utuh.
    this.version(2).stores({
      bundles: 'id, organization_id',
    });
  }
}

let dbInstance: WahidiyahOfflineDB | null = null;

export function isIndexedDbSupported(): boolean {
  return typeof indexedDB !== 'undefined';
}

export function getOfflineDb(): WahidiyahOfflineDB {
  if (!dbInstance) {
    dbInstance = new WahidiyahOfflineDB();
  }
  return dbInstance;
}

export async function resetOfflineDbForTests(): Promise<void> {
  if (!dbInstance) return;
  try {
    await dbInstance.transaction('rw', dbInstance.tables, async () => {
      await Promise.all(dbInstance!.tables.map((t) => t.clear()));
    });
  } catch {
    dbInstance.close();
    await dbInstance.delete().catch(() => undefined);
    dbInstance = null;
  }
}

let memoryDeviceId: string | null = null;

/** Returns a stable non-secret device UUID stored locally in IndexedDB. */
export async function getOrCreateDeviceId(): Promise<string> {
  if (!isIndexedDbSupported()) {
    if (!memoryDeviceId) memoryDeviceId = crypto.randomUUID();
    return memoryDeviceId;
  }
  const db = getOfflineDb();
  try {
    const existing = await db.reference_data.get('device_id');
    if (existing && existing.key === 'device_id' && existing.value.device_id) {
      return existing.value.device_id;
    }
    const deviceId = crypto.randomUUID();
    await db.reference_data.put({
      key: 'device_id',
      value: { device_id: deviceId },
      updated_at: new Date().toISOString(),
    });
    return deviceId;
  } catch {
    if (!memoryDeviceId) memoryDeviceId = crypto.randomUUID();
    return memoryDeviceId;
  }
}
