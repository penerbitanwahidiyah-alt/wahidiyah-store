# Wahidiyah Store — Technical Design

| Item | Isi |
|---|---|
| Versi | 0.1 (Phase 3: Technical Design) |
| Tanggal | 20 November 2026 |
| Dasar | PRD v0.2, UI/UX Specification v0.1 |
| Dokumen terkait | DATABASE_SCHEMA.md (ERD, tabel, RLS), API_DOCUMENTATION.md (RPC) |
| Status | Disetujui melanjutkan ke Phase 4 sesuai instruksi pemilik produk ("lanjut terus, tanpa konfirmasi") |

## 0. Keputusan teknis baru (Decision Log lanjutan)

Keputusan di bawah adalah *working decision* yang mengisi celah desain tanpa mengubah keputusan bisnis D-001 sampai D-010. Bila ada yang tidak sesuai, dapat direvisi sebelum Milestone terkait dikerjakan.

| ID | Topik | Keputusan | Alasan | Modul terdampak |
|---|---|---|---|---|
| D-011 | Selisih kas fisik | Ditampung di sumber dana sistem `cash_variance` per organisasi; tidak mengubah saldo sumber dana lain; dilaporkan terpisah dari hasil operasional | Menjaga modal, penjualan, dan dana tambahan tetap bersih | Keuangan, Laporan |
| D-012 | Dana bersama | Setiap catatan kas dimiliki **satu organisasi pemegang kas**; alokasi boleh ke dana bersama; pengeluaran dibebankan **sekali** pada organisasi pencatat dan diberi penanda dana bersama; saldo dana bersama dihitung lintas organisasi dan tampil sekali di laporan gabungan | Menjawab `[Q-1]` dan mencegah penghitungan ganda `[A-6]` | Keuangan, Laporan |
| D-013 | Pembatalan saat dana tidak cukup | `void_sale` ditolak (`INSUFFICIENT_FUND`) bila saldo Hasil Penjualan organisasi kurang dari nilai transaksi; Super Admin menyelesaikan dengan membalik pengeluaran terkait terlebih dahulu | Mencegah saldo sumber dana negatif | POS, Keuangan |
| D-014 | Akses data publik | Hanya lewat fungsi `public_*`; gerbang *rate limiting* dan cache lewat Edge Function sebagai hardening (Milestone 11) | `[PUB-5, SEC-11]` | Mobile, Keamanan |
| D-015 | Stok | Kolom `products.stock_qty` sebagai cache yang hanya diubah RPC, dengan buku besar `stock_movements` sebagai sumber kebenaran dan pemeriksaan `check_integrity()` | Kecepatan POS dan keterlacakan | POS, Inventori |
| D-016 | Pembaruan data mobile | Polling saat layar aktif dan *pull-to-refresh*; tanpa Realtime | Tidak membuka kanal langsung ke tabel sensitif | Mobile |
| D-017 | Manajemen akun | Pembuatan dan penonaktifan akun lewat Edge Function server dengan `service_role`; pendaftaran publik dimatikan | `[AUTH-2, SEC-4]` | Autentikasi |

---

## 1. Validasi teknologi

| Teknologi | Cocok untuk | Catatan validasi |
|---|---|---|
| React + TypeScript + Vite + Tailwind + React Router + Lucide | Web operasional, kasir tablet | Sesuai kebutuhan; tim sudah familiar |
| React Native + Expo (TypeScript) | Mobile publik Android dan iOS, read-only | Cukup; tidak butuh modul native khusus |
| Supabase (PostgreSQL, Auth, RLS, RPC, Storage, Edge Functions) | Backend bersama | Mendukung transaksi atomik via fungsi database, RLS, dan `unique nulls not distinct` (PostgreSQL 15 atau lebih baru) |
| Vercel | Hosting web | Cocok untuk SPA statis; header keamanan dapat diatur |
| Expo EAS | Build dan rilis mobile | Perlu akun Expo; akun Apple Developer dan Google Play Developer untuk rilis toko |

