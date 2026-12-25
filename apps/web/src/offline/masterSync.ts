import { toDecimalString } from '@wahidiyah/shared';
import { priceToMinor } from '../lib/price';
import { listBundles } from '../services/bundles';
import type { BundleRow } from '../services/bundles';
import { currentSessionStatus } from '../services/finance';
import { listAllSaleProducts, listSaleProducts } from '../services/pos';
import type { SaleProduct } from '../services/pos';
import { listCategories } from '../services/products';
import type { CategoryRow } from '../services/products';
import { getOfflineDb, isIndexedDbSupported } from './db';
import { getPendingQtyByProduct, setSyncMeta } from './storage';
import type { LocalCashSessionSnapshot, LocalCategory, LocalProduct } from './types';

function toPriceDecimal(value: number | string): string {
  return toDecimalString(priceToMinor(value));
}

export async function cacheProductsForOrgs(
  organizationIds: string[],
  products: SaleProduct[],
): Promise<void> {
  if (!isIndexedDbSupported() || organizationIds.length === 0) return;
  const db = getOfflineDb();
  const nowIso = new Date().toISOString();
  const orgSet = new Set(organizationIds);

  await db.transaction('rw', [db.products], async () => {
    const incomingIds = new Set(products.map((p) => p.id));
    const existingForOrgs = await db.products
      .where('organization_id')
      .anyOf(organizationIds)
      .toArray();

    // Mark products that are no longer active/returned in the active catalog snapshot as inactive locally.
    const toDeactivate: LocalProduct[] = [];
    for (const old of existingForOrgs) {
      if (orgSet.has(old.organization_id) && !incomingIds.has(old.id) && old.is_active) {
        toDeactivate.push({ ...old, is_active: false, synced_at: nowIso });
      }
    }

    const mapped: LocalProduct[] = products.map((p) => ({
      id: p.id,
      organization_id: p.organization_id ?? organizationIds[0]!,
      category_id: p.category_id,
      name: p.name,
      price: toPriceDecimal(p.price),
      image_path: p.image_path,
      is_active: true,
      stock_qty: p.stock_qty,
      low_stock_threshold: null,
      updated_at: p.updated_at ?? nowIso,
      synced_at: nowIso,
    }));

    if (toDeactivate.length > 0) await db.products.bulkPut(toDeactivate);
    if (mapped.length > 0) await db.products.bulkPut(mapped);
  });
}

/** Mengganti seluruh master paket organisasi tersebut (paket nonaktif ikut tersimpan sebagai nonaktif). */
export async function cacheBundlesForOrgs(
  organizationIds: string[],
  bundles: BundleRow[],
): Promise<void> {
  if (!isIndexedDbSupported() || organizationIds.length === 0) return;
  const db = getOfflineDb();
  const nowIso = new Date().toISOString();
  await db.transaction('rw', [db.bundles], async () => {
    await db.bundles.where('organization_id').anyOf(organizationIds).delete();
    await db.bundles.bulkPut(
      bundles.map((b) => ({
        id: b.id,
        organization_id: b.organization_id,
        name: b.name,
        sku: b.sku,
        price: toPriceDecimal(b.price),
        is_active: b.is_active,
        components: b.components,
        updated_at: b.updated_at ?? nowIso,
        synced_at: nowIso,
      })),
    );
  });
}

export async function loadLocalBundles(organizationIds: string[]): Promise<BundleRow[]> {
  if (!isIndexedDbSupported() || organizationIds.length === 0) return [];
  const rows = await getOfflineDb()
    .bundles.where('organization_id')
    .anyOf(organizationIds)
    .toArray();
  return rows.filter((b) => b.is_active).sort((a, b) => a.name.localeCompare(b.name));
}

export async function cacheCategoriesForOrg(
  organizationId: string,
  categories: CategoryRow[],
): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const db = getOfflineDb();
  const nowIso = new Date().toISOString();
  const rows: LocalCategory[] = categories.map((c) => ({
    id: c.id,
    organization_id: c.organization_id,
    name: c.name,
    is_active: c.is_active,
    updated_at: c.updated_at ?? nowIso,
    synced_at: nowIso,
  }));
  await db.transaction('rw', [db.categories], async () => {
    await db.categories.where('organization_id').equals(organizationId).delete();
    if (rows.length > 0) await db.categories.bulkPut(rows);
  });
}

export async function cacheSessionStatus(
  organizationId: string,
  status: 'open' | 'closed',
  openedAt: string | null,
  salesSessionId: string | null | undefined,
): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const db = getOfflineDb();
  const nowIso = new Date().toISOString();
  const value: LocalCashSessionSnapshot = {
    organization_id: organizationId,
    status,
    opened_at: openedAt,
    session_id: null,
    sales_session_id: salesSessionId,
    synced_at: nowIso,
  };
  await db.reference_data.put({
    key: `cash_session:${organizationId}`,
    value,
    updated_at: nowIso,
  });
}

