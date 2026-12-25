# Wahidiyah Store — Database Schema

| Item | Isi |
|---|---|
| Versi | 0.1 (Phase 3: Technical Design) |
| Tanggal | 20 November 2026 |
| Dasar | PRD v0.2, UI/UX Specification v0.1, Decision Log D-001 sampai D-016 |
| Basis data | PostgreSQL (Supabase) |
| Catatan | Rancangan, belum ada migrasi SQL. Migrasi dibuat di Phase 5 (Milestone 1 sampai 8) |

Entitas di brief adalah *kandidat*. Skema final di bawah menyesuaikan keputusan bisnis yang terkonfirmasi. Perbedaan dari kandidat dijelaskan di Bagian 9.

---

## 1. Prinsip desain

1. **Uang** memakai `numeric(14,2)`, tidak pernah `float`.
2. **Buku besar append-only** untuk stok dan kas: tidak ada `UPDATE` atau `DELETE` oleh aplikasi; koreksi lewat entri pembalik `[BR-7]`.
3. **Semua penulisan data sensitif lewat RPC** (fungsi `SECURITY DEFINER`); peran `authenticated` tidak memiliki hak `INSERT/UPDATE/DELETE` langsung pada tabel transaksi, stok, dan kas.
4. **Setiap baris data bisnis memiliki penginput** (`created_by`) dan waktu `[D-007]`.
5. **Isolasi organisasi** lewat kolom `organization_id` dan RLS `[D-001]`.
6. **Klien publik** tidak punya akses tabel apa pun; hanya `EXECUTE` pada fungsi `public_*` `[PUB-5]`.
7. Nama tabel dan kolom dalam bahasa Inggris, `snake_case`; label Indonesia ada di lapisan antarmuka.

## 2. ERD

```mermaid
erDiagram
    profiles ||--o{ organization_members : "memiliki akses"
    organizations ||--o{ organization_members : "diakses oleh"
    organizations ||--o{ categories : memiliki
    organizations ||--o{ products : memiliki
    categories ||--o{ products : mengelompokkan
    products ||--o{ stock_movements : "buku besar stok"
    products ||--o{ transaction_items : "dijual sebagai"
    organizations ||--o{ cash_sessions : "sesi kas"
    cash_sessions ||--o{ transactions : "mewadahi"
    transactions ||--|{ transaction_items : "terdiri dari"
    transactions ||--o{ stock_movements : "menggerakkan"
    transactions ||--o{ cash_transactions : "menghasilkan kas"
    cash_sessions ||--o{ cash_transactions : "mewadahi"
    organizations ||--o{ cash_transactions : "pemilik catatan"
    cash_transactions ||--|{ cash_transaction_allocations : "dialokasikan ke"
    fund_sources ||--o{ cash_transaction_allocations : "sumber dana"
    organizations |o--o{ fund_sources : "milik (null = bersama)"
    expense_categories ||--o{ cash_transactions : "mengkategorikan"
    cash_transactions |o--o| cash_transactions : "membalik (reverses_id)"
    profiles ||--o{ audit_logs : "pelaku"

    profiles { uuid id PK
      text full_name
      app_role role
      boolean is_active }
    organizations { uuid id PK
      text code UK
      text name }
    organization_members { uuid user_id PK
      uuid organization_id PK
      org_access access_level
      text_array permissions }
    products { uuid id PK
      uuid organization_id FK
      uuid category_id FK
      text name
      numeric price
      integer stock_qty
      boolean is_active }
    stock_movements { bigint id PK
      uuid product_id FK
      stock_move_type movement_type
      integer quantity_delta
      integer balance_after }
    cash_sessions { uuid id PK
      uuid organization_id FK
      cash_session_status status
      numeric opening_balance
      numeric counted_cash }
    transactions { uuid id PK
      uuid organization_id FK
      uuid cash_session_id FK
      uuid idempotency_key
      tx_status status
      numeric total_amount }
    transaction_items { uuid id PK
      uuid transaction_id FK
      uuid product_id FK
      numeric unit_price
      integer quantity }
    fund_sources { uuid id PK
      uuid organization_id FK
      fund_source_type source_type }
    cash_transactions { uuid id PK
      uuid organization_id FK
      uuid cash_session_id FK
      cash_kind kind
      cash_direction direction
      numeric amount
      uuid reverses_id FK }
    cash_transaction_allocations { uuid id PK
      uuid cash_transaction_id FK
      uuid fund_source_id FK
      numeric amount }
    audit_logs { bigint id PK
      uuid actor_id
      text action
      jsonb old_values
      jsonb new_values }
```

