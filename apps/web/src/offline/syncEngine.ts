import { createSale } from '../services/pos';
import { getOfflineDb, isIndexedDbSupported } from './db';
import { syncMasterDataFromServer } from './masterSync';
import { getSyncQueueSummary } from './posStore';
import { toSaleItem } from './saleLines';
import {
  appendSyncLog,
  getStorageHealth,
  getSyncMeta,
  listSyncLogs,
  markSaleConflict,
  markSaleFailed,
  markSaleSynced,
  markSaleSyncing,
  requestPersistentStorage,
  setSyncMeta,
} from './storage';
import type {
  ConflictDetail,
  ConflictType,
  PriceConflictItem,
  StockConflictItem,
  StorageHealth,
  SyncLogEntry,
  SyncQueueEntry,
} from './types';

const PERIODIC_SYNC_MS = 30_000;
const MASTER_REFRESH_INTERVAL_MS = 5 * 60_000;
const LOCK_TTL_MS = 45_000;
const STALE_SYNCING_MS = LOCK_TTL_MS * 2;
const BASE_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 300_000;

export type SyncPhase = 'idle' | 'syncing' | 'error' | 'conflict';

export interface SyncEngineState {
  isOnline: boolean;
  phase: SyncPhase;
  pendingCount: number;
  syncingCount: number;
  failedCount: number;
  conflictCount: number;
  authRequiredCount: number;
  totalUnsynced: number;
  lastSuccessfulSyncAt: string | null;
  lastMasterSyncAt: string | null;
  lastError: string | null;
  storageHealth: StorageHealth;
  logs: SyncLogEntry[];
}

export interface SyncRunResult {
  processed: number;
  synced: number;
  failed: number;
  conflicts: number;
  skippedLocked: boolean;
}

const initialStorageHealth: StorageHealth = {
  available: true,
  usageBytes: null,
  quotaBytes: null,
  percentUsed: null,
  isLowSpace: false,
  isFull: false,
  persisted: null,
};

let currentState: SyncEngineState = {
  isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  phase: 'idle',
  pendingCount: 0,
  syncingCount: 0,
  failedCount: 0,
  conflictCount: 0,
  authRequiredCount: 0,
  totalUnsynced: 0,
  lastSuccessfulSyncAt: null,
  lastMasterSyncAt: null,
  lastError: null,
  storageHealth: initialStorageHealth,
  logs: [],
};

const listeners = new Set<(state: SyncEngineState) => void>();
let activeRunPromise: Promise<SyncRunResult> | null = null;
let activeUserId: string | null = null;
let activeOrgIds: string[] = [];
let periodicTimer: ReturnType<typeof setInterval> | null = null;
let started = false;
const tabOwnerId =
  typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `tab-${Math.random()}`;

function notifyListeners() {
  for (const fn of listeners) fn(currentState);
}

function updateState(patch: Partial<SyncEngineState>) {
  currentState = { ...currentState, ...patch };
  notifyListeners();
}

export function getSyncEngineState(): SyncEngineState {
  return currentState;
}

export function subscribeSyncEngine(listener: (state: SyncEngineState) => void): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => listeners.delete(listener);
}

export function computeBackoffMs(attempts: number, jitterRatio = Math.random() * 0.15): number {
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.max(0, attempts - 1)));
  return Math.round(exp * (1 + jitterRatio));
}