**Hal yang harus diverifikasi sebelum Milestone 1** (bergantung paket layanan saat ini, belum diverifikasi di dokumen ini): kebijakan jeda proyek pada paket gratis Supabase, ketersediaan backup harian dan *point-in-time recovery*, batas Edge Function, serta biaya akun toko aplikasi. Hasil verifikasi dicatat saat Milestone 1.

**Penyesuaian terhadap usulan awal**

- Monorepo `pnpm workspaces` agar tipe dan validasi dipakai bersama web dan mobile.
- Validasi skema memakai `zod` di paket bersama.
- Tidak ada ORM tambahan; klien `supabase-js` dengan tipe hasil generate.

## 2. Arsitektur sistem

### 2.1 Diagram

```
                    ┌──────────────────────────┐
                    │        PENGGUNA          │
                    └───┬──────────────────┬───┘
         Admin / Super Admin│                │Pemantau publik
                            ▼                ▼
┌────────────────────────────┐   ┌────────────────────────────┐
│ WEB (React + Vite)         │   │ MOBILE (Expo, RN)          │
│ Vercel                     │   │ Android + iOS              │
│ login, POS, keuangan, ...  │   │ tanpa login, read-only     │
│ kunci: anon + JWT pengguna │   │ kunci: anon saja           │
└──────────────┬─────────────┘   └──────────────┬─────────────┘
               │ HTTPS                          │ HTTPS
               ▼                                ▼
┌──────────────────────────────────────────────────────────────────┐
│ SUPABASE                                                         │
│  Auth (JWT) ─ PostgREST/RPC ─ Storage ─ Edge Functions           │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │ PostgreSQL                                                 │  │
│  │  RLS + fungsi SECURITY DEFINER (create_sale, record_*, ...)│  │
│  │  fungsi public_* (agregat)  ·  trigger audit               │  │
│  └────────────────────────────────────────────────────────────┘  │
│  Edge: admin-user-management (service_role, server-only)         │
│        public-api (P1: rate limit + cache untuk mobile)          │
└──────────────────────────────────────────────────────────────────┘
```

### 2.2 Arsitektur web

- SPA React; routing sesuai sitemap UI/UX Bagian 1.2.
- Lapisan: `routes` → `features/*` (UI + hooks) → `services` (panggilan Supabase) → `packages/shared` (tipe, zod, util uang).
- **Logika bisnis dan perhitungan keuangan tidak ada di komponen UI**; total keranjang dihitung di klien hanya untuk tampilan, sedangkan nilai sah dihitung ulang server di `create_sale`.
- State server memakai TanStack Query (cache, retry aman untuk operasi baca; operasi tulis tidak diulang otomatis).
- Guard rute berdasarkan peran dan izin untuk tampilan saja; penegakan ada di backend `[AUTH-4]`.
- Kunci idempotency dibuat per percobaan *checkout* di klien dan dipertahankan sampai sukses atau gagal definitif.

### 2.3 Arsitektur mobile

- Expo (TypeScript), React Navigation dengan lima tab sesuai UI/UX.
- Satu klien Supabase dengan kunci `anon` tanpa sesi pengguna; hanya memanggil RPC `public_*` (atau `public-api` setelah hardening).
- Tanpa penyimpanan kredensial, tanpa token, tanpa modul native pihak ketiga yang tidak perlu.
- Cache lokal ringan untuk data terakhir (tampilan offline "Menampilkan data terakhir").
- Verifikasi kompatibilitas pada perangkat nyata atau emulator Android dan iOS, bukan hanya kompilasi `[Phase 5]`.

### 2.4 Arsitektur backend dan komunikasi basis data

- Klien tidak memakai koneksi basis data langsung; semuanya lewat PostgREST (`rpc` dan tabel yang diizinkan).
- Operasi yang mengubah stok atau kas **hanya** lewat fungsi database sehingga satu panggilan = satu transaksi basis data (semua atau tidak sama sekali).
- Edge Functions hanya untuk hal yang butuh kunci server (`admin-user-management`) atau perlindungan tambahan (`public-api`).

### 2.5 Lingkungan dan deployment