## 3. Tipe enum

| Enum | Nilai |
|---|---|
| `app_role` | `super_admin`, `admin` |
| `org_access` | `view`, `manage` (tidak ada baris = tidak ada akses) |
| `tx_status` | `completed`, `voided` |
| `stock_move_type` | `stock_in`, `stock_out`, `adjustment`, `sale`, `void_return` |
| `cash_session_status` | `open`, `closed` |
| `fund_source_type` | `initial_capital`, `additional_funds`, `sales_proceeds`, `other_income`, `cash_variance` |
| `cash_kind` | `income`, `expense`, `sale`, `sale_void`, `expense_reversal`, `income_reversal`, `count_adjustment` |
| `cash_direction` | `in`, `out` |

`cash_variance` adalah sumber dana **sistem** untuk menampung selisih kas fisik; tidak dapat dipakai sebagai sumber pengeluaran `[D-011]`.

## 4. Definisi tabel

Kolom umum yang tidak diulang: `created_at timestamptz not null default now()`.

### 4.1 `profiles`

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK**, FK → `auth.users(id)` on delete restrict |
| `email` | text | not null; unique `lower(email)`; diisi Edge Function (agar daftar pengguna tidak perlu membaca `auth.users`) |
| `full_name` | text | not null, `length(trim(full_name)) > 0` |
| `role` | app_role | not null default `admin` |
| `is_active` | boolean | not null default true |
| `updated_at` | timestamptz | not null default now() |

### 4.2 `organizations`

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK** default gen_random_uuid() |
| `code` | text | not null, **unique**, `code = upper(code)` |
| `name` | text | not null |
| `logo_path` | text | null |
| `is_active` | boolean | not null default true |

Seed konfigurasi: `BTWP`, `BUWP` `[ORG-1]`.

### 4.3 `organization_members`

| Kolom | Tipe | Constraint |
|---|---|---|
| `user_id` | uuid | FK → `profiles(id)` |
| `organization_id` | uuid | FK → `organizations(id)` |
| `access_level` | org_access | not null |
| `permissions` | text[] | not null default `'{}'`; check: semua elemen ∈ daftar izin sah |
| `updated_by`, `updated_at` | uuid, timestamptz | |

**PK** `(user_id, organization_id)`. Daftar izin sah: `pos.sell`, `pos.oversell`, `pos.void`, `product.manage`, `inventory.adjust`, `finance.record`, `finance.view`, `report.view`, `cash.count` `[PRD 6.2]`. Hak `manage` tidak otomatis memberi semua izin; izin tetap eksplisit.

### 4.4 `categories` (kategori produk)

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK** |
| `organization_id` | uuid | FK, not null |
| `name` | text | not null |
| `is_active` | boolean | not null default true |
| `created_by` | uuid | FK → profiles |

Unique `(organization_id, lower(name))`.

### 4.5 `products`

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK** |
| `organization_id` | uuid | FK, not null |
| `category_id` | uuid | FK → categories, null diperbolehkan |
| `name` | text | not null |
| `price` | numeric(14,2) | not null, `price >= 0` |
| `image_path` | text | null |
| `is_active` | boolean | not null default true |
| `stock_qty` | integer | not null default 0 (**cache**; tidak boleh diubah langsung) |
| `low_stock_threshold` | integer | null, `>= 0` `[QD-1]` |
| `created_by`, `updated_at` | | |

