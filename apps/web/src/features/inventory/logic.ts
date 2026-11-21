export type AdjustType = 'stock_in' | 'stock_out' | 'adjustment';

export const ADJUST_LABELS: Record<AdjustType, string> = {
  stock_in: 'Tambah stok',
  stock_out: 'Kurangi stok',
  adjustment: 'Penyesuaian (selisih hitung)',
};

export const MOVEMENT_LABELS: Record<string, string> = {
  stock_in: 'Stok masuk',
  stock_out: 'Stok keluar',
  adjustment: 'Penyesuaian',
  sale: 'Penjualan',
  void_return: 'Pembatalan penjualan',
};

export const MAX_QTY = 1_000_000;
const MAX_INT = 2_147_483_647;

export type AdjustPreview =
  { ok: true; delta: number; after: number } | { ok: false; empty: boolean; error?: string };

/** Pratinjau stok sebelum dan sesudah; cermin aturan adjust_stock (backend tetap menegakkan). */
export function computeAdjustment(
  type: AdjustType,
  rawQty: string,
  current: number,
): AdjustPreview {
  const text = rawQty.trim();
  if (text === '') return { ok: false, empty: true };

  const pattern = type === 'adjustment' ? /^-?\d+$/ : /^\d+$/;
  if (!pattern.test(text)) {
    return {
      ok: false,
      empty: false,
      error:
        type === 'adjustment'
          ? 'Masukkan bilangan bulat (boleh negatif).'
          : 'Masukkan bilangan bulat positif.',
    };
  }
  const qty = Number(text);
  if (qty === 0 || (type !== 'adjustment' && qty < 1)) {
    return { ok: false, empty: false, error: 'Jumlah tidak boleh nol.' };
  }
  if (Math.abs(qty) > MAX_QTY)
    return { ok: false, empty: false, error: 'Jumlah maksimal 1.000.000.' };

  const delta = type === 'stock_out' ? -qty : qty;
  const after = current + delta;
  if (delta < 0 && after < 0) {
    return { ok: false, empty: false, error: 'Stok tidak boleh negatif. Kurangi jumlahnya.' };
  }
  if (after > MAX_INT)
    return { ok: false, empty: false, error: 'Stok melebihi batas yang diizinkan.' };
  return { ok: true, delta, after };
}

export type StockStatus = 'available' | 'low' | 'out';

export const STATUS_LABELS: Record<StockStatus, string> = {
  available: 'Tersedia',
  low: 'Menipis',
  out: 'Habis',
};

/** Rentang tanggal lokal WIB (YYYY-MM-DD) menjadi batas ISO UTC [dari, sampai) untuk kueri. */
export function wibRangeToIso(from: string, to: string): { fromIso?: string; toIso?: string } {
  const valid = (d: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T00:00:00+07:00`).getTime());
  const result: { fromIso?: string; toIso?: string } = {};
  if (valid(from)) result.fromIso = new Date(`${from}T00:00:00+07:00`).toISOString();
  if (valid(to))
    result.toIso = new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000).toISOString();
  return result;
}
