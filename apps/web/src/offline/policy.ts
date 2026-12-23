/**
 * Kebijakan operasional mode offline untuk Wahidiyah Store.
 * Mengatur batas fitur yang boleh berjalan tanpa internet dan kebijakan masa berlaku sesi lokal.
 */

/** Batas maksimal penggunaan sesi cache offline tanpa verifikasi ulang ke server (24 jam). */
export const OFFLINE_SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Fitur yang tetap dapat dijalankan saat offline setelah data master tersinkron dan pengguna sudah masuk. */
export const OFFLINE_ALLOWED_PREFIXES = ['/kasir', '/transaksi', '/produk', '/dashboard'] as const;

/** Fitur yang mutlak memerlukan koneksi internet aktif ke Supabase. */
export const ONLINE_REQUIRED_ROUTES: Array<{ prefix: string; label: string }> = [
  { prefix: '/pengguna', label: 'Manajemen Pengguna & Izin' },
  { prefix: '/organisasi', label: 'Pengaturan Organisasi' },
  { prefix: '/pengaturan', label: 'Pengaturan Aplikasi & Visibilitas' },
  { prefix: '/keuangan', label: 'Keuangan, Pengeluaran, & Tutup Kas' },
  { prefix: '/inventori', label: 'Penyesuaian Stok & Pergerakan Inventori' },
  { prefix: '/laporan', label: 'Laporan Terpusat' },
  { prefix: '/produk/baru', label: 'Tambah Produk Baru' },
  { prefix: '/produk/kategori', label: 'Kelola Kategori Produk' },
  { prefix: '/produk/paket', label: 'Kelola Paket Bundling' },
];

export function isRouteBlockedOffline(pathname: string): { blocked: boolean; reason?: string } {
  for (const rule of ONLINE_REQUIRED_ROUTES) {
    if (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) {
      return {
        blocked: true,
        reason: `${rule.label} memerlukan koneksi internet aktif agar data tetap konsisten dengan server pusat.`,
      };
    }
  }
  // Dynamic edit route /produk/:id (excluding /produk/kategori handled above)
  if (/^\/produk\/[^/]+$/.test(pathname)) {
    return {
      blocked: true,
      reason: 'Perubahan katalog produk memerlukan koneksi internet aktif.',
    };
  }
  return { blocked: false };
}

export function isNetworkLikeErrorMessage(message: string | undefined): boolean {
  if (!message) return false;
  return /network|fetch|failed to fetch|offline|timeout|tidak dapat terhubung|koneksi terputus|load failed/i.test(
    message,
  );
}