Unique `(organization_id, lower(name))`. Integritas: `stock_qty` = jumlah `quantity_delta` pada `stock_movements` (diperiksa oleh `check_integrity()`, Bagian 7). `stock_qty` boleh negatif hanya akibat oversell `[D-005]`.

### 4.6 `stock_movements` (append-only)

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | bigint | **PK** identity |
| `organization_id` | uuid | FK, not null |
| `product_id` | uuid | FK, not null |
| `movement_type` | stock_move_type | not null |
| `quantity_delta` | integer | not null, `<> 0` |
| `balance_after` | integer | not null |
| `reason` | text | null; wajib untuk `adjustment`, `stock_in`, `stock_out` (check) |
| `transaction_id` | uuid | FK → transactions, wajib untuk `sale` dan `void_return` (check) |
| `created_by` | uuid | FK, not null |

Check tanda: `stock_in`, `void_return` → delta > 0; `stock_out`, `sale` → delta < 0; `adjustment` → bebas. Trigger `forbid_ledger_change` menolak `UPDATE`, `DELETE`, dan `TRUNCATE` (pesan `LEDGER_IMMUTABLE`). Produk dan organisasi dikunci bersama lewat FK komposit `(product_id, organization_id)`. FK `transaction_id` ke `transactions` ditambahkan di Milestone 6.

### 4.7 `cash_sessions`

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK** |
| `organization_id` | uuid | FK, not null |
| `status` | cash_session_status | not null default `open` |
| `opening_balance` | numeric(14,2) | not null |
| `opened_by`, `opened_at` | uuid, timestamptz | not null |
| `counted_cash` | numeric(14,2) | null, `>= 0` |
| `counted_by`, `counted_at` | uuid, timestamptz | null `[A-1]` |
| `system_balance_at_close` | numeric(14,2) | null |
| `difference` | numeric(14,2) | null (= counted − system) |
| `closed_by`, `closed_at` | uuid, timestamptz | null |
| `close_note` | text | null |

**Partial unique index**: satu sesi `open` per organisasi: `unique (organization_id) where status = 'open'`. Check: `status = 'closed'` ⇒ `counted_cash`, `closed_by`, `closed_at`, `system_balance_at_close`, `difference` not null. Saldo awal sesi pertama = 0; selanjutnya = `counted_cash` sesi tertutup sebelumnya `[A-2]`.

### 4.7b `sales_sessions` (Milestone 14)

Satu sesi kas memiliki banyak sesi penjualan.

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK** |
| `organization_id` | uuid | FK, not null |
| `cash_session_id` | uuid | not null; FK komposit `(cash_session_id, organization_id)` |
| `status` | sales_session_status (`open`, `closed`) | not null default `open` |
| `opened_by`, `opened_at` | uuid, timestamptz | not null |
| `closed_by`, `closed_at` | uuid, timestamptz | not null hanya bila `closed` (check) |

**Partial unique index** `sales_sessions_one_open_key`: satu sesi terbuka per organisasi. Trigger: hanya dibuat terbuka di bawah kas terbuka, hanya transisi `open` → `closed`, tanpa `DELETE`/`TRUNCATE`; kas tidak dapat ditutup selama sesi penjualan terbuka.

### 4.7a `receipt_counters`

`(organization_id PK FK, last_no integer not null default 0)`. Dipakai fungsi pembuat nomor struk, dikunci per baris agar nomor tidak bertabrakan.

