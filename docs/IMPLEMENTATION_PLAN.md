# Wahidiyah Store — Implementation Plan

| Item | Isi |
|---|---|
| Versi | 0.1 (Phase 4: Implementation Planning) |
| Tanggal | 20 November 2026 |
| Dasar | PRD v0.2, UI/UX Specification v0.1, TECHNICAL_DESIGN.md, DATABASE_SCHEMA.md, API_DOCUMENTATION.md |
| Status | Disetujui melanjutkan ke Phase 5 sesuai instruksi pemilik produk ("lanjut terus, tanpa konfirmasi") |

## 1. Prinsip pelaksanaan

1. **Satu milestone pada satu waktu.** Setelah tiap milestone: jelaskan yang dibuat, daftar file berubah, jalankan tes, verifikasi fungsi, laporkan masalah yang diketahui.
2. **MVP dahulu**: P0 selesai sebelum P1; P2 tidak dikerjakan.
3. **Backend dahulu, UI kemudian** untuk setiap fitur: migrasi, RLS, RPC, tes basis data, baru UI.
4. **Tidak ada klaim selesai tanpa verifikasi** (tes lulus atau dijalankan langsung).
5. **Perubahan arsitektur besar** dihentikan dan dicatat di Decision Log sebelum dilanjutkan.
6. **Tidak ada data palsu di produksi**; data uji hanya lokal.
7. **Edit bertarget** pada file yang sudah ada (find-and-replace), bukan menulis ulang seluruh file, dan setiap laporan milestone mencantumkan file yang berubah serta file yang tidak disentuh.

## 2. Ringkasan milestone

| # | Milestone | Fokus | Bergantung pada |
|---|---|---|---|
| M1 | Fondasi proyek | Monorepo, tooling, CI, Supabase lokal, token desain | — |
| M2 | Autentikasi dan izin | Auth, profil, izin per organisasi, fungsi RLS, manajemen akun | M1 |
| M3 | Manajemen organisasi | Organisasi, pemilih organisasi, pengaturan, audit log dasar | M2 |
| M4 | Produk dan kategori | CRUD produk dan kategori, gambar | M3 |
| M5 | Inventori | Buku besar stok, penyesuaian, riwayat | M4 |
| M6 | POS dan transaksi penjualan | `create_sale`, `void_sale`, riwayat, struk digital | M5, M7 (bagian sesi kas) |
| M7 | Manajemen keuangan | Sumber dana, pemasukan, pengeluaran multi-sumber | M3 |
| M8 | Cash flow dan sesi kas | Buka/tutup kas, hitung fisik, selisih, cash flow | M6, M7 |
| M9 | Laporan | Lima laporan, per organisasi dan gabungan, ekspor | M5 sampai M8 |
| M10 | Aplikasi mobile publik | Expo, RPC publik, 7 layar | M6 sampai M9 (data) |
| M11 | Hardening keamanan | pgTAP penuh, rate limit, header, MFA Super Admin | M1 sampai M10 |
| M12 | Pengujian dan deployment | QA, platform test, deploy web, backend, mobile | M11 |

**Urutan eksekusi nyata.** Sesi kas dibutuhkan POS dan keuangan (transaksi ditolak saat kas tertutup). Maka bagian *dasar* sesi kas (`open_cash_session`, tabel `cash_sessions`, pemeriksaan sesi terbuka, tanpa layar tutup kas lengkap) dikerjakan di awal **M7**, lalu M6 dan M7 berjalan berurutan: **M4 → M5 → M7 (dengan dasar sesi kas) → M6 → M8**. Penomoran milestone tidak diubah agar sesuai urutan saran brief; urutan kerja ini dicatat di Decision Log (D-018).

---

## 3. Rincian milestone

### M1. Fondasi proyek

**Tujuan.** Kerangka proyek yang dapat dibangun, diuji, dan dijalankan lokal.