| Lingkungan | Web | Backend | Mobile |
|---|---|---|---|
| Lokal | `vite dev` | `supabase start` | Expo dev client |
| Staging | Vercel Preview | Proyek Supabase staging | EAS profil `preview` |
| Production | Vercel Production + domain | Proyek Supabase production | EAS profil `production` → toko aplikasi |

CI (GitHub Actions): lint, typecheck, uji unit, migrasi dari nol + pgTAP, dan build web pada setiap PR. Deploy produksi hanya dari cabang utama setelah CI hijau. Rilis toko aplikasi hanya diklaim berhasil setelah dikonfirmasi `[Phase 7]`.

## 3. Autentikasi dan otorisasi

### 3.1 Autentikasi

- Supabase Auth, email dan kata sandi. **Pendaftaran publik dimatikan** `[D-017]`.
- Akun dibuat Super Admin lewat `admin-user-management`; baris `profiles` dibuat bersamaan.
- Akun `is_active = false` ditolak oleh RLS dan RPC (fungsi `is_active_user()`); *refresh token* dicabut saat penonaktifan.
- Kebijakan kata sandi dan masa berlaku sesi diatur di konfigurasi Auth; MFA TOTP untuk Super Admin dapat diwajibkan dari Pengaturan; saat diwajibkan `is_super_admin()` menolak sesi non-AAL2. Batas tidak aktif disimpan di `app_settings` dan dijalankan klien.

### 3.2 Model otorisasi

Tiga lapis, semuanya di backend:

1. **Peran** (`profiles.role`): `super_admin` atau `admin`.
2. **Akses organisasi** (`organization_members.access_level`): `view` atau `manage`; tanpa baris = tanpa akses `[D-001]`.
3. **Izin fitur** (`permissions[]`): `pos.sell`, `pos.oversell`, `pos.void`, `product.manage`, `inventory.adjust`, `finance.record`, `finance.view`, `report.view`, `cash.count`.

`has_perm(org, perm)` menggabungkan ketiganya. Super Admin melewati lapis 2 dan 3, kecuali aturan eksplisit "hanya Super Admin" (buka dan tutup kas, visibilitas publik, izin).

### 3.3 Akses data publik

- Peran `anon` tidak memiliki hak apa pun pada tabel atau view.
- Hanya `EXECUTE` pada `public_*` yang mengembalikan agregat dan mematuhi `visibility_settings` `[D-003, PUB-5]`.
- Tidak ada Realtime, tidak ada `select` langsung, tidak ada fungsi publik yang menerima ID baris.

## 4. Integritas transaksi penjualan

### 4.1 Algoritma `create_sale` (satu transaksi basis data)

1. Verifikasi pengguna terautentikasi dan aktif; `has_perm(org,'pos.sell')` dan `access_level = manage`.
2. **Idempotency**: cari transaksi dengan `(organization_id, idempotency_key)`. Bila ada, kembalikan hasil lama (`replayed = true`) dan berhenti.
3. Kunci baris sesi kas terbuka organisasi dengan `FOR SHARE`; bila tidak ada: `SESSION_CLOSED`. (`close_cash_session` memakai `FOR UPDATE`, sehingga penutupan menunggu transaksi yang berjalan dan sebaliknya.)
4. Normalisasi item (gabungkan produk sama), batasi jumlah baris dan kuantitas.
5. Kunci baris produk terkait: `SELECT ... FROM products WHERE id = ANY(...) ORDER BY id FOR UPDATE` (urutan tetap mencegah *deadlock*).
6. Validasi tiap produk: milik organisasi dan `is_active`; ambil **harga dari database**.
7. Hitung `subtotal` dan `total` dengan `numeric`.
8. Periksa stok: bila `stock_qty < quantity` untuk suatu produk → tanpa `pos.oversell`: `INSUFFICIENT_STOCK`; dengan izin dan `p_oversell_reason` terisi: `has_oversell = true` (tanpa alasan: `OVERSELL_REASON_REQUIRED`) `[D-005]`.
9. Validasi `p_amount_received >= total`; hitung kembalian.
10. Buat nomor struk dari `receipt_counters` (baris dikunci).
11. Sisipkan `transactions` dan `transaction_items` (snapshot nama dan harga).
12. Untuk tiap item: kurangi `stock_qty`, sisipkan `stock_movements` (`sale`, `balance_after`).
13. Sisipkan `cash_transactions` (`sale`, `in`, `amount = total`, `transaction_id`) dan satu alokasi ke `sales_proceeds` organisasi.
14. Tulis `audit_logs` (`sale.create`; bila oversell, rincian selisih).
15. Commit. Kegagalan di langkah mana pun membatalkan seluruhnya `[POS-5, NFR-3]`.