### 4.8 `transactions` (penjualan)

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK** |
| `organization_id` | uuid | FK, not null |
| `cash_session_id` | uuid | FK, not null |
| `sales_session_id` | uuid | null hanya untuk data sebelum M14; wajib untuk insert baru (trigger); FK komposit `(sales_session_id, cash_session_id, organization_id)` (M14) |
| `receipt_no` | text | not null; unique `(organization_id, receipt_no)` |
| `idempotency_key` | uuid | not null; **unique** `(organization_id, idempotency_key)` `[POS-9]` |
| `status` | tx_status | not null default `completed` |
| `total_amount` | numeric(14,2) | not null, `> 0` |
| `amount_received` | numeric(14,2) | not null, `>= total_amount` |
| `change_amount` | numeric(14,2) | not null, `= amount_received - total_amount` |
| `has_oversell` | boolean | not null default false |
| `oversell_reason` | text | wajib bila `has_oversell` (check) |
| `created_by` | uuid | FK, not null |
| `voided_by`, `voided_at`, `void_reason` | | not null semua bila `status = 'voided'` (check) |

Hanya RPC yang dapat mengubah kolom status pembatalan; baris tidak dapat dihapus.

### 4.9 `transaction_items`

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK** |
| `transaction_id` | uuid | FK, not null, on delete restrict |
| `product_id` | uuid | FK, not null |
| `product_name` | text | not null (snapshot) |
| `unit_price` | numeric(14,2) | not null, `>= 0` (snapshot harga `[BR-15]`) |
| `quantity` | integer | not null, `> 0` |
| `subtotal` | numeric(14,2) | not null, `= unit_price * quantity` |

### 4.10 `fund_sources`

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK** |
| `organization_id` | uuid | FK, **null = dana bersama** `[D-002]` |
| `source_type` | fund_source_type | not null |
| `name` | text | not null |
| `is_active` | boolean | not null default true |

`unique nulls not distinct (organization_id, source_type)` (PostgreSQL 15 atau lebih baru). Check: `sales_proceeds` dan `cash_variance` wajib `organization_id is not null`. Seed konfigurasi: per organisasi lima sumber (modal awal, dana tambahan, hasil penjualan, pemasukan lain, selisih kas); bersama tiga sumber (modal awal, dana tambahan, pemasukan lain) `[A-7]`.

### 4.11 `expense_categories`

`id uuid PK`, `name text not null` (unique lower), `is_active boolean default true`, `sort_order integer`. Seed konfigurasi sesuai brief: makan dan minum petugas kasir, transportasi, perlengkapan operasional, pembelian produk, peralatan, lainnya `[FIN-4]`.

### 4.12 `cash_transactions` (header mutasi kas, append-only)

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK** |
| `organization_id` | uuid | FK, not null (pemilik catatan dan pemegang kas `[D-012]`) |
| `cash_session_id` | uuid | FK, not null |
| `kind` | cash_kind | not null |
| `direction` | cash_direction | not null |
| `amount` | numeric(14,2) | not null, `> 0` |
| `occurred_on` | date | not null |
| `expense_category_id` | uuid | FK, wajib bila `kind = 'expense'` |
| `description` | text | wajib untuk `expense`, `income`, `expense_reversal`, `income_reversal`, `count_adjustment` |
| `transaction_id` | uuid | FK → transactions; wajib untuk `sale`, `sale_void` |
| `reverses_id` | uuid | FK → cash_transactions; wajib untuk `sale_void`, `expense_reversal`, `income_reversal`; unique (satu pembalikan per catatan) |
| `receipt_path` | text | null (lampiran nota) |
| `created_by` | uuid | FK, not null |

Check pasangan jenis dan arah: `income`, `sale`, `expense_reversal` → `in`; `expense`, `sale_void`, `income_reversal` → `out`; `count_adjustment` → `in` atau `out`.

### 4.13 `cash_transaction_allocations` (append-only)

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | uuid | **PK** |
| `cash_transaction_id` | uuid | FK, not null, on delete restrict |
| `fund_source_id` | uuid | FK, not null |
| `amount` | numeric(14,2) | not null, `> 0` |