function parseDetailJson(detail: string | null | undefined): Record<string, unknown> | null {
  if (!detail) return null;
  const trimmed = detail.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function classifyConflict(
  errorCode: string | undefined,
  message: string,
  errorDetail: string | null | undefined,
): { type: ConflictType; detail: ConflictDetail } {
  const parsed = parseDetailJson(errorDetail);
  const nowIso = new Date().toISOString();

  if (errorCode === 'PRICE_CONFLICT') {
    const mismatches = Array.isArray(parsed?.mismatches)
      ? (parsed.mismatches as PriceConflictItem[])
      : undefined;
    return {
      type: 'price_changed',
      detail: {
        code: 'PRICE_CONFLICT',
        message,
        price_mismatches: mismatches,
        detected_at: nowIso,
      },
    };
  }
  if (errorCode === 'INSUFFICIENT_STOCK') {
    const shortfalls = Array.isArray(parsed?.shortfalls)
      ? (parsed.shortfalls as StockConflictItem[])
      : undefined;
    return {
      type: 'insufficient_stock',
      detail: {
        code: 'INSUFFICIENT_STOCK',
        message,
        stock_shortfalls: shortfalls,
        detected_at: nowIso,
      },
    };
  }
  if (errorCode === 'OVERSELL_REASON_REQUIRED') {
    const shortfalls = Array.isArray(parsed?.shortfalls)
      ? (parsed.shortfalls as StockConflictItem[])
      : undefined;
    return {
      type: 'oversell_reason_required',
      detail: {
        code: 'OVERSELL_REASON_REQUIRED',
        message:
          'Stok di server berkurang oleh perangkat lain. Diperlukan alasan oversell atau penyesuaian stok.',
        stock_shortfalls: shortfalls,
        detected_at: nowIso,
      },
    };
  }
  if (errorCode === 'PRODUCT_INACTIVE') {
    const inactiveIds = Array.isArray(parsed?.inactive_product_ids)
      ? (parsed.inactive_product_ids as string[])
      : undefined;
    return {
      type: 'product_inactive',
      detail: {
        code: 'PRODUCT_INACTIVE',
        message,
        inactive_product_ids: inactiveIds,
        detected_at: nowIso,
      },
    };
  }
  if (errorCode === 'BUNDLE_CHANGED') {
    return {
      type: 'bundle_changed',
      detail: {
        code: 'BUNDLE_CHANGED',
        message:
          'Isi paket di server berubah sejak penjualan offline ini dibuat. Kembalikan isi paket lalu coba lagi, atau batalkan antrean lokal.',
        detected_at: nowIso,
      },
    };
  }
  if (errorCode === 'BUNDLE_INACTIVE') {
    return {
      type: 'bundle_inactive',
      detail: {
        code: 'BUNDLE_INACTIVE',
        message:
          'Paket pada penjualan offline ini sudah nonaktif. Aktifkan paket lalu coba lagi, atau batalkan antrean lokal.',
        detected_at: nowIso,
      },
    };
  }
  if (errorCode === 'SALES_SESSION_CLOSED') {
    return {
      type: 'sales_session_closed',
      detail: {
        code: errorCode,
        message:
          'Sesi penjualan asal transaksi ini sudah ditutup dan transaksi tidak dipindahkan ke sesi lain. Laporkan ke Super Admin, catat ulang pada sesi aktif, lalu batalkan antrean lokal.',
        detected_at: nowIso,
      },
    };
  }
  if (errorCode === 'SALES_SESSION_REQUIRED') {
    return {
      type: 'sales_session_missing',
      detail: {
        code: errorCode,
        message:
          'Transaksi ini tidak memiliki sesi penjualan yang sah. Laporkan ke Super Admin, catat ulang pada sesi aktif, lalu batalkan antrean lokal.',
        detected_at: nowIso,
      },
    };
  }
  if (errorCode === 'SESSION_CLOSED') {
    return {
      type: 'session_closed',
      detail: { code: 'SESSION_CLOSED', message, detected_at: nowIso },
    };
  }
  if (errorCode === 'FORBIDDEN') {
    return {
      type: 'forbidden',
      detail: { code: 'FORBIDDEN', message, detected_at: nowIso },
    };
  }
  return {
    type: 'other',
    detail: { code: errorCode ?? 'UNKNOWN', message, detected_at: nowIso },
  };
}

/** Memulihkan antrean yang tertinggal berstatus 'syncing' akibat browser/PC ditutup mendadak. */
export async function recoverStuckSyncingEntries(staleAfterMs = STALE_SYNCING_MS): Promise<number> {
  if (!isIndexedDbSupported()) return 0;
  const db = getOfflineDb();
  const cutoff = new Date(Date.now() - staleAfterMs).toISOString();
  const stuck = await db.sync_queue
    .where('status')
    .equals('syncing')
    .filter((entry) => entry.updated_at <= cutoff)
    .toArray();
  if (stuck.length === 0) return 0;

  const nowIso = new Date().toISOString();
  await db.transaction('rw', [db.sync_queue, db.sales_transactions], async () => {
    for (const q of stuck) {
      await db.sync_queue.update(q.id, {
        status: 'pending',
        next_retry_at: Date.now(),
        updated_at: nowIso,
      });
      await db.sales_transactions.update(q.transaction_id, {
        sync_status: 'pending',
      });
    }
  });
  return stuck.length;
}

async function acquireIndexedDbLease(): Promise<boolean> {
  if (!isIndexedDbSupported()) return true;
  const db = getOfflineDb();
  const now = Date.now();
  return db.transaction('rw', [db.sync_metadata], async () => {
    const row = await db.sync_metadata.get('sync_lock');
    const lock = row?.value as { ownerId: string; expiresAt: number } | undefined;
    if (lock && lock.ownerId !== tabOwnerId && lock.expiresAt > now) {
      return false;
    }
    await db.sync_metadata.put({
      key: 'sync_lock',
      value: { ownerId: tabOwnerId, expiresAt: now + LOCK_TTL_MS },
      updated_at: new Date(now).toISOString(),
    });
    return true;
  });
}
async function renewIndexedDbLease(): Promise<boolean> {
  if (!isIndexedDbSupported()) return false;

  const db = getOfflineDb();
  const now = Date.now();

  return db.transaction('rw', [db.sync_metadata], async () => {
    const row = await db.sync_metadata.get('sync_lock');
    const lock = row?.value as { ownerId: string; expiresAt: number } | undefined;

    if (lock?.ownerId !== tabOwnerId) return false;

    await db.sync_metadata.put({
      key: 'sync_lock',
      value: {
        ownerId: tabOwnerId,
        expiresAt: now + LOCK_TTL_MS,
      },
      updated_at: new Date(now).toISOString(),
    });

    return true;
  });
}

async function releaseIndexedDbLease(): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const db = getOfflineDb();
  await db
    .transaction('rw', [db.sync_metadata], async () => {
      const row = await db.sync_metadata.get('sync_lock');
      const lock = row?.value as { ownerId: string; expiresAt: number } | undefined;
      if (lock?.ownerId === tabOwnerId) {
        await db.sync_metadata.delete('sync_lock');
      }
    })
    .catch(() => undefined);
}