### 4.2 Pencegahan transaksi ganda

- Kunci unik `(organization_id, idempotency_key)`; permintaan paralel dengan kunci sama: satu berhasil, lainnya mendapat hasil yang sama (menangani `unique_violation` dengan membaca ulang).
- Klien menonaktifkan tombol saat proses; kunci baru dibuat hanya setelah transaksi selesai atau keranjang dikosongkan.

### 4.3 Konkurensi

| Skenario | Perlindungan |
|---|---|
| Dua kasir menjual produk yang sama | Kunci baris produk `FOR UPDATE`; stok dihitung ulang setelah kunci |
| Penjualan saat penutupan kas | `FOR SHARE` vs `FOR UPDATE` pada baris sesi |
| Dua pengeluaran memakai sumber dana yang sama | Kunci baris `fund_sources` berurutan sebelum membaca saldo |
| Penjualan baru ke `sales_proceeds` saat pengeluaran berjalan | Aman: pemasukan hanya menambah saldo |

## 5. Integritas keuangan

### 5.1 Model

- **Buku besar kas** terdiri dari header (`cash_transactions`) dan alokasi per sumber dana (`cash_transaction_allocations`), keduanya append-only.
- **Saldo sumber dana** = Σ alokasi masuk − Σ alokasi keluar (`v_fund_balances`).
- **Saldo kas organisasi** = saldo awal sesi + Σ mutasi sesi milik organisasi; saldo awal sesi berikutnya = `counted_cash` sesi tertutup `[A-2]`.
- Modal awal dan dana tambahan **hanya** masuk sebagai `income` ke sumber dana masing-masing; tidak pernah menjadi `sale` dan tidak masuk hitungan pendapatan `[FIN-3, BR-1]`.

### 5.2 Aturan operasi

| Operasi | Aturan |
|---|---|
| Modal awal, dana tambahan, pemasukan lain | `record_income` ke sumber dana tipe sesuai; sesi kas terbuka |
| Penjualan | Otomatis di `create_sale` ke `sales_proceeds` |
| Pengeluaran | `record_expense`; Σ alokasi = nominal; tiap alokasi ≤ saldo sumber dana yang dikunci `[FUND-4, FUND-5]`; sumber dana milik organisasi atau bersama |
| Multi-sumber dana | Hingga 10 alokasi dalam satu pengeluaran, termasuk gabungan dana organisasi dan dana bersama |
| Koreksi | `reverse_cash_transaction` (header pembalik, alokasi identik, arah berlawanan) atau adjustment; **tidak ada** penghapusan `[BR-7]` |
| Pembatalan penjualan | `void_sale`: status transaksi, stok kembali, header `sale_void` dengan alokasi ke `sales_proceeds`; ditolak bila dana tidak cukup `[D-013]` |
| Tutup kas | `close_cash_session`: selisih → `count_adjustment` ke `cash_variance` `[D-011]` |

### 5.3 Contoh perhitungan (verifikasi desain)

Pengeluaran Rp150.000 dengan alokasi Modal Awal BTWP Rp50.000 dan Hasil Penjualan BTWP Rp100.000:

- Header `expense` `out` Rp150.000; alokasi 50.000 + 100.000 = 150.000 (lolos constraint).
- Saldo Modal Awal turun 50.000; saldo Hasil Penjualan turun 100.000.
- Hasil operasional turun 150.000; modal awal tidak pernah dihitung sebagai pendapatan.

### 5.4 Rekonsiliasi

- Rekonsiliasi kas fisik lewat sesi kas `[D-009]`.
- Rekonsiliasi data lewat `check_integrity()` (DATABASE_SCHEMA Bagian 7), dijalankan di CI/pengujian dan bisa dijadwalkan.
- Perubahan yang mengubah angka keuangan selalu memiliki baris audit dengan nilai sebelum dan sesudah.