Unique `(cash_transaction_id, fund_source_id)`. **Constraint trigger (deferrable initially deferred)**: untuk setiap header, `sum(allocations.amount) = header.amount` `[FUND-4]`. Trigger kedua memastikan sumber dana milik organisasi header atau bersama, dan bukan `cash_variance` untuk `expense` `[D-011]`.

### 4.14 `visibility_settings`

`key text PK` (`sales_summary`, `sales_chart`, `best_sellers`, `org_summary`, `stock_info`, `finance_summary`), `is_public boolean not null`, `updated_by`, `updated_at`. Seed: semua `true` sesuai D-003 `[PUB-7]`.

### 4.15 `app_settings`

`key text PK`, `value jsonb not null`, `updated_by`, `updated_at`. Contoh: ambang stok menipis global `[QD-1]`.

### 4.16 `audit_logs` (append-only)

| Kolom | Tipe | Constraint |
|---|---|---|
| `id` | bigint | **PK** identity |
| `actor_id` | uuid | null untuk aksi sistem |
| `organization_id` | uuid | null untuk aksi global |
| `action` | text | not null (contoh `sale.create`, `cash.close`, `member.permissions_update`) |
| `entity_type`, `entity_id` | text, text | |
| `old_values`, `new_values` | jsonb | |
| `created_at` | timestamptz | not null |

Ditulis hanya oleh fungsi `SECURITY DEFINER` dan trigger. Tidak ada kebijakan `INSERT/UPDATE/DELETE` untuk pengguna aplikasi `[AUD-2]`.

## 5. Indeks

| Tabel | Indeks | Tujuan |
|---|---|---|
| `organization_members` | PK `(user_id, organization_id)`; indeks `(organization_id)` | Pemeriksaan izin RLS |
| `products` | `(organization_id, is_active, lower(name))`; `(organization_id, category_id)` | Pencarian POS dan filter kategori |
| `stock_movements` | `(product_id, created_at desc)`; `(organization_id, created_at desc)`; `(transaction_id)` | Riwayat stok dan rekonsiliasi |
| `transactions` | `(organization_id, created_at desc)`; `(cash_session_id)`; unique `(organization_id, idempotency_key)`; unique `(organization_id, receipt_no)`; partial `(organization_id) where has_oversell` | Riwayat, sesi, anti-ganda, filter flag |
| `transaction_items` | `(transaction_id)`; `(product_id)` | Detail dan produk terlaris |
| `cash_transactions` | `(organization_id, occurred_on)`; `(cash_session_id)`; unique `(reverses_id) where reverses_id is not null`; `(transaction_id)` | Laporan kas dan pembalikan |
| `cash_transaction_allocations` | `(fund_source_id)`; `(cash_transaction_id)` | Saldo sumber dana |
| `cash_sessions` | partial unique `(organization_id) where status='open'`; `(organization_id, opened_at desc)` | Satu sesi terbuka per organisasi |
| `sales_sessions` | partial unique `(organization_id) where status='open'`; `(organization_id, opened_at desc)`; `(cash_session_id)`; `transactions (sales_session_id)` | Satu sesi terbuka, riwayat, laporan |
| `audit_logs` | `(created_at desc)`; `(entity_type, entity_id)`; `(actor_id, created_at desc)` | Penelusuran |

Setiap kolom FK yang dipakai RLS atau filter diberi indeks. Kebijakan RLS memakai pola `(select auth.uid())` agar dievaluasi sekali per kueri.

## 6. View dan fungsi turunan

Semua view memakai `security_invoker = true` sehingga RLS pemanggil tetap berlaku.

