# Changelog

Semua perubahan penting. Versi 0.x belum dinyatakan siap produksi (lihat `docs/TESTING_REPORT.md`).

## [0.1.0] — 2026-11-25

### Ditambahkan

- **M1** Fondasi monorepo (web, shared, supabase), token desain, CI.
- **M2** Autentikasi, izin per organisasi (RLS), manajemen akun lewat Edge Function.
- **M3** Audit log append-only, organisasi, pengaturan.
- **M4** Produk, kategori, gambar produk (bucket privat).
- **M5** Inventori: buku besar stok, `adjust_stock`, status stok.
- **M7** Keuangan: sumber dana (termasuk dana bersama), pemasukan, pengeluaran multi sumber dana, pembalikan, nota.
- **M6** POS: `create_sale` (anti-ganda, oversell berizin), `void_sale`, kasir, riwayat, struk digital.
- **M8** Hitung uang fisik, tutup kas, selisih kas, arus kas, dashboard. _(UI belum diverifikasi penuh)_
- **M9** Laporan penjualan, keuangan, inventori, ekspor CSV. _(belum dijalankan)_
- **M10** Fungsi data publik, sakelar visibilitas, aplikasi mobile Expo. _(belum dijalankan)_
- **M11** Gerbang `public-api`, header keamanan CSP, panduan keamanan. _(belum dijalankan)_
- **M12** Dokumentasi: instalasi, deploy, keamanan, pengujian, panduan pengguna.

### Diperbaiki

- Deadlock antara penjualan dan pembatalan serentak (urutan kunci disamakan).
- Pesan error di dalam `<label>` merusak nama aksesibel select.