**Tugas**
- Inisialisasi monorepo `pnpm` sesuai struktur TECHNICAL_DESIGN Bagian 7.
- `apps/web` (Vite + React + TS + Tailwind + React Router + Lucide), `packages/shared`.
- Konfigurasi TypeScript ketat, ESLint, Prettier, Vitest.
- Token desain (warna, tipografi, radius, bayangan) ke Tailwind dan komponen dasar (Button, Input, Card, Dialog, Table, Badge, Skeleton).
- `supabase/` (config, folder migrasi, tes), skrip generate tipe.
- CI (lint, typecheck, tes, migrasi dari nol).
- `.env.example`, `.gitignore`, README awal.
- Verifikasi batas paket layanan dan backup `[TQ-3]`.

**Dependensi.** Repositori kosong atau yang sudah ada diperiksa dulu (aturan Phase 5: inspeksi sebelum menulis).

**Deliverable.** Repositori yang menjalankan `pnpm dev`, `pnpm test`, `pnpm typecheck`; Supabase lokal berjalan; CI hijau.

**Acceptance criteria**
- `pnpm install && pnpm typecheck && pnpm lint && pnpm test` lulus dari klon bersih.
- `supabase start` berjalan dan migrasi kosong dapat diterapkan.
- Halaman awal web tampil dengan token desain.
- Tidak ada rahasia di repositori.

**Pengujian.** Smoke build web; tes unit util uang; CI.

**Risiko.** Versi Node/pnpm berbeda antar perangkat → kunci versi.

---

### M2. Autentikasi dan izin

**Tujuan.** Login aman dan model izin per organisasi `[D-001]`.

**Tugas**
- Migrasi: enum, `profiles`, `organizations` (seed BTWP, BUWP), `organization_members`.
- Fungsi bantu `is_super_admin`, `org_level`, `can_view_org`, `has_perm`, `is_active_user`.
- RLS pada tabel tersebut.
- Edge Function `admin-user-management` (buat, nonaktifkan, aktifkan, atur ulang kata sandi); pendaftaran publik dimatikan.
- RPC `set_member_access`.
- Web: halaman Login (W-01), guard rute, sesi, logout, navigasi sadar izin, halaman Pengguna (W-17).
- Penyediaan akun Super Admin pertama lewat prosedur aman (skrip sekali jalan memakai rahasia lokal; tidak ada kredensial di repo).

**Dependensi.** M1.

**Deliverable.** Super Admin dapat login, membuat Admin, dan mengatur akses dan izin per organisasi.

**Acceptance criteria**
- Pengguna nonaktif tidak dapat login dan semua kueri ditolak.
- Admin tanpa baris akses ke organisasi X tidak dapat membaca data organisasi X lewat API langsung.
- `view` tidak dapat memuat izin tulis (ditolak `VALIDATION_ERROR`).
- Menu hanya menampilkan item sesuai izin.

**Pengujian.** pgTAP untuk fungsi bantu dan RLS; tes unit guard; uji manual alur Login dan Pengguna.

**Risiko.** Kebocoran akses lintas organisasi → pgTAP wajib untuk setiap kebijakan baru; kunci `service_role` bocor → hanya di Edge Function.

---

### M3. Manajemen organisasi

**Tujuan.** Konteks organisasi di seluruh aplikasi.

**Tugas**
- Pemilih organisasi (top bar), konteks organisasi, mode Gabungan untuk Super Admin.
- Halaman Pengaturan Organisasi (W-18) dan Pengaturan Sistem dasar (W-19: kerangka tab).
- `audit_logs` (tabel, trigger penolak ubah/hapus, fungsi tulis) dan halaman Audit Log hanya-baca.
- `app_settings`.

**Dependensi.** M2.

**Deliverable.** Aplikasi memahami organisasi aktif; audit log dasar berjalan.

**Acceptance criteria**
- Admin hanya melihat organisasi yang diizinkan di pemilih.
- Entri audit tidak dapat diubah atau dihapus oleh peran mana pun lewat API.
- Perubahan izin (M2) kini tercatat di audit log.

