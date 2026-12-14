import { getOfflineDb, isIndexedDbSupported } from './db';
import type { LocalSaleTransaction, LocalTransactionItem, SyncQueueEntry } from './types';

export interface LocalSaleWithItems {
  transaction: LocalSaleTransaction;
  items: LocalTransactionItem[];
}

export async function listLocalTransactions(
  organizationId: string,
  includeSynced = true,
): Promise<LocalSaleTransaction[]> {
  if (!isIndexedDbSupported()) return [];
  const db = getOfflineDb();
  const rows = await db.sales_transactions
    .where('organization_id')
    .equals(organizationId)
    .toArray();
  const filtered = includeSynced ? rows : rows.filter((r) => r.sync_status !== 'synced');
  return filtered.sort((a, b) => b.client_created_at.localeCompare(a.client_created_at));
}

export async function listPendingOrConflictSales(
  organizationId?: string,
): Promise<LocalSaleWithItems[]> {
  if (!isIndexedDbSupported()) return [];
  const db = getOfflineDb();
  const rows = organizationId
    ? await db.sales_transactions.where('organization_id').equals(organizationId).toArray()
    : await db.sales_transactions.toArray();

  const active = rows
    .filter((r) => r.sync_status !== 'synced')
    .sort((a, b) => a.client_created_at.localeCompare(b.client_created_at));

  if (active.length === 0) return [];
  const items = await db.transaction_items
    .where('transaction_id')
    .anyOf(active.map((t) => t.id))
    .toArray();

  const byTx = new Map<string, LocalTransactionItem[]>();
  for (const item of items) {
    const arr = byTx.get(item.transaction_id) ?? [];
    arr.push(item);
    byTx.set(item.transaction_id, arr);
  }

  return active.map((tx) => ({
    transaction: tx,
    items: (byTx.get(tx.id) ?? []).sort((a, b) => a.product_name.localeCompare(b.product_name)),
  }));
}

export async function getLocalTransactionById(id: string): Promise<LocalSaleWithItems | null> {
  if (!isIndexedDbSupported()) return null;
  const db = getOfflineDb();
  const tx = await db.sales_transactions.get(id);
  if (!tx) return null;
  const items = await db.transaction_items.where('transaction_id').equals(id).toArray();
  return {
    transaction: tx,
    items: items.sort((a, b) => a.product_name.localeCompare(b.product_name)),
  };
}

export async function getSyncQueueSummary(userId?: string): Promise<{
  pending: number;
  syncing: number;
  failed: number;
  conflict: number;
  authRequired: number;
  totalUnsynced: number;
}> {
  if (!isIndexedDbSupported()) {
    return { pending: 0, syncing: 0, failed: 0, conflict: 0, authRequired: 0, totalUnsynced: 0 };
  }
  const db = getOfflineDb();
  const rows: SyncQueueEntry[] = userId
    ? await db.sync_queue.where('user_id').equals(userId).toArray()
    : await db.sync_queue.toArray();

  let pending = 0;
  let syncing = 0;
  let failed = 0;
  let conflict = 0;
  let authRequired = 0;

  for (const r of rows) {
    if (r.status === 'pending') pending++;
    else if (r.status === 'syncing') syncing++;
    else if (r.status === 'failed') failed++;
    else if (r.status === 'conflict') conflict++;
    else if (r.status === 'auth_required') authRequired++;
  }

  return {
    pending,
    syncing,
    failed,
    conflict,
    authRequired,
    totalUnsynced: pending + syncing + failed + conflict + authRequired,
  };
}
