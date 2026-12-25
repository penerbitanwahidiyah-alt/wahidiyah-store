/** Pemetaan kesalahan teknis ke pesan Indonesia yang spesifik dan tidak membocorkan detail internal. */

export interface ErrorLike {
  status?: number;
  code?: string;
  message?: string;
}

const CODE_MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: 'Sesi berakhir. Silakan masuk kembali.',
  FORBIDDEN: 'Anda tidak memiliki izin untuk aksi ini.',
  ACCOUNT_INACTIVE: 'Akun tidak aktif. Hubungi Super Admin.',
  VALIDATION_ERROR: 'Data tidak valid. Periksa kembali isian Anda.',
  NOT_FOUND: 'Data tidak ditemukan.',
  CONFLICT: 'Data sudah ada (misalnya email sudah terdaftar).',
  INSUFFICIENT_STOCK: 'Stok tidak mencukupi. Pengurangan tidak boleh membuat stok negatif.',
  PRICE_CONFLICT: 'Harga produk di server telah berubah sejak transaksi dibuat offline.',
  SESSION_CLOSED: 'Kas belum dibuka. Hubungi Super Admin untuk membuka kas.',
  PRODUCT_INACTIVE: 'Ada produk yang nonaktif atau tidak tersedia. Muat ulang daftar produk.',
  BUNDLE_INACTIVE: 'Ada paket yang nonaktif atau tidak tersedia. Muat ulang daftar produk.',
  BUNDLE_CHANGED: 'Isi paket berubah. Hapus paket dari keranjang lalu tambahkan lagi.',
  OVERSELL_REASON_REQUIRED: 'Alasan penjualan melebihi stok wajib diisi (minimal 3 karakter).',
  PAYMENT_INSUFFICIENT: 'Uang diterima kurang dari total.',
  SESSION_ALREADY_OPEN: 'Kas organisasi ini sudah terbuka.',
  SALES_SESSION_CLOSED: 'Sesi penjualan belum dibuka atau sudah ditutup. Hubungi Super Admin.',
  SALES_SESSION_REQUIRED: 'Sesi penjualan tidak diketahui. Muat ulang halaman Kasir.',
  SALES_SESSION_ALREADY_OPEN: 'Sesi penjualan organisasi ini sudah terbuka.',
  SALES_SESSION_OPEN:
    'Sesi penjualan masih terbuka. Tutup sesi penjualan dulu sebelum menutup kas.',
  ALLOCATION_MISMATCH: 'Total alokasi harus sama dengan nominal pengeluaran.',
  INSUFFICIENT_FUND: 'Saldo sumber dana tidak mencukupi.',
  FUND_NOT_ALLOWED: 'Sumber dana tidak dapat dipakai untuk transaksi ini.',
  ALREADY_REVERSED: 'Catatan ini sudah dibalik sebelumnya.',
  COUNT_REQUIRED: 'Uang fisik belum diinput. Minta petugas menghitung uang fisik dulu.',
  RATE_LIMITED: 'Terlalu banyak permintaan. Coba lagi sebentar lagi.',
  MFA_REQUIRED: 'Verifikasi MFA diperlukan. Masuk ulang dan masukkan kode MFA.',
};

/** Ambil kode error aplikasi (mis. FORBIDDEN) dari pesan PostgREST/Edge Function. */
export function extractAppCode(message: string | undefined): string | undefined {
  if (!message) return undefined;
  const match =
    /^(UNAUTHENTICATED|FORBIDDEN|ACCOUNT_INACTIVE|VALIDATION_ERROR|NOT_FOUND|CONFLICT|INSUFFICIENT_STOCK|PRICE_CONFLICT|SESSION_CLOSED|PRODUCT_INACTIVE|BUNDLE_INACTIVE|BUNDLE_CHANGED|OVERSELL_REASON_REQUIRED|PAYMENT_INSUFFICIENT|SESSION_ALREADY_OPEN|SALES_SESSION_CLOSED|SALES_SESSION_REQUIRED|SALES_SESSION_ALREADY_OPEN|SALES_SESSION_OPEN|ALLOCATION_MISMATCH|INSUFFICIENT_FUND|FUND_NOT_ALLOWED|ALREADY_REVERSED|COUNT_REQUIRED|RATE_LIMITED|MFA_REQUIRED)/.exec(
      message.trim(),
    );
  return match?.[1];
}

export function messageForAppError(error: ErrorLike | string | undefined): string {
  const message = typeof error === 'string' ? error : error?.message;
  const code = (typeof error === 'object' ? error?.code : undefined) ?? extractAppCode(message);
  if (code && CODE_MESSAGES[code]) return CODE_MESSAGES[code]!;
  if (typeof error === 'object' && error?.status === 429) return CODE_MESSAGES.RATE_LIMITED!;
  return 'Terjadi kesalahan. Coba lagi.';
}

/** Pesan khusus untuk gagal login: generik agar keberadaan akun tidak terbocor (W-01). */
export function messageForLoginError(error: ErrorLike): string {
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  if (error.status === 429 || text.includes('rate limit')) {
    return 'Terlalu banyak percobaan. Coba lagi nanti.';
  }
  if (text.includes('banned')) return 'Akun tidak aktif. Hubungi Super Admin.';
  if (error.status === 0 || text.includes('fetch') || text.includes('network')) {
    return 'Tidak dapat terhubung ke server. Periksa koneksi Anda.';
  }
  return 'Email atau kata sandi salah.';
}

/** Pemetaan error PostgREST/Postgres (kode SQLSTATE) ke pesan Indonesia tanpa membocorkan detail skema. */
export function messageForDbError(error: { code?: string; message?: string } | undefined): string {
  const code = error?.code;
  const message = error?.message ?? '';
  if (code === '23505') return 'Nama sudah digunakan di organisasi ini.';
  if (code === '23503') return 'Data terkait tidak valid (misalnya kategori dari organisasi lain).';
  if (code === '23514' || code === '22003')
    return 'Data tidak memenuhi aturan (periksa harga dan isian lain).';
  if (code === '42501' || /row-level security|permission denied/i.test(message)) {
    return CODE_MESSAGES.FORBIDDEN!;
  }
  return messageForAppError({ message });
}