**Pengujian.** pgTAP untuk append-only; tes komponen pemilih organisasi.

**Risiko.** Ketergantungan konteks organisasi di semua layar → satu provider konteks.

---

### M4. Produk dan kategori

**Tujuan.** Katalog produk per organisasi.

**Tugas**
- Migrasi `categories`, `products` (termasuk `stock_qty`, `low_stock_threshold`), indeks, RLS, *column privilege* `stock_qty`.
- Bucket `product-images` dan kebijakan storage.
- Web: Produk (W-04), Form Produk (W-05), Kategori (W-06); unggah gambar dengan validasi.

**Dependensi.** M3.

**Deliverable.** Admin berizin dapat mengelola produk dan kategori.

**Acceptance criteria**
- `stock_qty` tidak dapat diubah lewat API langsung.
- Produk nonaktif tidak muncul di daftar aktif; produk dengan riwayat tidak dapat dihapus (tidak ada DELETE).
- Harga berubah tidak mengubah data lain (diuji lagi di M6).
- Admin tanpa `product.manage` hanya membaca.

**Pengujian.** pgTAP (RLS, column privilege); tes unit validasi form; uji manual unggah gambar.

**Risiko.** Unggahan file tidak valid → batas tipe dan ukuran di klien dan storage.

---

### M5. Inventori

**Tujuan.** Stok akurat dan terlacak.

**Tugas**
- Migrasi `stock_movements` (append-only, check tanda), RPC `adjust_stock`.
- Web: Inventori (W-07), dialog Sesuaikan, Pergerakan Stok (W-08), status Tersedia/Menipis/Habis (ambang `[QD-1]`).
- View `v_stock_status`.

**Dependensi.** M4.

**Deliverable.** Penambahan, pengurangan, dan penyesuaian stok dengan riwayat.

**Acceptance criteria**
- `stock_out` tidak dapat membuat stok negatif.
- Setiap perubahan stok menghasilkan satu baris pergerakan dengan `balance_after` benar.
- `stock_movements` tidak dapat diubah atau dihapus.
- `stock_qty` = Σ `quantity_delta` setelah rangkaian operasi acak (uji properti).

**Pengujian.** pgTAP; tes properti stok; uji manual alur Flow E.

**Risiko.** Selisih cache vs buku besar → `check_integrity()` dibangun bertahap sejak M5.

---

### M7. Manajemen keuangan (termasuk dasar sesi kas)

**Tujuan.** Pencatatan pemasukan dan pengeluaran multi-sumber dana tanpa mencampur modal dan pendapatan.

**Tugas**
- Migrasi: `cash_sessions` (+ indeks parsial satu sesi terbuka), `fund_sources` (+ seed), `expense_categories` (+ seed), `cash_transactions`, `cash_transaction_allocations` (+ trigger penjumlahan dan validasi sumber dana).
- RPC: `open_cash_session` (dasar), `record_income`, `record_expense`, `reverse_cash_transaction`.
- View `v_fund_balances`.
- Web: Pemasukan (W-11), Pengeluaran (W-12), Form Pengeluaran dengan penghitung Sisa (W-13), Sumber Dana, kelola kategori pengeluaran, unggah nota (bucket `receipts`).
- Sesi kas dasar: tombol Buka Kas (Super Admin), chip status di top bar.

**Dependensi.** M3 (M5 tidak wajib).

**Deliverable.** Pengeluaran dengan alokasi satu atau beberapa sumber dana, saldo per sumber dana benar.