### 5.5 Laporan per organisasi dan gabungan

- Per organisasi: header kas milik organisasi dan transaksi penjualannya.
- Gabungan: jumlah per organisasi; pengeluaran dihitung sekali (dimiliki organisasi pencatat) dan saldo dana bersama muncul sekali `[D-012, A-6]`.

## 6. Keamanan

| Area | Rancangan |
|---|---|
| RLS | Aktif dan `FORCE` di semua tabel; kebijakan berbasis fungsi bantu (DATABASE_SCHEMA Bagian 8) |
| Otorisasi | Dilakukan di backend; frontend hanya menyembunyikan UI |
| Fungsi | `SECURITY DEFINER` dengan `search_path = ''`, nama objek penuh (`public.`), tanpa SQL dinamis dari input; pemeriksaan izin di baris pertama |
| Hak akses | `REVOKE` dari `PUBLIC` dan `anon`; `anon` hanya `public_*` |
| Validasi input | Klien (zod) dan server (constraint, `CHECK`, validasi fungsi); batas panjang dan rentang |
| Audit | Append-only; trigger menolak `UPDATE/DELETE`; hanya `SECURITY DEFINER` yang menulis |
| Rahasia | `SUPABASE_SERVICE_ROLE_KEY` hanya di Edge Function dan CI rahasia; tidak ada di web, mobile, repo, atau log |
| Kunci `anon` | Dianggap publik (sifat desain Supabase); aman karena RLS dan tanpa hak tabel |
| Unggahan | Bucket privat, tipe dan ukuran dibatasi, path diawali `organization_id`, kebijakan storage per izin |
| Header web | CSP ketat, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors none` lewat konfigurasi Vercel |
| Rate limiting | Login: bawaan Auth; publik: `public-api` dengan batas per IP dan cache singkat (Milestone 11) |
| Pencegahan duplikasi | Kunci idempotency dan constraint unik |
| Dependensi | `pnpm audit`/pemindaian otomatis di CI; versi dikunci |
| Backup | Backup basis data terjadwal; prosedur pemulihan diuji sebelum produksi `[NFR-10]` |
| Mobile | Tanpa rahasia dalam bundle; hanya URL dan kunci `anon` publik |
| Pencatatan | Tanpa data sensitif di log klien atau URL |

**Aliran `admin-user-management`**: klien Super Admin memanggil fungsi dengan JWT → fungsi memverifikasi JWT dan peran `super_admin` aktif → memakai `service_role` di sisi server untuk membuat atau mengubah akun → menulis `profiles` dan audit log → mengembalikan hasil tanpa rahasia.

## 7. Struktur proyek (monorepo)

```
wahidiyah-store/
├── apps/
│   ├── web/
│   │   ├── src/
│   │   │   ├── app/              # bootstrap, router, providers
│   │   │   ├── features/
│   │   │   │   ├── auth/  dashboard/  pos/  products/  inventory/
│   │   │   │   ├── transactions/  finance/  cashflow/  reports/
│   │   │   │   └── admin/        # pengguna, organisasi, pengaturan
│   │   │   ├── components/       # komponen UI bersama (design system)
│   │   │   ├── services/         # klien Supabase + pemanggil RPC
│   │   │   ├── lib/              # util (format, date)
│   │   │   └── styles/           # token Tailwind
│   │   ├── index.html  vite.config.ts  tailwind.config.ts
│   │   └── vercel.json           # header keamanan, rewrites
│   └── mobile/
│       ├── app/ atau src/        # layar: Beranda, Organisasi, Penjualan, Stok, Info
│       ├── components/  services/  lib/
│       └── app.config.ts  eas.json
├── packages/
│   └── shared/
│       ├── src/types/            # tipe DB hasil generate + domain
│       ├── src/schemas/          # zod (input RPC, form)
│       ├── src/money.ts          # util uang (tanpa float)
│       └── src/permissions.ts    # daftar izin dan helper
├── supabase/
│   ├── migrations/               # SQL maju-saja
│   ├── functions/
│   │   ├── admin-user-management/
│   │   └── public-api/
│   ├── tests/                    # pgTAP: RLS, constraint, RPC
│   ├── seed.sql                  # konfigurasi saja (tanpa data palsu)
│   └── config.toml
├── docs/                         # semua dokumen proyek
├── .github/workflows/            # ci.yml, deploy.yml
├── .env.example
├── package.json  pnpm-workspace.yaml  tsconfig.base.json
└── README.md
```

**Tes**: unit di `apps/*/src/**/*.test.ts` dan `packages/shared`; basis data di `supabase/tests`; skenario E2E web di `apps/web/e2e` (Phase 6).

## 8. Konfigurasi environment

| Variabel | Di mana | Rahasia? | Keterangan |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Web | Tidak | URL proyek Supabase |
| `VITE_SUPABASE_ANON_KEY` | Web | Tidak (publik by design) | Kunci `anon` |
| `EXPO_PUBLIC_SUPABASE_URL` | Mobile | Tidak | URL proyek |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Mobile | Tidak | Kunci `anon` |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Functions, CI | **Ya** | Tidak pernah di klien |
| `SUPABASE_ACCESS_TOKEN` | CI | **Ya** | Menjalankan CLI dan migrasi |
| `SUPABASE_DB_PASSWORD` | CI | **Ya** | Migrasi ke proyek jarak jauh |
| `EXPO_TOKEN` | CI | **Ya** | Build EAS |

Aturan: tidak ada nilai di repo; `.env.example` hanya berisi nama variabel; `.env*` masuk `.gitignore`; setiap lingkungan memiliki nilai sendiri; rotasi kunci saat bocor.

## 9. Pemetaan requirement ke desain

| Requirement | Dipenuhi oleh |
|---|---|
| POS-5, 6, 7, 9 | `create_sale`, constraint unik idempotency, kunci baris |
| POS-13, BR-13 | `void_sale`, `sale_void`, `void_return` |
| FUND-3 sampai FUND-6 | `record_expense`, alokasi, trigger penjumlahan, `v_fund_balances` |
| CASH-1 sampai CASH-8 | `cash_sessions`, `open/close/submit`, `count_adjustment` |
| AUTH-3, D-001 | `organization_members`, `has_perm`, `set_member_access` |
| PUB-1 sampai PUB-9 | `public_*`, `visibility_settings`, tanpa hak tabel `anon` |
| AUD-1, 2 | `audit_logs` append-only |
| NFR-5 | `numeric(14,2)`, util uang tanpa float |

## 10. Risiko teknis dan pertanyaan terbuka

| ID | Risiko atau pertanyaan | Penanganan |
|---|---|---|
| TR-1 | Kesalahan kebijakan RLS membuka data lintas organisasi | Pengujian pgTAP per tabel dan per peran sebelum rilis `[SEC-13]` |
| TR-2 | Kinerja RLS dengan fungsi bantu | Pola `(select auth.uid())`, indeks pada `organization_members`, uji beban sederhana |
| TR-3 | Kegagalan jaringan di lokasi event | Idempotency dan retry aman; mode offline ditunda `[Q-4]` |
| TR-4 | Pembatalan ditolak karena dana tidak cukup `[D-013]` | Prosedur Super Admin didokumentasikan di panduan pengguna |
| TR-5 | Kunci baris produk pada transaksi besar | Batas 100 item per transaksi, urutan kunci tetap |
| TR-6 | `public-api` menambah satu hop | Hanya P1; RPC publik tetap aman tanpa gateway |
| TQ-1 | Kas fisik dana bersama berada di laci organisasi mana | Dicatat pada organisasi pemegang kas (D-012); laporan menampilkan keduanya `[Q-1 default]` |
| TQ-2 | Ambang stok menipis global atau per produk | Per produk dengan fallback global di `app_settings` `[QD-1 default]` |
| TQ-3 | Batas paket layanan dan backup | Diverifikasi di Milestone 1 |

Seluruh asumsi bisnis A-1 sampai A-8 dan Q-1 sampai Q-6 tetap berlaku sebagai default kerja (D-010).
