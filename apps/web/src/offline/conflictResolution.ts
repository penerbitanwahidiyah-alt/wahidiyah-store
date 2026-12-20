import { toDecimalString } from '@wahidiyah/shared';
import { priceToMinor } from '../lib/price';
import { getOfflineDb } from './db';
import { discardUnsyncedLocalSale, requeueTransactionWithPatch } from './storage';
import { runSyncCycle } from './syncEngine';

export type ConflictActionResult = { ok: true } | { ok: false; message: string };

/** Menyelesaikan konflik stok dengan alasan oversell (untuk pengguna berizin pos.oversell). */
export async function resolveOversellConflict(
  transactionId: string,
  reason: string,
  userId: string,
  organizationIds: string[],
): Promise<ConflictActionResult> {
  const trimmed = reason.trim();
  if (trimmed.length < 3 || trimmed.length > 500) {
    return { ok: false, message: 'Alasan oversell wajib diisi (3 sampai 500 karakter).' };
  }
  await requeueTransactionWithPatch(transactionId, {
    has_oversell: true,
    oversell_reason: trimmed,
  });
  window.dispatchEvent(new CustomEvent('wahidiyah:queue-changed'));
  await runSyncCycle({ userId, organizationIds, manual: true });
  return { ok: true };
}

/**
 * Menyelesaikan konflik harga dengan menyetujui harga server terbaru
 * apabila uang tunai yang diterima tetap mencukupi total baru.
 */
export async function resolvePriceConflictAcceptServer(
  transactionId: string,
  userId: string,
  organizationIds: string[],
): Promise<ConflictActionResult> {
  const db = getOfflineDb();
  const tx = await db.sales_transactions.get(transactionId);
  if (!tx) return { ok: false, message: 'Transaksi tidak ditemukan.' };
  const items = await db.transaction_items.where('transaction_id').equals(transactionId).toArray();
  const mismatches = tx.conflict_detail?.price_mismatches ?? [];
  const priceByProduct = new Map(mismatches.map((m) => [m.product_id, m.server_price]));

  const itemPatches: Array<{
    product_id: string;
    unit_price_minor: number;
    unit_price_decimal: string;
    subtotal_minor: number;
  }> = [];

  let newTotal = 0;
  for (const item of items) {
    const serverPriceStr = priceByProduct.get(item.product_id);
    const unitMinor = serverPriceStr ? priceToMinor(serverPriceStr) : item.unit_price_minor;
    const subtotalMinor = unitMinor * item.quantity;
    newTotal += subtotalMinor;
    itemPatches.push({
      product_id: item.product_id,
      unit_price_minor: unitMinor,
      unit_price_decimal: toDecimalString(unitMinor),
      subtotal_minor: subtotalMinor,
    });
  }

  if (tx.received_minor < newTotal) {
    return {
      ok: false,
      message:
        'Total baru menurut harga server melebihi uang yang diterima. Batalkan antrean lokal lalu buat transaksi ulang.',
    };
  }

  await requeueTransactionWithPatch(
    transactionId,
    {
      total_minor: newTotal,
      change_minor: tx.received_minor - newTotal,
    },
    itemPatches,
  );
  window.dispatchEvent(new CustomEvent('wahidiyah:queue-changed'));
  await runSyncCycle({ userId, organizationIds, manual: true });
  return { ok: true };
}

/** Mencoba ulang sinkronisasi transaksi konflik (mis. setelah kas dibuka atau stok ditambah). */
export async function retryConflictedTransaction(
  transactionId: string,
  userId: string,
  organizationIds: string[],
): Promise<ConflictActionResult> {
  await requeueTransactionWithPatch(transactionId, {});
  window.dispatchEvent(new CustomEvent('wahidiyah:queue-changed'));
  await runSyncCycle({ userId, organizationIds, manual: true });
  return { ok: true };
}

/** Membatalkan transaksi lokal yang belum pernah masuk server (butuh alasan eksplisit). */
export async function cancelLocalTransaction(
  transactionId: string,
  reason: string,
): Promise<ConflictActionResult> {
  const trimmed = reason.trim();
  if (trimmed.length < 3) {
    return { ok: false, message: 'Alasan pembatalan lokal wajib diisi (minimal 3 karakter).' };
  }
  const ok = await discardUnsyncedLocalSale(transactionId, trimmed);
  if (!ok) {
    return {
      ok: false,
      message: 'Transaksi sudah tersinkron di server dan tidak dapat dihapus lokal.',
    };
  }
  window.dispatchEvent(new CustomEvent('wahidiyah:queue-changed'));
  return { ok: true };
}