**Acceptance criteria** (dari PRD Bagian 12)
- Pengeluaran Rp150.000 = Rp50.000 modal awal + Rp100.000 hasil penjualan tersimpan; saldo tiap sumber turun sesuai alokasi.
- Total alokasi ≠ nominal → `ALLOCATION_MISMATCH`; alokasi melebihi saldo → `INSUFFICIENT_FUND`; tidak ada data tersimpan.
- Modal awal Rp1.000.000 tanpa penjualan: pendapatan penjualan = 0 dan hasil operasional = 0.
- Sesi kas tertutup → semua pencatatan ditolak (`SESSION_CLOSED`).
- Pembalikan membuat header pembalik dan tidak mengubah header asli.
- Dua pengeluaran paralel pada sumber dana yang sama tidak dapat sama-sama lolos bila total melebihi saldo (uji konkurensi).

**Pengujian.** pgTAP lengkap untuk skenario keuangan; uji konkurensi dengan dua koneksi; tes unit penghitung alokasi di UI.

**Risiko.** Kesalahan pembulatan → hanya `numeric`; deadlock kunci sumber dana → urutan kunci tetap `ORDER BY id`.

---

### M6. POS dan transaksi penjualan

**Tujuan.** Kasir cepat dengan transaksi atomik.

**Tugas**
- Migrasi `transactions`, `transaction_items`, `receipt_counters`, indeks.
- RPC `create_sale` (algoritma TECHNICAL_DESIGN 4.1), `void_sale`.
- Web: Kasir (W-03) tablet-first, dialog Pembayaran, keadaan kas tertutup, oversell berizin, kunci idempotency di klien, Riwayat Transaksi (W-09), Detail Transaksi (W-10), struk digital opsional `[D-008]`.
- Pintasan keyboard dan target sentuh 48 px.

**Dependensi.** M5 (stok), M7 (sesi kas dan sumber dana `sales_proceeds`).

**Deliverable.** Transaksi tunai end-to-end, pembatalan terdokumentasi.

**Acceptance criteria** (dari PRD Bagian 12)
- Transaksi sah: stok berkurang, kas masuk tercatat di `sales_proceeds`, kembalian benar.
- Harga dimanipulasi di klien → server memakai harga database.
- Stok kurang tanpa `pos.oversell` → ditolak tanpa data tersimpan; dengan izin dan alasan → tersimpan dengan flag dan audit.
- Permintaan ganda dengan kunci sama → satu transaksi.
- Pembatalan oleh `pos.void`: stok kembali, `sale_void` tercatat, riwayat asli utuh; ditolak bila dana tidak cukup `[D-013]`.
- Kas tertutup → POS terkunci dan RPC menolak.
- 20 transaksi paralel pada produk yang sama tidak menghasilkan stok yang salah (uji konkurensi).

**Pengujian.** pgTAP; uji konkurensi dan idempotency; tes komponen keranjang dan pembayaran; uji manual di tablet.

**Risiko.** Kinerja POS di jaringan lambat → ukuran payload kecil, indikator proses jelas, tidak ada retry otomatis tanpa kunci yang sama.

---

### M8. Cash flow dan alokasi sumber dana

**Tujuan.** Penutupan kas dan arus kas yang dapat direkonsiliasi `[D-009]`.

**Tugas**
- RPC `submit_cash_count`, `close_cash_session`; `count_adjustment` ke `cash_variance`.
- View `v_org_cash_summary`.
- Web: Sesi Kas (W-14b) dengan alur hitung fisik, dialog konfirmasi, riwayat sesi; Dashboard Cash Flow (W-14); kartu keuangan di Dashboard (W-02).
- Dashboard utama lengkap (W-02) dengan filter organisasi dan tanggal.

**Dependensi.** M6, M7.

**Deliverable.** Siklus buka, jual, belanja, hitung fisik, tutup berjalan dengan selisih tercatat.

**Acceptance criteria**
- Saldo sistem Rp500.000, uang fisik Rp490.000: selisih −Rp10.000 tercatat sebagai adjustment `cash_variance`, transaksi asli tidak berubah, saldo awal sesi berikutnya Rp490.000.
- Hanya Super Admin yang dapat membuka dan menutup; Admin `cash.count` hanya mengirim hitungan.
- Penutupan menunggu transaksi yang sedang berjalan (kunci sesi).
- Saldo akhir = saldo awal + masuk − keluar untuk setiap sesi (uji integritas).