export interface OfflineCatalogData {
  products: SaleProduct[];
  categories: CategoryRow[];
  sessionStatuses: Record<string, 'open' | 'closed' | null>;
  salesSessions: Record<string, string | null | undefined>;
  lastSyncedAt: string | null;
}

/**
 * Membaca snapshot produk, kategori, dan sesi kas terakhir dari IndexedDB, lalu menerapkan
 * selisih kuantitas dari transaksi lokal yang belum tersinkron (tanpa menimpa stok server).
 */
export async function loadLocalPosCatalog(organizationIds: string[]): Promise<OfflineCatalogData> {
  if (!isIndexedDbSupported() || organizationIds.length === 0) {
    return {
      products: [],
      categories: [],
      sessionStatuses: {},
      salesSessions: {},
      lastSyncedAt: null,
    };
  }
  const db = getOfflineDb();
  const [localProducts, localCategories, pendingByProduct] = await Promise.all([
    db.products.where('organization_id').anyOf(organizationIds).toArray(),
    db.categories.where('organization_id').anyOf(organizationIds).toArray(),
    getPendingQtyByProduct(organizationIds),
  ]);

  const sessionStatuses: Record<string, 'open' | 'closed' | null> = {};
  const salesSessions: Record<string, string | null | undefined> = {};
  let latestSynced: string | null = null;
  for (const orgId of organizationIds) {
    const ref = await db.reference_data.get(`cash_session:${orgId}`);
    if (ref && ref.key.startsWith('cash_session:')) {
      const snap = ref.value as LocalCashSessionSnapshot;
      sessionStatuses[orgId] = snap.status;
      salesSessions[orgId] = snap.sales_session_id;
      if (!latestSynced || snap.synced_at > latestSynced) latestSynced = snap.synced_at;
    } else {
      sessionStatuses[orgId] = null;
    }
  }

  for (const p of localProducts) {
    if (!latestSynced || p.synced_at > latestSynced) latestSynced = p.synced_at;
  }

  const products: SaleProduct[] = localProducts
    .filter((p) => p.is_active)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({
      id: p.id,
      organization_id: p.organization_id,
      name: p.name,
      price: p.price,
      category_id: p.category_id,
      image_path: p.image_path,
      stock_qty: p.stock_qty - (pendingByProduct[p.id] ?? 0),
      updated_at: p.updated_at,
    }));

  const categories: CategoryRow[] = localCategories
    .filter((c) => c.is_active)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({
      id: c.id,
      organization_id: c.organization_id,
      name: c.name,
      is_active: c.is_active,
      updated_at: c.updated_at,
    }));

  return { products, categories, sessionStatuses, salesSessions, lastSyncedAt: latestSynced };
}

export type MasterSyncResult =
  { ok: true; productCount: number; syncedAt: string } | { ok: false; message: string };

/** Menyinkronkan data master (produk, kategori, status sesi kas) dari Supabase ke IndexedDB. */
export async function syncMasterDataFromServer(
  organizationIds: string[],
): Promise<MasterSyncResult> {
  if (organizationIds.length === 0) {
    return { ok: true, productCount: 0, syncedAt: new Date().toISOString() };
  }

  const [prodRes, catResults, sessionResults] = await Promise.all([
    organizationIds.length > 1
      ? listAllSaleProducts(organizationIds)
      : listSaleProducts(organizationIds[0]!),
    Promise.all(organizationIds.map((id) => listCategories(id))),
    Promise.all(organizationIds.map((id) => currentSessionStatus(id))),
  ]);

  if (!prodRes.ok) {
    return { ok: false, message: prodRes.message };
  }

  const normalizedProducts = prodRes.products.map((p) => ({
    ...p,
    organization_id: p.organization_id ?? organizationIds[0]!,
  }));
  await cacheProductsForOrgs(organizationIds, normalizedProducts);

  // Gagal memuat paket tidak menghapus snapshot paket sebelumnya.
  const bundleRes = await listBundles(organizationIds);
  if (bundleRes.ok) await cacheBundlesForOrgs(organizationIds, bundleRes.bundles);

  for (let i = 0; i < organizationIds.length; i++) {
    const orgId = organizationIds[i]!;
    const cat = catResults[i];
    if (cat?.ok) await cacheCategoriesForOrg(orgId, cat.categories);
    const sess = sessionResults[i];
    if (sess?.ok) await cacheSessionStatus(orgId, sess.status, sess.openedAt, sess.salesSessionId);
  }

  const syncedAt = new Date().toISOString();
  await setSyncMeta('last_master_sync_at', syncedAt);
  return { ok: true, productCount: normalizedProducts.length, syncedAt };
}
