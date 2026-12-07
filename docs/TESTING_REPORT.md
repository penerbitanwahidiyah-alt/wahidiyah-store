# Wahidiyah Store — Testing Report

Laporan ini jujur tentang apa yang **sudah** dan **belum** diuji. Aplikasi **belum dapat dinyatakan siap produksi**.

## 1. Sudah dijalankan dan lulus (verifikasi akhir)

| Paket | Tes | Cakupan |
|---|---|---|
| `packages/shared` | 24 | Util uang (tanpa floating point), izin |
| `packages/backend-tests` | 387 | RLS, constraint, RPC, buku besar append-only, audit, penjualan, pembatalan, stok, keuangan, tutup kas, dashboard, **laporan**, **fungsi publik**, uji properti (PGlite) dan **17 tes konkurensi di Postgres sungguhan** |
| `apps/web` | 242 | Komponen, halaman, guard izin, logika kasir/alokasi, sesi kas, cash flow, dashboard |

Juga lulus: ESLint (0 error), TypeScript, Prettier, build web, pemeriksaan rahasia pada bundle.

**Uji mutasi** (menyisipkan kelemahan sengaja untuk memastikan tes mendeteksinya) dilakukan pada M2 sampai M8: RLS dibuka, hak `anon` ditambah, validasi dihapus, kunci baris dihapus (termasuk kunci `FOR UPDATE` pada tutup kas), indeks unik dihapus, urutan kunci dibalik, dan lainnya. Semuanya terdeteksi (beberapa sempat lolos karena pertahanan berlapis; tes ditambah). Mutasi **belum** dilakukan pada M9 dan M10.

**Bug nyata yang ditemukan oleh pengujian, dan sudah diperbaiki:**
1. Deadlock antara `create_sale` dan `void_sale` (urutan kunci berbeda), ditemukan uji konkurensi nyata.
2. `report_finance` membandingkan tanggal WIB dengan batas waktu UTC sehingga daftar sesi kas bisa kosong setelah 17.00 UTC. Ada tes deterministik yang gagal pada kode lama dan lulus pada perbaikan.
3. Pesan error di dalam `<label>` merusak nama aksesibel select.

**Perubahan terbaru (Milestone 11, semua teruji):** akses mode Gabungan per akun (`set_combined_access`, mutasi pada cek Super Admin, filter target, audit, dan batas keuangan gabungan semuanya terdeteksi), CORS multi-origin dan klasifikasi galat Edge Function (fungsi murni), Kasir lintas organisasi dengan checkout per organisasi dan reset saat organisasi berganti, `seed.sql` idempoten (dijalankan dua kali di PGlite).

## 2. Ditulis tetapi BELUM diverifikasi

| Bagian | Status |
|---|---|
| Aplikasi mobile (`apps/mobile`) | **Tidak pernah dijalankan atau dikompilasi.** Tanpa emulator, tanpa perangkat, versi paket belum dikunci. Logikanya (cache, filter, layar) tidak punya tes |
| Layar web Laporan (`ReportsPage`) dan ekspor CSV | Tidak punya tes (hanya rute yang diuji). Fungsi basis datanya teruji |
| Panel Visibilitas Publik di web | Hanya diuji tidak merusak halaman Pengaturan (dengan layanan palsu); fungsi `set_visibility` di basis data teruji |
| `public-api` (Edge Function), CSP di `vercel.json`, workflow CI baru | Tidak pernah dijalankan; CSP dapat memblokir sumber daya yang terlewat |
| Edge Function `admin-user-management` | Logika murni (CORS, klasifikasi galat, diagnostik) teruji; **pemanggilan ke Supabase Auth Admin API dan respons CORS nyata di peramban belum** |
| Kasir lintas organisasi di Supabase nyata | Diuji dengan layanan palsu; pemisahan checkout dan perilaku sebagian-gagal belum dicoba terhadap basis data sungguhan |
| Dialog untuk formulir Pengeluaran dan Produk | Teruji di jsdom; tampilan visual (latar kosong di balik dialog) belum dilihat di peramban |

## 3. Belum dilakukan sama sekali

- Uji platform Android dan iOS (perangkat nyata, ukuran layar, jaringan terputus).
- Uji terhadap proyek Supabase sungguhan (Auth, Storage, Edge Function, perilaku RLS di versi PostgreSQL Supabase). Tes konkurensi memakai Postgres 18 beta dari paket npm, dan tes lain memakai PGlite.
- Uji tampilan di browser dan pembaca layar.
- Uji beban.
- Uji penetrasi terhadap sistem ter-deploy.
- Deploy ke Vercel, Supabase, dan toko aplikasi.

## 4. Skenario bisnis PRD

| # | Skenario | Status |
|---|---|---|
| 1 | Admin menjual produk | Teruji (DB dan UI) |
| 2 | Stok tidak cukup | Teruji |
| 3 | Pengeluaran dari modal awal saja | Teruji |
| 4 | Pengeluaran dari hasil penjualan saja | Teruji |
| 5 | Pengeluaran multi sumber dana | Teruji (DB, UI, konkurensi) |
| 6 | Alokasi tidak sama dengan total | Teruji |
| 7 | Admin mengakses data organisasi lain | Teruji (RLS) |
| 8 | Mobile publik mengakses detail privat | Teruji di basis data: `anon` tanpa hak tabel, fungsi publik hanya agregat tanpa ID/nama/nomor struk. Aplikasi mobile belum diuji |
| 9 | Transaksi dibatalkan | Teruji |
| 10 | Laporan terpisah dan gabungan | Teruji di basis data (gabungan = jumlah organisasi, modal terpisah dari pendapatan, pembalikan menetralkan); UI laporan belum |

## 5. Langkah verifikasi yang disarankan

1. Jalankan aplikasi mobile di emulator, kunci versi paket, dan uji di perangkat Android dan iOS.
2. Tulis tes komponen untuk `ReportsPage`, `VisibilityPanel`, dan util CSV.
3. Jalankan mutasi pada M9 dan M10 (mis. membuka `visibility_settings` untuk `anon`, menghapus pengecekan `report.view`).
4. Jalankan suite basis data terhadap PostgreSQL versi yang sama dengan Supabase.
5. Terapkan ke Supabase staging dan jalankan daftar periksa `DEPLOYMENT_GUIDE.md`.
6. Lakukan uji penetrasi dan uji pemulihan backup sebelum produksi.
