# Wahidiyah Store — Testing Report

Laporan ini jujur tentang apa yang **sudah** dan **belum** diuji. Aplikasi **belum dapat dinyatakan siap produksi**.

## 1. Sudah dijalankan dan lulus (terakhir terverifikasi penuh sebelum M8)

| Paket | Tes | Cakupan |
|---|---|---|
| `packages/shared` | 21 | Util uang (tanpa floating point), izin |
| `packages/backend-tests` | 311 | RLS, constraint, RPC, buku besar append-only, audit, penjualan, pembatalan, stok, keuangan, uji properti (PGlite) + **9 sampai 16 tes konkurensi di Postgres sungguhan** |
| `apps/web` | 205 | Komponen, halaman, guard izin, logika kasir/alokasi |

Juga lulus: ESLint, TypeScript, Prettier, build web, pemeriksaan rahasia pada bundle.

**Uji mutasi** (menyisipkan kelemahan sengaja untuk memastikan tes mendeteksinya) dilakukan pada M2 sampai M7: RLS dibuka, hak `anon` ditambah, validasi dihapus, kunci baris dihapus, indeks unik dihapus, urutan kunci dibalik, dan lainnya. Semuanya terdeteksi (dua mutasi sempat lolos karena pertahanan berlapis; tes ditambah).

**Bug nyata yang ditemukan oleh uji konkurensi:** deadlock antara `create_sale` dan `void_sale` (urutan kunci berbeda). Sudah diperbaiki dan diuji ulang.

## 2. Ditulis tetapi BELUM diverifikasi penuh

| Bagian | Status |
|---|---|
| M8 basis data (tutup kas, hitung fisik, arus kas, dashboard) | 20 tes PGlite lulus saat ditulis; belum ada uji konkurensi tutup kas vs penjualan |
| M8 web (Sesi Kas, Cash Flow, Dashboard) | Tes ditulis; **satu tes gagal** pada eksekusi terakhir karena salah ekspektasi tes (sudah dikoreksi, belum dijalankan ulang) |
| M9 laporan (migrasi dan UI) | **Tidak pernah dijalankan.** Tidak ada tes |
| M10 data publik (migrasi), panel visibilitas | **Tidak pernah dijalankan.** Tidak ada tes |
| Aplikasi mobile (`apps/mobile`) | **Tidak pernah dijalankan atau dikompilasi.** Tanpa emulator, tanpa perangkat, versi paket belum dikunci |
| `public-api`, CSP di `vercel.json`, workflow CI baru | Tidak pernah dijalankan; CSP dapat memblokir sumber daya jika ada yang terlewat |

Karena migrasi M9 dan M10 belum pernah diterapkan, **ada risiko kesalahan sintaks SQL yang menghentikan seluruh rantai migrasi**. Jalankan `pnpm test` sebelum apa pun.

## 3. Belum dilakukan sama sekali

- Uji platform Android dan iOS (perangkat nyata, ukuran layar, jaringan terputus).
- Uji terhadap proyek Supabase sungguhan (Auth, Storage, Edge Function, perilaku RLS di PostgreSQL versi Supabase). Tes konkurensi memakai Postgres 18 beta dari paket npm.
- Uji tampilan di browser dan aksesibilitas pembaca layar.
- Uji beban.
- Uji penetrasi terhadap sistem ter-deploy.
- Deploy ke Vercel, Supabase, dan toko aplikasi.

## 4. Skenario bisnis PRD dan status

| # | Skenario | Status |
|---|---|---|
| 1 | Admin menjual produk | Teruji (DB dan UI) |
| 2 | Stok tidak cukup | Teruji |
| 3 | Pengeluaran dari modal awal saja | Teruji |
| 4 | Pengeluaran dari hasil penjualan saja | Teruji |
| 5 | Pengeluaran multi sumber dana | Teruji (DB, UI, konkurensi) |
| 6 | Alokasi tidak sama dengan total | Teruji |
| 7 | Admin mengakses data organisasi lain | Teruji (RLS) |
| 8 | Mobile publik mengakses detail privat | Teruji untuk hak `anon` pada tabel (M2 sampai M7); fungsi `public_*` belum diuji |
| 9 | Transaksi dibatalkan | Teruji |
| 10 | Laporan terpisah dan gabungan | **Belum diuji** (M9) |

## 5. Langkah verifikasi yang disarankan

1. `pnpm install && pnpm test` (periksa hasil M8 sampai M10, perbaiki bila perlu).
2. Tambahkan tes PGlite untuk `report_*` dan `public_*`, termasuk tes bahwa `anon` hanya dapat memanggil `public_*` dan bahwa sakelar visibilitas bekerja.
3. Tulis uji konkurensi `close_cash_session` vs penjualan serentak.
4. Jalankan aplikasi mobile di emulator, kunci versi, dan uji di perangkat.
5. Terapkan ke Supabase staging dan jalankan daftar periksa `DEPLOYMENT_GUIDE.md`.