**Pengujian.** pgTAP; uji konkurensi tutup kas vs penjualan; `check_integrity()` pada skenario campuran.

**Risiko.** Salah input uang fisik → konfirmasi bertahap dan riwayat adjustment tidak terhapus.

---

### M9. Laporan

**Tujuan.** Laporan transparan per organisasi dan gabungan.

**Tugas**
- RPC `report_sales`, `report_finance`, `report_cashflow`, `report_expenses`, `report_inventory` (invoker).
- Web: Laporan Penjualan (W-16), Keuangan (W-15), Cash Flow, Pengeluaran, Inventori; filter tanggal, organisasi, sesi.
- Ekspor CSV dan PDF (P1).

**Dependensi.** M5 sampai M8.

**Deliverable.** Lima laporan dengan angka konsisten terhadap buku besar.

**Acceptance criteria**
- Laporan BTWP hanya berisi data BTWP, BUWP hanya BUWP; gabungan = jumlah keduanya tanpa penghitungan ganda dana bersama.
- Pendapatan penjualan tidak memuat modal awal atau dana tambahan.
- Transaksi dibatalkan tampil sebagai reversal.
- Admin tanpa `report.view` atau `finance.view` tidak melihat bagian terkait.
- Angka laporan sama dengan hitungan independen dari data uji (uji rekonsiliasi).

**Pengujian.** pgTAP; tes data uji terkontrol; uji manual ekspor.

**Risiko.** Kinerja agregat pada data besar → indeks, batas rentang 366 hari.

---

### M10. Aplikasi mobile publik

**Tujuan.** Monitoring publik Android dan iOS, read-only `[PUB-*]`.

**Tugas**
- Migrasi `visibility_settings` (seed true `[D-003]`), RPC `set_visibility`, RPC `public_*`.
- Web: pengaturan Visibilitas Publik dengan pratinjau.
- `apps/mobile` (Expo): tab Beranda, Organisasi, Penjualan, Stok, Info; grafik dan daftar; status loading, kosong, offline, error; cache data terakhir.
- Klien `anon` tanpa sesi; tidak ada rahasia di bundle.

**Dependensi.** Data dari M6 sampai M9.

**Deliverable.** Aplikasi mobile berjalan di emulator Android dan iOS (perangkat nyata bila tersedia) dengan data publik.

**Acceptance criteria**
- Aplikasi terbuka tanpa layar login.
- Permintaan langsung ke tabel dari klien publik ditolak.
- Kategori yang dimatikan Super Admin hilang dari mobile tanpa rilis ulang.
- Stok negatif tampil sebagai "Habis", bukan angka negatif.
- Tidak ada nama penginput, nomor struk, atau rincian pengeluaran di respons mana pun.

**Pengujian.** pgTAP untuk `anon`; tes komponen layar; uji platform Android dan iOS; uji jaringan terputus.

**Risiko.** Kompatibilitas platform → verifikasi di platform nyata, bukan hanya build sukses; penolakan toko aplikasi → siapkan kebijakan privasi dan deskripsi data.

---

### M11. Hardening keamanan

**Tujuan.** Menutup celah sebelum rilis.

**Tugas**
- Suite pgTAP lengkap: RLS semua tabel × peran, hak `anon`, append-only, constraint.
- `public-api` (rate limiting + cache); header keamanan Vercel (CSP dll.).
- MFA untuk Super Admin; kebijakan sesi dan kata sandi.
- Pemindaian dependensi dan rahasia di CI; tinjauan hak `EXECUTE` semua fungsi.
- Uji penetrasi ringan: manipulasi harga, ID organisasi lain, replay, injeksi input.

**Dependensi.** M1 sampai M10.

**Deliverable.** Laporan temuan keamanan dan perbaikannya.