async function withCrossTabLock(fn: () => Promise<SyncRunResult>): Promise<SyncRunResult> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    let lockedResult: SyncRunResult | null = null;

    await navigator.locks.request(
      'wahidiyah_pos_sync_lock',
      { ifAvailable: true },
      async (lock) => {
        if (!lock) {
          lockedResult = {
            processed: 0,
            synced: 0,
            failed: 0,
            conflicts: 0,
            skippedLocked: true,
          };
          return;
        }

        lockedResult = await fn();
      },
    );

    return (
      lockedResult ?? {
        processed: 0,
        synced: 0,
        failed: 0,
        conflicts: 0,
        skippedLocked: true,
      }
    );
  }

  const acquired = await acquireIndexedDbLease();

  if (!acquired) {
    return {
      processed: 0,
      synced: 0,
      failed: 0,
      conflicts: 0,
      skippedLocked: true,
    };
  }

  const heartbeat = setInterval(
    () => {
      void renewIndexedDbLease();
    },
    Math.floor(LOCK_TTL_MS / 3),
  );

  try {
    return await fn();
  } finally {
    clearInterval(heartbeat);
    await releaseIndexedDbLease();
  }
}

async function registerBackgroundSyncIfSupported(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      const syncMgr = (
        reg as ServiceWorkerRegistration & {
          sync?: { register: (tag: string) => Promise<void> };
        }
      ).sync;
      if (syncMgr) {
        await syncMgr.register('wahidiyah-pos-sync');
      }
    }
  } catch {
    // Background Sync adalah peningkatan opsional; IndexedDB queue tetap mekanisme utama.
  }
}
export async function refreshSyncSnapshot(userId?: string | null): Promise<SyncEngineState> {
  const uid = userId ?? activeUserId ?? undefined;

  const [summary, lastSync, lastMaster, storageHealth, logs] = await Promise.all([
    getSyncQueueSummary(uid),
    getSyncMeta<string>('last_successful_sync_at'),
    getSyncMeta<string>('last_master_sync_at'),
    getStorageHealth(),
    listSyncLogs(30),
  ]);

  const phase: SyncPhase =
    summary.syncing > 0
      ? 'syncing'
      : summary.conflict > 0
        ? 'conflict'
        : summary.failed > 0 || summary.authRequired > 0
          ? 'error'
          : 'idle';

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

  updateState({
    isOnline,
    phase,
    pendingCount: summary.pending,
    syncingCount: summary.syncing,
    failedCount: summary.failed,
    conflictCount: summary.conflict,
    authRequiredCount: summary.authRequired,
    totalUnsynced: summary.totalUnsynced,
    lastSuccessfulSyncAt: lastSync,
    lastMasterSyncAt: lastMaster,
    storageHealth,
    logs,
  });

  return currentState;
}