| Nama | Isi |
|---|---|
| `v_fund_balances` | Saldo per sumber dana = Σ alokasi `in` − Σ alokasi `out` |
| `v_org_cash_summary` | Per organisasi dan sesi: saldo awal, kas masuk, kas keluar, saldo sistem |
| `v_sales_daily` | Penjualan harian per organisasi (hanya `completed`) |
| `v_product_sales` | Produk terjual dan pendapatan per produk (hanya `completed`) |
| `v_stock_status` | Produk dengan status tersedia, menipis, habis, dan tanda `has_deficit` untuk stok negatif (tampilan publik tidak menampilkan angka negatif) |
| `v_stock_movements` | Pergerakan stok + nama produk + nama penginput (lewat fungsi `display_name`) |

**Definisi pendapatan dan hasil operasional.**

- *Pendapatan penjualan* = Σ `transactions.total_amount` berstatus `completed` pada periode.
- *Pengeluaran bersih* = Σ `expense` − Σ `expense_reversal`. Pembalikan pemasukan (`income_reversal`) mengurangi pemasukan terkait dan tidak memengaruhi pendapatan penjualan.
- *Hasil operasional* = pendapatan penjualan − pengeluaran bersih. Modal awal, dana tambahan, pemasukan lain, dan selisih kas **tidak** termasuk `[CASH-10]`.
- *Selisih kas* dilaporkan terpisah dari hasil operasional.

## 7. Aturan integritas dan `check_integrity()`

Fungsi `check_integrity()` (hanya Super Admin, hanya baca) mengembalikan daftar pelanggaran:

1. `sum(allocations) = header.amount` untuk semua `cash_transactions`.
2. `products.stock_qty = sum(stock_movements.quantity_delta)` per produk.
3. Setiap `stock_movements.balance_after` konsisten dengan urutan pergerakan.
4. Tidak ada sumber dana (selain `cash_variance`) bersaldo negatif.
5. Untuk sesi tertutup: `system_balance_at_close = opening + masuk − keluar`, dan `difference = counted − system`.
6. Setiap `sale_void`, `expense_reversal`, dan `income_reversal` mereferensikan header asal pada organisasi yang sama, dengan arah berlawanan dan jumlah sama.
7. Tidak ada lebih dari satu sesi `open` per organisasi.

Dijalankan di pengujian (Phase 6) dan dapat dijadwalkan sebagai pemeriksaan berkala.

## 8. Row Level Security

### 8.1 Fungsi bantu (`SECURITY DEFINER`, `STABLE`, `set search_path = ''`)

| Fungsi | Hasil |
|---|---|
| `is_super_admin()` | true bila `profiles.role = 'super_admin'` dan `is_active` |
| `org_level(org uuid)` | `manage`, `view`, atau null; Super Admin dianggap `manage` |
| `can_view_org(org uuid)` | `org_level(org) is not null` |
| `has_perm(org uuid, perm text)` | Super Admin: true; Admin: aktif, `access_level` memadai, dan `perm` ada di `permissions` |
| `is_active_user()` | profil aktif |

### 8.2 Matriks kebijakan

RLS **diaktifkan dan di-`FORCE`** pada semua tabel. Tanpa kebijakan = tanpa akses.

| Tabel | SELECT | INSERT / UPDATE / DELETE langsung |
|---|---|---|
| `profiles` | diri sendiri; Super Admin semua | Tidak (lewat Edge Function atau RPC admin) |
| `organizations` | anggota dengan akses; Super Admin | Super Admin (update) |
| `organization_members` | baris milik sendiri; Super Admin semua | Tidak (RPC `set_member_access`) |
| `categories` | `can_view_org` | INSERT/UPDATE: `has_perm(org,'product.manage')`; DELETE: tidak ada |
| `products` | `can_view_org` | INSERT/UPDATE: `has_perm(org,'product.manage')` dengan *WITH CHECK* organisasi sama; kolom `stock_qty` tidak dapat diubah (column privilege); DELETE: tidak ada |
| `stock_movements` | `can_view_org` | Tidak (RPC) |
| `transactions`, `transaction_items` | `can_view_org` | Tidak (RPC) |
| `cash_sessions` | `can_see_finance(org)` atau `has_perm(org,'cash.count')`; kasir hanya mengetahui status lewat `current_session_status` (tanpa saldo) | Tidak (RPC) |
| `sales_sessions` | `can_see_finance(org)`, `cash.count`, atau `report.view` | Tidak (RPC) |
| `cash_transactions`, `cash_transaction_allocations` | `can_see_finance(org)` (alokasi mengikuti header yang terlihat) | Tidak (RPC); append-only |
| `fund_sources` | dana organisasi: `can_see_finance(org)`; dana bersama: pengguna dengan `can_see_finance` di organisasi mana pun | Tidak |
| `expense_categories` | semua pengguna terautentikasi aktif | Super Admin |
| `visibility_settings` | Super Admin | Tidak (RPC `set_visibility`) |
| `app_settings` | Super Admin | Super Admin |
| `audit_logs` | Super Admin | Tidak |
| `receipt_counters` | Tidak | Tidak |

