# Changelog

Semua perubahan penting. Versi 0.x belum dinyatakan siap produksi (lihat `docs/TESTING_REPORT.md`).

## [Belum dirilis]

### Gender pengguna

- Gender opsional (Laki-laki, Perempuan) pada profil; hanya Super Admin yang mengubah. Filter "Gender kasir" di Transaksi (Super Admin).
- Migrasi `20261228000100_m15_user_gender.sql`, lalu deploy ulang Edge Function `admin-user-management`, baru rilis web.

### Transaksi Gabungan

- Menu Transaksi pada mode Gabungan (Super Admin): daftar lintas organisasi dan detail memakai halaman yang sama. Tanpa perubahan database.

### Sesi Penjualan

- Sesi Penjualan per organisasi di bawah Sesi Kas: buka/tutup hanya Super Admin, satu sesi aktif, dipakai bersama semua kasir. Kasir terkunci bila kas atau sesi penjualan belum dibuka; kas tidak dapat ditutup selama sesi penjualan aktif.
- Transaksi baru menyimpan `cash_session_id` dan `sales_session_id`. Transaksi lama tetap tanpa sesi penjualan.
- Halaman Keuangan > Sesi Penjualan dan laporan per sesi (izin `report.view`).
- Offline: transaksi membawa sesi asalnya. Bila sesi itu sudah ditutup saat sinkron, transaksi menjadi konflik dan tidak dipindahkan ke sesi lain.
- Migrasi `20261225000100_m14_sales_sessions.sql`. **Sinkronkan semua antrean offline sebelum menerapkannya**, lalu rilis web bersamaan.
- Belum diverifikasi: Vitest/PGlite asli, tes komponen React, lint, typecheck penuh, dan build.

### Paket Bundling

- Paket produk tetap: kelola di Produk > Paket Bundling, jual di Kasir (termasuk offline), struk, riwayat, void, dan laporan. Rincian: `docs/BUNDLING.md`.
- Migrasi `20261223000100_fix_deferred_ledger_checks.sql` (perbaikan pemeriksaan ledger tertunda) dan `20261223000200_m13_product_bundles.sql`.
- Belum diverifikasi: tes dengan vitest/PGlite asli, tes komponen React, lint, typecheck, dan build.

### Ditambahkan

- Tab Pengaturan > Sesi dan Keamanan: MFA TOTP untuk Super Admin (daftar, tantangan saat masuk, nonaktifkan), sakelar wajib MFA, batas tidak aktif (keluar otomatis), dan keterangan kebijakan kata sandi.
- Migrasi `20261221000100_m11_session_security.sql`: kunci `idle_timeout_minutes` dan `require_mfa_super_admin` pada `app_settings`; `is_super_admin()` memeriksa AAL2 bila MFA diwajibkan; RPC `get_security_policy()`. Mengaktifkan wajib MFA hanya dari sesi AAL2. Tes: `m11-session-security.test.ts`.
- `supabase/config.toml`: TOTP MFA aktif untuk pengembangan lokal. Di proyek Supabase hosted aktifkan manual (Authentication > Multi-Factor).

- `docs/FITUR.md`: materi per fitur (fungsi, izin, cara pakai, perilaku offline). README diperbarui.

### Catatan

- Masa berlaku sesi (JWT) dan panjang kata sandi tetap diatur di Supabase Auth, bukan dari aplikasi.
- Belum dijalankan: lingkungan penulisan tidak punya akses jaringan sehingga `pnpm install`, tes, lint, dan typecheck belum dieksekusi.

## [0.2.0] — 2026-12-05

### Ditambahkan

- Akses mode Gabungan per akun: kolom `profiles.can_view_combined`, RPC `set_combined_access` (Super Admin, diaudit), `can_use_combined()`, dan tombol Izinkan/Cabut Gabungan di halaman Pengguna.
- Kasir mode Gabungan: produk lintas organisasi, satu penjualan dan struk per organisasi, penanganan sebagian-gagal.
- `supabase/seed.sql`: 4 kategori dan 6 produk contoh untuk BTWP, MBSW, dan BUWP (idempoten).

### Diubah

- Edge Function `admin-user-management`: CORS multi-origin (`ALLOWED_ORIGIN` dipisah koma, `http://localhost:5173` selalu diizinkan, `x-client-info` diizinkan); galat basis data pada profil pemanggil dan target menjadi `500 INTERNAL`; `409 CONFLICT` hanya untuk `23505`.
- Kasir memasang ulang layar saat organisasi berganti sehingga keranjang, dialog bayar, struk, dan kunci idempotensi ter-reset.
- Tabel Pemasukan, Pengeluaran, dan Inventori dibungkus `Card`; formulir Pengeluaran dan Produk tampil sebagai `Dialog`.
- Mode Gabungan: Super Admin dan akun yang disetujui; menu Kasir tersedia di mode Gabungan.
- Transisi antarmuka (CSS murni, 120 sampai 200 ms, hanya opacity dan transform): dialog dan latarnya, perpindahan halaman, tabel dan kartu metrik saat data muncul, pesan status dan galat, tombol (umpan balik tekan), tautan menu, tab, baris tabel, produk dan baris keranjang di Kasir, serta panel sukses. Mengikuti `prefers-reduced-motion`; ada tes penjaga aturan gerak.

## [0.1.0] — 2026-11-25

### Ditambahkan

- **M1** Fondasi monorepo (web, shared, supabase), token desain, CI.
- **M2** Autentikasi, izin per organisasi (RLS), manajemen akun lewat Edge Function.
- **M3** Audit log append-only, organisasi, pengaturan.
- **M4** Produk, kategori, gambar produk (bucket privat).
- **M5** Inventori: buku besar stok, `adjust_stock`, status stok.
- **M7** Keuangan: sumber dana (termasuk dana bersama), pemasukan, pengeluaran multi sumber dana, pembalikan, nota.
- **M6** POS: `create_sale` (anti-ganda, oversell berizin), `void_sale`, kasir, riwayat, struk digital.
- **M8** Hitung uang fisik, tutup kas, selisih kas, arus kas, dashboard. _(teruji: basis data, konkurensi tutup kas, UI)_
- **M9** Laporan penjualan, keuangan, inventori, ekspor CSV. _(basis data teruji; layar laporan belum punya tes)_
- **M10** Fungsi data publik dan sakelar visibilitas teruji di basis data; aplikasi mobile Expo **belum pernah dijalankan**.
- **M11** Gerbang `public-api`, header keamanan CSP, panduan keamanan. _(belum dijalankan)_
- **M12** Dokumentasi: instalasi, deploy, keamanan, pengujian, panduan pengguna.

### Diperbaiki

- Batas tanggal WIB vs UTC pada daftar sesi kas di laporan keuangan.

- Deadlock antara penjualan dan pembatalan serentak (urutan kunci disamakan).
- Pesan error di dalam `<label>` merusak nama aksesibel select.