/**
 * Menjalankan satu siklus sinkronisasi antrean transaksi tertunda (dengan penguncian dan backoff).
 */
export async function runSyncCycle(opts?: {
  userId?: string;
  organizationIds?: string[];
  manual?: boolean;
  syncMaster?: boolean;
}): Promise<SyncRunResult> {
  if (activeRunPromise) return activeRunPromise;

  const userId = opts?.userId ?? activeUserId;
  const orgIds = opts?.organizationIds ?? activeOrgIds;
  const manual = opts?.manual === true;

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  if (!isOnline) {
    updateState({ isOnline: false });
    await registerBackgroundSyncIfSupported();
    await refreshSyncSnapshot(userId);
    return { processed: 0, synced: 0, failed: 0, conflicts: 0, skippedLocked: false };
  }

  activeRunPromise = (async () => {
    return withCrossTabLock(async () => {
      if (!isIndexedDbSupported() || !userId) {
        return { processed: 0, synced: 0, failed: 0, conflicts: 0, skippedLocked: false };
      }

      const db = getOfflineDb();
      const now = Date.now();
      const candidates: SyncQueueEntry[] = await db.sync_queue
        .where('user_id')
        .equals(userId)
        .filter((q) => {
          if (q.status === 'pending') return manual || q.next_retry_at <= now;
          if (q.status === 'failed') return manual || q.next_retry_at <= now;
          if (q.status === 'auth_required') return manual;
          return false;
        })
        .sortBy('created_at');

      let processed = 0;
      let synced = 0;
      let failed = 0;
      let conflicts = 0;

      if (candidates.length > 0) {
        updateState({ phase: 'syncing', lastError: null });
      }

      for (const q of candidates) {
        const tx = await db.sales_transactions.get(q.transaction_id);
        if (!tx) continue;
        if (tx.sync_status === 'synced') {
          await markSaleSynced(q.id, tx.id, {
            serverTransactionId: tx.server_transaction_id ?? tx.id,
            serverReceiptNo: tx.server_receipt_no ?? tx.local_receipt_no,
            syncedAt: tx.synced_at ?? undefined,
          });
          continue;
        }
        const items = await db.transaction_items.where('transaction_id').equals(tx.id).toArray();
        if (items.length === 0) continue;

        processed++;
        await markSaleSyncing(q.id, tx.id);
        await refreshSyncSnapshot(userId);

        const res = await createSale({
          organizationId: tx.organization_id,
          idempotencyKey: tx.idempotency_key,
          items: items.map((item) => toSaleItem(item, true)),
          amountReceived: (tx.received_minor / 100).toFixed(2),
          oversellReason: tx.oversell_reason,
          salesSessionId: tx.sales_session_id,
          clientCreatedAt: tx.client_created_at,
          deviceId: tx.device_id,
          validateExpectedPrices: true,
        });

        if (res.ok) {
          const syncedAt = res.sale.synced_at ?? new Date().toISOString();
          await markSaleSynced(q.id, tx.id, {
            serverTransactionId: res.sale.transaction_id,
            serverReceiptNo: res.sale.receipt_no,
            syncedAt,
          });
          await setSyncMeta('last_successful_sync_at', syncedAt);
          await appendSyncLog({
            level: 'info',
            transaction_id: tx.id,
            local_receipt_no: tx.local_receipt_no,
            code: res.sale.replayed ? 'REPLAYED' : 'SYNCED',
            message: `Transaksi ${tx.local_receipt_no} tersinkron sebagai ${res.sale.receipt_no}.`,
          });
          synced++;
        } else if (!res.definitive) {
          const nextAttempts = q.attempts + 1;
          const nextRetryAt = Date.now() + computeBackoffMs(nextAttempts);
          await markSaleFailed(q.id, tx.id, res.message, nextRetryAt, nextAttempts, 'failed');
          await appendSyncLog({
            level: 'warn',
            transaction_id: tx.id,
            local_receipt_no: tx.local_receipt_no,
            code: 'NETWORK_RETRY',
            message: `${tx.local_receipt_no}: ${res.message}`,
          });
          updateState({ lastError: res.message });
          failed++;
          // Koneksi terputus: hentikan sisa batch dan biarkan backoff mencoba lagi saat pulih.
          await registerBackgroundSyncIfSupported();
          break;
        } else if (res.errorCode === 'UNAUTHENTICATED') {
          await markSaleFailed(
            q.id,
            tx.id,
            res.message,
            Date.now() + 60_000,
            q.attempts + 1,
            'auth_required',
          );
          await appendSyncLog({
            level: 'error',
            transaction_id: tx.id,
            local_receipt_no: tx.local_receipt_no,
            code: 'UNAUTHENTICATED',
            message: `${tx.local_receipt_no}: Sesi berakhir. Masuk kembali untuk sinkronisasi.`,
          });
          updateState({ lastError: res.message });
          failed++;
          break;
        } else {
          const classified = classifyConflict(res.errorCode, res.message, res.errorDetail);
          await markSaleConflict(q.id, tx.id, classified.type, classified.detail, q.attempts + 1);
          await appendSyncLog({
            level: 'error',
            transaction_id: tx.id,
            local_receipt_no: tx.local_receipt_no,
            code: res.errorCode ?? 'CONFLICT',
            message: `${tx.local_receipt_no}: ${classified.detail.message}`,
          });
          updateState({ lastError: classified.detail.message });
          conflicts++;
        }
      }

      const lastMaster = await getSyncMeta<string>('last_master_sync_at');
      const shouldSyncMaster =
        orgIds.length > 0 &&
        (opts?.syncMaster === true ||
          synced > 0 ||
          !lastMaster ||
          Date.now() - Date.parse(lastMaster) > MASTER_REFRESH_INTERVAL_MS);

      if (shouldSyncMaster) {
        const masterRes = await syncMasterDataFromServer(orgIds).catch(() => ({
          ok: false as const,
          message: 'Gagal menyinkronkan data master.',
        }));
        if (masterRes.ok && synced === 0 && processed === 0) {
          await setSyncMeta('last_successful_sync_at', masterRes.syncedAt);
        }
      }

      if (synced > 0 || conflicts > 0 || shouldSyncMaster) {
        window.dispatchEvent(new CustomEvent('wahidiyah:sync-complete'));
      }

      await refreshSyncSnapshot(userId);
      return { processed, synced, failed, conflicts, skippedLocked: false };
    });
  })();

  try {
    return await activeRunPromise;
  } finally {
    activeRunPromise = null;
  }
}