**Acceptance criteria**
- Seluruh skenario keamanan PRD (isolasi organisasi, batas data publik, permintaan tanpa izin, duplikasi) lulus.
- Tidak ada rahasia di bundle web atau mobile (diperiksa otomatis).
- `check_integrity()` kosong pada seluruh data uji.

**Pengujian.** pgTAP, tes keamanan terpisah, pemindaian otomatis.

**Risiko.** Temuan kritis menunda rilis → klaim siap produksi tidak dibuat bila masih ada bug kritis.

---

### M12. Pengujian dan deployment

**Tujuan.** Rilis terverifikasi.

**Tugas**
- Rencana dan hasil uji: unit, integrasi, 10 skenario bisnis PRD, keamanan, platform (desktop, tablet, Android, iOS, ukuran layar, jaringan terputus).
- Deploy backend (migrasi ke produksi, konfigurasi RLS dan fungsi, backup) dan web (Vercel, domain, env).
- Build mobile lewat EAS; uji internal dan TestFlight; persiapan pengajuan toko.
- Dokumentasi akhir (Phase 8).

**Dependensi.** M11.

**Deliverable.** Web dan backend produksi aktif; build mobile siap uji internal dan pengajuan.

**Acceptance criteria**
- Autentikasi dan RLS terverifikasi di produksi.
- Semua skenario PRD lulus di lingkungan staging.
- Publikasi toko hanya dinyatakan setelah dikonfirmasi.

**Pengujian.** Regresi penuh; smoke test produksi.

**Risiko.** Proses review App Store dan Play Store memakan waktu; akun toko belum siap → mulai lebih awal.

---

## 4. Jalur kritis dan jadwal relatif

```
M1 → M2 → M3 → M4 → M5 → M7 → M6 → M8 → M9 → M10 → M11 → M12
```

| Tahap | Ukuran relatif | Catatan |
|---|---|---|
| M1 sampai M3 | Kecil sampai sedang | Fondasi dan izin; kunci kualitas RLS |
| M4, M5 | Sedang | CRUD dan buku besar stok |
| M7, M6, M8 | **Terbesar** | Inti bisnis; konkurensi dan integritas |
| M9 | Sedang | Bergantung kebenaran buku besar |
| M10 | Sedang | Dua platform, uji platform nyata |
| M11, M12 | Sedang | Tidak boleh dipangkas |

Estimasi waktu dalam hari atau minggu tidak diberikan karena belum ada data kapasitas pengembang; akan ditentukan pemilik proyek.

## 5. Decision Log lanjutan

| ID | Topik | Keputusan | Status |
|---|---|---|---|
| D-018 | Urutan kerja | M4 → M5 → M7 (dengan dasar sesi kas) → M6 → M8, karena POS dan keuangan membutuhkan sesi kas | Working decision |
| D-019 | Gaya perubahan kode | Edit bertarget pada file yang ada; laporan milestone mencantumkan file berubah dan file yang tidak disentuh | Preferensi pemilik produk |
| D-020 | Alur persetujuan | Lanjut antar fase tanpa meminta konfirmasi setiap fase; keputusan baru tetap dicatat di Decision Log | Instruksi pemilik produk (20 Nov 2026) |

## 6. Risiko lintas milestone

| Risiko | Mitigasi |
|---|---|
| Kesalahan RLS membocorkan data | pgTAP wajib tiap tabel; peninjauan hak `EXECUTE` |
| Kesalahan keuangan (alokasi, saldo) | Constraint database, `check_integrity()`, uji konkurensi |
| Gambar referensi belum ada | Token desain dapat disesuaikan di akhir tanpa mengubah logika |
| Akun layanan (Supabase, Vercel, Expo, toko aplikasi) belum siap | Daftar prasyarat di M1; deploy ditunda sampai akun siap |
| Lingkup merayap | P2 tidak dikerjakan; perubahan lingkup dicatat di Decision Log |