Catatan: Admin dengan akses `view` pada organisasi lain hanya mendapat `SELECT`; semua penulisan lewat RPC yang memeriksa `has_perm` dan level `manage` `[D-001]`.

### 8.2a Keputusan implementasi keuangan (Milestone 7)

- **`can_see_finance(org)`** = `finance.view` **atau** `finance.record`. Pencatat harus dapat melihat saldo untuk mengalokasikan pengeluaran, sehingga `finance.record` mengimplikasikan hak lihat data keuangan organisasinya.
- **Dana bersama** (`can_use_shared_funds`): hanya Super Admin atau Admin dengan `finance.record` pada **semua** organisasi aktif `[Q-1, D-012]`.
- **Saldo dana bersama** dihitung lewat fungsi `SECURITY DEFINER` (`fund_balance`) dari seluruh alokasi, bukan hanya baris yang lolos RLS, karena dana ini dipakai lintas organisasi. Fungsi mengembalikan `null` bila pemanggil tidak berhak.
- **Integritas buku besar**: trigger `BEFORE INSERT` memvalidasi cakupan dan jenis sumber dana serta pasangan pembalikan; *constraint trigger* tertunda memastikan total alokasi = nominal header saat commit (di kedua sisi: header dan alokasi); `UPDATE`, `DELETE`, `TRUNCATE` ditolak (`LEDGER_IMMUTABLE`).
- **Jenis `income_reversal`** (arah keluar) ditambahkan agar pemasukan dapat dibalik.
- **Bucket `receipts`**: privat, 5 MB, JPG/PNG/WebP/PDF; baca `can_see_finance`, tulis `finance.record`; tanpa kebijakan UPDATE/DELETE (bukti tidak dapat diubah klien).

### 8.2b Keputusan implementasi POS (Milestone 6)

- `transactions` dan `transaction_items` ditulis hanya oleh `create_sale` dan `void_sale`. Perubahan yang diizinkan pada `transactions` hanyalah `completed → voided` (trigger `guard_transaction_update`); `DELETE` dan `TRUNCATE` ditolak.
- Total transaksi = Σ subtotal item, diperiksa saat commit di kedua tabel (`TOTAL_MISMATCH`). Item menyimpan nama dan harga saat transaksi `[BR-15]` dan terkunci ke organisasi yang sama lewat FK komposit.
- FK `stock_movements.transaction_id` dan `cash_transactions.transaction_id` ke `transactions` kini berlaku (ditunda dari Milestone 5 dan 7).
- `receipt_counters` tidak dapat diakses klien; nomor struk dibuat lewat UPSERT atomik.

### 8.2c Akses mode Gabungan (Milestone 11)