export function startSyncEngine(config: { userId: string; organizationIds: string[] }): () => void {
  activeUserId = config.userId;
  activeOrgIds = config.organizationIds;

  void requestPersistentStorage();

  const onOnline = () => {
    updateState({ isOnline: true });
    void runSyncCycle({
      userId: activeUserId ?? undefined,
      organizationIds: activeOrgIds,
      syncMaster: true,
    });
  };
  const onOffline = () => {
    updateState({ isOnline: false });
    void refreshSyncSnapshot(activeUserId);
  };
  const onVisibility = () => {
    if (document.visibilityState === 'visible') {
      void runSyncCycle({ userId: activeUserId ?? undefined, organizationIds: activeOrgIds });
    }
  };
  const onQueueChanged = () => {
    void refreshSyncSnapshot(activeUserId);
  };
  const onSwMessage = (event: MessageEvent) => {
    if (event.data && (event.data as { type?: string }).type === 'BACKGROUND_SYNC_TRIGGER') {
      void runSyncCycle({ userId: activeUserId ?? undefined, organizationIds: activeOrgIds });
    }
  };

  if (!started) {
    started = true;
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('wahidiyah:queue-changed', onQueueChanged);
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }
    periodicTimer = setInterval(() => {
      void runSyncCycle({ userId: activeUserId ?? undefined, organizationIds: activeOrgIds });
    }, PERIODIC_SYNC_MS);
  }

  void recoverStuckSyncingEntries()
    .then(() => refreshSyncSnapshot(config.userId))
    .then(() =>
      runSyncCycle({
        userId: config.userId,
        organizationIds: config.organizationIds,
        syncMaster: true,
      }),
    );

  return () => {
    if (periodicTimer) {
      clearInterval(periodicTimer);
      periodicTimer = null;
    }
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('wahidiyah:queue-changed', onQueueChanged);
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    }
    started = false;
  };
}