- `profiles.can_view_combined boolean not null default false`. Klien tidak punya hak UPDATE pada `profiles`; satu-satunya jalan mengubahnya adalah RPC `set_combined_access` (Super Admin, hanya akun `admin` aktif, diaudit `user.combined_access`).
- `can_use_combined()` = akun aktif yang Super Admin atau `can_view_combined`. Flag ini hanya mengubah **cakupan tampilan**: RLS tetap membatasi baris ke organisasi tempat pengguna menjadi anggota, dan `create_sale` tetap memeriksa `pos.sell` per organisasi.
- `dashboard_summary(null, ...)` kini dapat dipanggil akun yang disetujui; bagian keuangan gabungan tetap hanya Super Admin. Laporan gabungan (`report_*` dengan org null) tetap hanya Super Admin.

### 8.3 Hak akses (GRANT)

- `REVOKE ALL` dari `PUBLIC` dan `anon` pada seluruh tabel, view, dan sequence di skema `public`.
- `authenticated`: `SELECT` sesuai kebijakan; `INSERT/UPDATE` hanya pada `categories`, `products` (kolom terbatas), `expense_categories`, `app_settings`, dan `organizations` sesuai kebijakan.
- `anon`: **tidak ada** hak tabel. Hanya `EXECUTE` pada fungsi `public_*`.
- Semua RPC aplikasi: `REVOKE EXECUTE ... FROM PUBLIC, anon`; `GRANT EXECUTE ... TO authenticated`.
- Realtime **tidak** diaktifkan untuk tabel sensitif.

### 8.4 Storage

| Bucket | Akses |
|---|---|
| `product-images` | Baca: anggota organisasi pemilik (URL bertanda tangan); tulis: `product.manage` dengan batas tipe dan ukuran; path diawali `organization_id/` |
| `receipts` | Baca dan tulis: `finance.view` atau `finance.record` organisasi terkait; privat |

## 9. Perbedaan dari entitas kandidat brief

| Kandidat | Keputusan | Alasan |
|---|---|---|
| `cash_accounts` | Tidak dibuat | Saldo kas dihitung dari mutasi per organisasi dan sesi; tidak ada rekening terpisah di MVP |
| `organization_members` | Ditambah kolom `access_level` dan `permissions` | Izin per akun per organisasi `[D-001]` |
| `fund_sources` | `organization_id` boleh null | Modal bersama `[D-002]` |
| `cash_sessions` | Tabel baru | Buka dan tutup kas `[D-009]` |
| `receipt_counters`, `visibility_settings`, `app_settings` | Tabel baru | Nomor struk, visibilitas publik, pengaturan |
| `cash_variance` | Jenis sumber dana sistem baru | Menampung selisih kas tanpa mengotori saldo sumber dana lain `[D-011]` |

## 10. Strategi migrasi

- **Alat**: Supabase CLI; file SQL di `supabase/migrations/` berurutan berdasarkan timestamp (`YYYYMMDDHHMMSS_nama.sql`).
- **Maju-saja (forward-only)**: setiap perubahan skema adalah migrasi baru; tidak mengedit migrasi yang sudah diterapkan di staging atau produksi.
- **Satu tanggung jawab per migrasi**: enum, tabel, indeks, RLS, fungsi, seed dipisah agar mudah ditinjau.
- **Lingkungan**: lokal (`supabase start`), *staging* (proyek terpisah), *production*. Migrasi harus lulus di lokal dan staging sebelum produksi.
- **Seed konfigurasi** (boleh di produksi): dua organisasi, sumber dana sistem, kategori pengeluaran awal, `visibility_settings`. **Bukan** data palsu.
- **Data uji** hanya di `supabase/tests/` dan seed lokal; tidak pernah diterapkan di produksi `[Aturan 8]`.
- **Pengujian basis data**: pgTAP untuk RLS, constraint, dan RPC (Phase 6).
- **Tipe TypeScript** dibangkitkan dari skema (`supabase gen types`) dan di-commit ke paket bersama.
- **CI**: menjalankan seluruh migrasi dari nol pada basis data kosong, lalu pgTAP, sebelum merge.
- **Rollback**: perbaikan dengan migrasi baru; pemulihan data lewat backup (Bagian 6 TECHNICAL_DESIGN).
