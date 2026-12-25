# Wahidiyah Store — API / RPC Documentation

| Item | Isi |
|---|---|
| Versi | 0.1 (Phase 3: Technical Design) |
| Tanggal | 20 November 2026 |
| Dasar | DATABASE_SCHEMA.md, PRD v0.2 |
| Status | Kontrak rancangan; dikunci saat implementasi Milestone terkait |

## 1. Konvensi

- **Akses data tulis hanya lewat RPC** (`supabase.rpc('nama', {...})`). Tabel tidak ditulis langsung kecuali `categories`, `products` (kolom terbatas), `expense_categories`, `app_settings`.
- Semua fungsi `SECURITY DEFINER`, `set search_path = ''`, memeriksa otorisasi **di dalam** fungsi, dan menulis audit log dalam transaksi yang sama.
- Parameter bernama dengan awalan `p_`. Uang dikirim sebagai **string desimal** (contoh `"150000.00"`) atau integer rupiah; server memvalidasi dan menyimpan `numeric(14,2)`.
- Waktu: `timestamptz` ISO 8601 (UTC di server, ditampilkan WIB di klien).
- Respons sukses: objek JSON. Respons gagal: error PostgREST dengan `message` berisi **kode error** (di bawah) dan `details` berisi data pendukung.

### 1.1 Kode error

| Kode | Arti | HTTP (PostgREST) |
|---|---|---|
| `UNAUTHENTICATED` | Tidak ada sesi login | 401 |
| `FORBIDDEN` | Tidak punya izin atau akses organisasi | 403 |
| `ACCOUNT_INACTIVE` | Akun atau organisasi nonaktif | 403 |
| `VALIDATION_ERROR` | Input tidak valid (`details` memuat kolom) | 400 |
| `SESSION_CLOSED` | Sesi kas organisasi tidak terbuka `[A-3]` | 409 |
| `SESSION_ALREADY_OPEN` | Sudah ada sesi terbuka | 409 |
| `SALES_SESSION_CLOSED` | Sesi penjualan tidak terbuka, atau sesi asal transaksi sudah ditutup (M14) | 409 |
| `SALES_SESSION_REQUIRED` | Penjualan tanpa id sesi penjualan yang dikenal (M14) | 409 |
| `SALES_SESSION_ALREADY_OPEN` | Sudah ada sesi penjualan terbuka (M14) | 409 |
| `SALES_SESSION_OPEN` | Kas tidak dapat ditutup karena sesi penjualan masih terbuka (M14) | 409 |
| `INSUFFICIENT_STOCK` | Stok kurang dan tidak ada izin oversell | 409 |
| `OVERSELL_REASON_REQUIRED` | Oversell tanpa alasan | 400 |
| `PRODUCT_INACTIVE` | Produk nonaktif atau bukan milik organisasi | 409 |
| `PAYMENT_INSUFFICIENT` | Uang diterima kurang dari total | 400 |
| `ALLOCATION_MISMATCH` | Total alokasi ≠ nominal | 400 |
| `INSUFFICIENT_FUND` | Alokasi melebihi saldo sumber dana | 409 |
| `FUND_NOT_ALLOWED` | Sumber dana tidak sah untuk operasi ini | 400 |
| `ALREADY_REVERSED` | Catatan atau transaksi sudah dibalik atau dibatalkan | 409 |
| `COUNT_REQUIRED` | Tutup kas tanpa hitung uang fisik | 409 |
| `NOT_FOUND` | Objek tidak ditemukan atau di luar jangkauan akses | 404 |
| `RATE_LIMITED` | Terlalu banyak permintaan (endpoint publik) | 429 |

Error `NOT_FOUND` dipakai juga untuk objek di organisasi tanpa akses, agar keberadaan data tidak terbocor.

---

## 2. RPC aplikasi (peran `authenticated`)

### 2.1 `create_sale` — POS-5 sampai POS-11 (Milestone 6)

| | |
|---|---|
| **Tujuan** | Menyimpan penjualan tunai secara atomik: transaksi, item, pengurangan stok, pergerakan stok, kas masuk ke Hasil Penjualan, audit |
| **Input** | `p_organization_id uuid`, `p_idempotency_key uuid`, `p_items jsonb` = `[{"product_id": uuid, "quantity": int}]`, `p_amount_received numeric`, `p_oversell_reason text default null` |
| **Output** | `{transaction_id, receipt_no, status, total_amount, amount_received, change_amount, has_oversell, created_at, created_by_name, replayed, items:[{product_id, product_name, unit_price, quantity, subtotal}]}` |
| **Validasi** | 1 sampai 100 baris; produk sama digabung; kuantitas 1 sampai 9999 (setelah digabung); `p_amount_received` ≥ total, maksimum 2 desimal; total harus > 0; **harga selalu dari database** |
| **Otorisasi** | `has_perm(org,'pos.sell')`. Oversell butuh `pos.oversell` **dan** alasan 3 sampai 500 karakter |
| **Idempotency** | Kunci unik per `(organization, key)`. Permintaan serentak dengan kunci sama diserialkan (`pg_advisory_xact_lock`); yang kedua menerima transaksi yang sama dengan `replayed = true` bahkan bila kas sudah ditutup. Kunci yang sama dari pengguna lain: `CONFLICT`. Kunci dengan isi berbeda mengembalikan transaksi asli, sehingga klien wajib membuat kunci baru saat isi keranjang berubah |
| **Urutan kunci** | sesi kas `FOR SHARE` → produk `FOR UPDATE` berurutan `id` → (FK) sumber dana. `void_sale` memakai urutan yang sama (lihat 2.2) |
| **Nomor struk** | `{KODE}-{nomor 5 digit}` per organisasi, tanpa celah (UPSERT pada `receipt_counters` dalam transaksi yang sama) |
| **Error** | `UNAUTHENTICATED`, `NOT_FOUND`, `FORBIDDEN`, `VALIDATION_ERROR`, `CONFLICT`, `SESSION_CLOSED`, `PRODUCT_INACTIVE` (nonaktif, bukan milik organisasi, atau tidak dikenal), `INSUFFICIENT_STOCK`, `OVERSELL_REASON_REQUIRED`, `PAYMENT_INSUFFICIENT` |

**Perubahan Milestone 14 (menggantikan bagian terkait di atas):** parameter ke-9 `p_sales_session_id uuid` wajib untuk penjualan baru (default `null` ditolak); output memuat `cash_session_id` dan `sales_session_id`. Server tidak pernah memindahkan penjualan ke sesi lain. Urutan kunci: sesi kas `FOR SHARE` → sesi penjualan `FOR SHARE` → paket → produk. Kirim ulang dengan kunci idempotensi yang sudah diterima tetap berhasil walau sesi sudah ditutup. Error tambahan: `SALES_SESSION_CLOSED` (detail `original_session` bila sesi asal sudah ditutup), `SALES_SESSION_REQUIRED` (detail `unknown_session` bila id tidak dikenal).

### 2.2 `void_sale` — POS-13, BR-13 `[A-4, Q-3, D-013]` (Milestone 6)

| | |
|---|---|
| **Tujuan** | Membatalkan transaksi: stok kembali, kas dibalik, riwayat asli tetap |
| **Input** | `p_transaction_id uuid`, `p_reason text` |
| **Output** | `{transaction_id, status:'voided', void_cash_transaction_id, restored_items:[{product_id, quantity}]}` |
| **Validasi** | Alasan 3 sampai 500 karakter; status `completed`; sesi kas terbuka; transaksi dari sesi yang sudah ditutup hanya dapat dibatalkan Super Admin (`SESSION_CLOSED`, detail `original_session`); saldo Hasil Penjualan ≥ total (`INSUFFICIENT_FUND`) `[D-013]` |
| **Otorisasi** | `has_perm(org,'pos.void')` |
| **Perilaku** | Mengunci produk (berurutan) → sumber dana → transaksi, lalu memeriksa ulang status (pembatalan serentak: hanya satu lolos); `void_return` per item; status `voided`; header kas `sale_void` (arah keluar, `reverses_id` = header penjualan) ke Hasil Penjualan |
| **Catatan** | Urutan kunci produk → sumber dana adalah **wajib**: urutan terbalik menyebabkan deadlock dengan penjualan serentak (ditemukan uji konkurensi nyata) |
| **Error** | `UNAUTHENTICATED`, `NOT_FOUND`, `FORBIDDEN`, `VALIDATION_ERROR`, `ALREADY_REVERSED`, `SESSION_CLOSED`, `INSUFFICIENT_FUND` |

**Pendukung:** view `v_transactions` (invoker; nama penginput dan pembatal, jumlah barang) dan tabel `transaction_items` untuk detail. Aksi audit: `sale.create`, `sale.void`.

### 2.3 `adjust_stock` — INV-2 sampai INV-5 (Milestone 5)

| | |
|---|---|
| **Tujuan** | Menambah, mengurangi, atau menyesuaikan stok dengan alasan; mencatat satu pergerakan di buku besar |
| **Input** | `p_product_id uuid`, `p_movement_type` (`stock_in` / `stock_out` / `adjustment`), `p_quantity integer`, `p_reason text` |
| **Output** | `{movement_id, product_id, organization_id, movement_type, quantity_delta, balance_after, created_at}` |
| **Validasi** | `stock_in` dan `stock_out`: `p_quantity` 1 sampai 1.000.000; `adjustment`: nilai bertanda tidak nol, nilai mutlak maksimum 1.000.000; **pengurangan (delta negatif) tidak boleh membuat stok negatif**, termasuk `adjustment` negatif; penambahan boleh dipakai memulihkan stok yang sudah negatif akibat oversell `[D-005]`; hasil tidak boleh melebihi batas integer; alasan 3 sampai 500 karakter setelah dipangkas; jenis `sale` dan `void_return` tidak dapat dibuat lewat RPC ini |
| **Otorisasi** | `has_perm(org,'inventory.adjust')`. Produk di luar jangkauan akses (atau akun nonaktif) mendapat `NOT_FOUND`, bukan `FORBIDDEN`, agar keberadaan produk tidak terbocor |
| **Perilaku** | Otorisasi diperiksa sebelum mengunci baris; baris produk dikunci `FOR UPDATE`; pergerakan ditulis dengan `balance_after`; `products.stock_qty` diperbarui; audit `stock.adjust` (saldo lama dan baru) dalam transaksi yang sama |
| **Error** | `UNAUTHENTICATED`, `NOT_FOUND`, `FORBIDDEN`, `VALIDATION_ERROR`, `INSUFFICIENT_STOCK` |

**Pendukung (invoker, hanya baca):** view `v_stock_status` (status `available` / `low` / `out`, tanda `has_deficit` untuk stok negatif, ambang efektif = ambang produk atau ambang bawaan `low_stock_threshold_default`) dan view `v_stock_movements` (pergerakan + nama produk + nama penginput lewat `display_name`). `display_name(uuid)` hanya membuka nama diri sendiri, Super Admin, atau anggota organisasi yang sama.

### 2.4 `record_income` — FIN-1, FIN-3

| | |
|---|---|
| **Tujuan** | Mencatat modal awal, dana tambahan, atau pemasukan lain (bukan pendapatan penjualan) |
| **Input** | `p_organization_id uuid` (organisasi pemegang kas `[D-012]`), `p_fund_source_id uuid`, `p_amount numeric`, `p_occurred_on date`, `p_description text` |
| **Output** | `{cash_transaction_id, fund_source_id, amount, fund_balance_after}` |
| **Validasi** | `p_amount > 0` dan ≤ 999.999.999.999,99; tanggal tidak lebih dari 1 hari ke depan dan sesi kas terbuka `[A-3]`; sumber dana bertipe `initial_capital`, `additional_funds`, atau `other_income` (bukan `sales_proceeds` atau `cash_variance`); sumber dana milik organisasi atau bersama |
| **Otorisasi** | `has_perm(org,'finance.record')`; untuk dana bersama: Super Admin atau `finance.record` pada **kedua** organisasi `[Q-1 default]` |
| **Error** | `FORBIDDEN`, `SESSION_CLOSED`, `FUND_NOT_ALLOWED`, `VALIDATION_ERROR` |

### 2.5 `record_expense` — FIN-5, FUND-3 sampai FUND-6

| | |
|---|---|
| **Tujuan** | Mencatat pengeluaran dengan satu atau beberapa alokasi sumber dana |
| **Input** | `p_organization_id uuid`, `p_occurred_on date`, `p_expense_category_id uuid`, `p_description text`, `p_amount numeric`, `p_allocations jsonb` = `[{"fund_source_id": uuid, "amount": numeric}]`, `p_receipt_path text default null` |
| **Output** | `{cash_transaction_id, amount, allocations:[{fund_source_id, amount, fund_balance_after}]}` |
| **Validasi** | `p_amount > 0`; 1 sampai 10 alokasi, sumber dana unik, tiap `amount > 0`; **Σ alokasi = `p_amount`** (perbandingan numerik presisi tetap); tiap sumber dana milik organisasi atau bersama, aktif, bukan `cash_variance`; tiap alokasi ≤ saldo sumber dana pada saat dikunci; kategori aktif; deskripsi 3 sampai 500 karakter; `p_receipt_path` harus berada di bawah `receipts/{organization_id}/` |
| **Otorisasi** | `has_perm(org,'finance.record')`; dana bersama sesuai `[Q-1 default]` |
| **Perilaku** | Sesi kas terbuka; mengunci baris `fund_sources` terkait berurutan (`ORDER BY id`); menghitung saldo; menyisipkan header dan alokasi; audit log |
| **Error** | `FORBIDDEN`, `SESSION_CLOSED`, `ALLOCATION_MISMATCH`, `INSUFFICIENT_FUND`, `FUND_NOT_ALLOWED`, `VALIDATION_ERROR` |

### 2.6 `reverse_cash_transaction` — FIN-9

| | |
|---|---|
| **Tujuan** | Membalik pemasukan atau pengeluaran yang salah catat (bukan penjualan; penjualan lewat `void_sale`) |
| **Input** | `p_cash_transaction_id uuid`, `p_reason text` |
| **Output** | `{reversal_id, reverses_id, amount}` |
| **Validasi** | Jenis `income` atau `expense` saja; belum pernah dibalik; sesi kas terbuka; pembalikan `income` tidak boleh membuat saldo sumber dana negatif; alasan wajib |
| **Otorisasi** | `has_perm(org,'finance.record')`; dana bersama sesuai `[Q-1 default]` |
| **Perilaku** | `expense` → header `expense_reversal` (arah `in`); `income` → header `income_reversal` (arah `out`). Alokasi pembalikan sama persis dengan alokasi asal (sumber dana dan nominal), dan `reverses_id` menunjuk header asal. Sumber dana dikunci berurutan sebelum saldo diperiksa |
| **Error** | `FORBIDDEN`, `NOT_FOUND`, `ALREADY_REVERSED`, `SESSION_CLOSED`, `INSUFFICIENT_FUND` |

### 2.7 `open_cash_session` — CASH-3 `[D-009]`

| | |
|---|---|
| **Tujuan** | Membuka sesi kas organisasi |
| **Input** | `p_organization_id uuid` |
| **Output** | `{session_id, organization_id, opening_balance, opened_at}` |
| **Validasi** | Tidak ada sesi `open` untuk organisasi; organisasi aktif |
| **Otorisasi** | **Hanya Super Admin** |
| **Perilaku** | `opening_balance` = `counted_cash` sesi tertutup terakhir, atau 0 bila belum ada |
| **Error** | `FORBIDDEN`, `SESSION_ALREADY_OPEN` |

### 2.7a Dukungan keuangan (Milestone 7)

| Objek | Jenis | Keterangan |
|---|---|---|
| `current_session_status(p_organization_id)` | RPC (definer) | `{status:'open'\|'closed', session_id, opened_at}` untuk semua anggota organisasi, tanpa saldo; non-anggota `NOT_FOUND` |
| `fund_balance(p_fund)` | Fungsi (definer) | Saldo sumber dana; `null` bila tidak berhak; dana bersama dihitung dari seluruh alokasi lintas organisasi |
| `v_fund_balances`, `v_cash_transactions` | View (invoker) | Saldo per sumber dana; mutasi kas dengan nama kategori, nama penginput, dan penanda `is_reversed` |
| `expense_categories` | Tabel | Dibaca semua pengguna aktif; ditulis Super Admin (kolom `name`, `sort_order`, `is_active`); diaudit |
| Bucket `receipts` | Storage | Nota pengeluaran; path `{organization_id}/{berkas}` |

**Aksi audit tambahan:** `cash.open`, `finance.income`, `finance.expense`, `finance.reverse`, `expense_category.create`, `expense_category.update`. `finance.record` mengimplikasikan hak lihat data keuangan organisasi; dana bersama hanya untuk Super Admin atau pengguna ber-`finance.record` di semua organisasi `[Q-1]`. Pembalikan pemasukan (`income_reversal`) ditolak `INSUFFICIENT_FUND` bila dana sudah dipakai.

### 2.8 `submit_cash_count` — CASH-5 `[A-1]`

| | |
|---|---|
| **Tujuan** | Menyimpan hitungan uang fisik sebelum penutupan |
| **Input** | `p_session_id uuid`, `p_counted_cash numeric` |
| **Output** | `{session_id, counted_cash, system_balance, difference_preview}` |
| **Validasi** | Sesi `open`; `p_counted_cash >= 0`; boleh diulang (nilai terakhir dipakai); setiap pengiriman diaudit |
| **Otorisasi** | `has_perm(org,'cash.count')` atau Super Admin |
| **Error** | `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR` |

### 2.9 `close_cash_session` — CASH-3, CASH-5, CASH-6 `[D-009]`

| | |
|---|---|
| **Tujuan** | Menutup sesi: menghitung selisih, mencatat adjustment, mengunci sesi |
| **Input** | `p_session_id uuid`, `p_close_note text default null` |
| **Output** | `{session_id, system_balance, counted_cash, difference, adjustment_cash_transaction_id, closed_at}` |
| **Validasi** | Sesi `open`; `counted_cash` sudah diisi (`COUNT_REQUIRED`); tidak ada transaksi yang sedang berjalan (mengambil kunci eksklusif sesi) |
| **Otorisasi** | **Hanya Super Admin** |
| **Perilaku** | `system_balance = opening + Σ masuk − Σ keluar`; `difference = counted − system`; bila ≠ 0, membuat header `count_adjustment` dengan alokasi ke `cash_variance` organisasi; mengisi kolom penutupan; audit log |
| **Error** | `FORBIDDEN`, `NOT_FOUND`, `COUNT_REQUIRED` |

### 2.9a Sesi Penjualan (Milestone 14)

Urutan operasional: buka kas → buka sesi penjualan → jual → tutup sesi penjualan → tutup kas.

| Fungsi | Input | Output | Otorisasi | Error |
|---|---|---|---|---|
| `open_sales_session` | `p_organization_id uuid` | `{session_id, organization_id, cash_session_id, opened_at}` | Hanya Super Admin | `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `SESSION_CLOSED`, `SALES_SESSION_ALREADY_OPEN` |
| `close_sales_session` | `p_session_id uuid` | `{session_id, cash_session_id, closed_at}` | Hanya Super Admin | `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `SALES_SESSION_CLOSED` |
| `report_sales_session` | `p_session_id uuid` | `{session, summary, transactions, cashiers}` | `report.view` | `UNAUTHENTICATED`, `NOT_FOUND`, `FORBIDDEN` |

- `close_sales_session` mengambil `FOR UPDATE`, sehingga menunggu penjualan yang sedang berjalan.
- `close_cash_session` kini juga menolak dengan `SALES_SESSION_OPEN`.
- `current_session_status` menambah `sales_status`, `sales_session_id`, `sales_opened_at`.
- View `v_sales_sessions` (invoker) untuk riwayat; `v_transactions` menambah `sales_session_id`.
- `void_sale` tidak berubah: pembatalan tidak bergantung pada status sesi penjualan.
- Aksi audit: `sales_session.open`, `sales_session.close`.

### 2.10 `set_member_access` — AUTH-3 `[D-001]`

| | |
|---|---|
| **Tujuan** | Mengatur akses dan izin seorang Admin pada satu organisasi |
| **Input** | `p_user_id uuid`, `p_organization_id uuid`, `p_access_level text null` (`view`, `manage`, atau null = hapus akses), `p_permissions text[]` |
| **Output** | `{user_id, organization_id, access_level, permissions}` |
| **Validasi** | Izin ∈ daftar sah; target adalah `admin` aktif; `view` tidak boleh memuat izin tulis (`pos.*`, `product.manage`, `inventory.adjust`, `finance.record`, `cash.count`) |
| **Otorisasi** | Hanya Super Admin |
| **Error** | `FORBIDDEN`, `VALIDATION_ERROR`, `NOT_FOUND` |

### 2.11 `set_visibility` — PUB-7 `[A-8]`

| | |
|---|---|
| **Input** | `p_key text`, `p_is_public boolean` |
| **Output** | `{key, is_public, updated_at}` |
| **Validasi** | `p_key` ∈ enam kunci sah |
| **Otorisasi** | Hanya Super Admin |

### 2.11a `set_app_setting` — pengaturan aplikasi (Milestone 3)

| | |
|---|---|
| **Tujuan** | Menyimpan pengaturan global; saat ini hanya `low_stock_threshold_default` `[QD-1]` |
| **Input** | `p_key text`, `p_value jsonb` |
| **Output** | `{key, value}` |
| **Validasi** | Kunci ∈ daftar sah; `low_stock_threshold_default` harus bilangan bulat 0 sampai 1.000.000 |
| **Otorisasi** | Hanya Super Admin |
| **Audit** | `setting.update` dengan nilai sebelum dan sesudah |
| **Error** | `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_ERROR` |

**Aksi audit yang tercatat sampai Milestone 5:** `member.access_update`, `member.access_revoke`, `organization.update`, `setting.update`, `user.create`, `user.set_active`, `user.reset_password`, `product.create`, `product.update`, `category.create`, `category.update` (produk dan kategori diaudit lewat trigger database, termasuk perubahan harga), `stock.adjust`. Audit hanya dapat dibaca Super Admin dan tidak dapat diubah atau dihapus `[AUD-2]`.

### 2.11b Katalog produk (tabel langsung, Milestone 4)

Produk dan kategori adalah satu-satunya data bisnis yang ditulis langsung ke tabel (bukan RPC), karena tidak mengubah kas maupun stok.

| | |
|---|---|
| **Tabel** | `categories`, `products` lewat PostgREST |
| **Kolom yang boleh ditulis klien** | `categories`: `organization_id` (hanya saat INSERT), `name`, `is_active`. `products`: `category_id`, `name`, `price`, `image_path`, `is_active`, `low_stock_threshold`, dan `organization_id` hanya saat INSERT |
| **Kolom terlindungi** | `stock_qty` (hanya RPC inventori dan POS), `created_by` (diisi server dari `auth.uid()`), `organization_id` pada UPDATE |
| **Otorisasi** | INSERT/UPDATE: `has_perm(org,'product.manage')`; SELECT: `can_view_org` |
| **Tanpa DELETE** | Tidak ada hak DELETE; produk dan kategori dinonaktifkan `[PROD-6]` |
| **Validasi** | Nama 1 sampai 120 (produk) atau 80 (kategori) karakter dan unik per organisasi tanpa memandang huruf besar; harga ≥ 0 dan `numeric(14,2)`; kategori harus dari organisasi yang sama; `image_path` harus diawali `{organization_id}/` |
| **Gambar** | Bucket privat `product-images`, maksimum 2 MB, JPG/PNG/WebP, path `{organization_id}/{nama-berkas}`; baca oleh anggota organisasi, tulis oleh `product.manage` |

### 2.12 Laporan (invoker, hanya baca) — RPT-1 sampai RPT-9

Semua berjalan dengan hak pemanggil (`SECURITY INVOKER`) sehingga RLS berlaku; parameter organisasi `null` = gabungan hanya untuk Super Admin.

| RPC | Input utama | Isi output |
|---|---|---|
| `report_sales` | `p_organization_id`, `p_from date`, `p_to date`, `p_session_id null` | Ringkasan, tren harian, produk terlaris, per kategori, daftar transaksi dibatalkan |
| `report_finance` | sama | Pemasukan per jenis (terpisah dari penjualan), pengeluaran per kategori, hasil operasional, selisih kas, saldo per sumber dana |
| `report_cashflow` | sama | Per sesi: saldo awal, masuk, keluar, adjustment, saldo akhir; mutasi |
| `report_expenses` | sama | Daftar dan ringkasan per kategori dan sumber dana; pembalikan ditandai |
| `report_inventory` | `p_organization_id` | Stok saat ini, pergerakan periode, produk berflag selisih |

Validasi: rentang maksimum 366 hari; `p_from <= p_to`. Otorisasi: `report.view` (dan `finance.view` untuk bagian keuangan). Laporan gabungan tidak menghitung ganda dana bersama: pengeluaran dihitung sekali pada organisasi pemilik pencatat, dan saldo dana bersama muncul satu kali `[A-6, D-012]`.

### 2.13 `check_integrity` — hanya Super Admin, hanya baca

Mengembalikan daftar pelanggaran integritas (DATABASE_SCHEMA Bagian 7). Tidak mengubah data.

---

## 3. Edge Functions (peran server)

| Fungsi | Tujuan | Otorisasi | Rahasia |
|---|---|---|---|
| `admin-user-management` | Membuat akun Admin, menonaktifkan atau mengaktifkan, mengatur ulang kata sandi `[AUTH-2, AUTH-7, AUTH-8]` | JWT pemanggil diverifikasi, wajib `super_admin` aktif | `SUPABASE_SERVICE_ROLE_KEY` hanya di environment fungsi |
| `public-api` (P1, hardening) | Gerbang untuk RPC publik dengan *rate limiting* dan cache singkat `[SEC-11]` | Publik; hanya memanggil `public_*` | Memakai kunci `anon`, bukan `service_role` |

`admin-user-management` tidak pernah mengembalikan kata sandi; pengaturan ulang memakai tautan atau kata sandi sementara yang wajib diganti. Detail alur di TECHNICAL_DESIGN Bagian 6.

---

## 4. RPC publik (peran `anon`) — PUB-1 sampai PUB-9

Semua fungsi `public_*`:

- `SECURITY DEFINER`, `STABLE`, `set search_path = ''`.
- Memeriksa `visibility_settings.is_public` untuk kategori terkait; bila `false`, mengembalikan `{"available": false}` tanpa data.
- Hanya mengembalikan **angka agregat**; tidak pernah id pengguna, nama penginput, nomor struk, atau baris transaksi `[A-8]`.
- Parameter `p_org_code text null` (`'BTWP'`, `'BUWP'`, null = gabungan) divalidasi terhadap daftar kode sah.
- Rentang waktu hanya dari daftar tetap: `p_range` ∈ `today`, `7d`, `all`.
- Batas hasil tetap (maksimum 20 baris) dan `statement_timeout` rendah.

| RPC | Layar mobile | Output |
|---|---|---|
| `public_overview` | M-01, M-02 | `{updated_at, orgs:[{code, name, total_sales, tx_count, items_sold, session_status?}], combined:{...}}` (`session_status` hanya bila `finance_summary` publik) |
| `public_sales_summary` | M-03 | `{total_sales, tx_count, items_sold, avg_per_tx}` untuk `p_range` |
| `public_sales_chart` | M-04 | `{granularity:'hour'|'day', points:[{t, total}]}` |
| `public_best_sellers` | M-05 | `{items:[{rank, product_name, qty_sold}]}` (maks. 10; tanpa harga modal) |
| `public_stock_status` | M-06 | `{items:[{product_name, category, status:'available'|'low'|'out'}]}` (tanpa angka negatif `[A-5]`) |
| `public_finance_summary` | M-01 | `{sales_total, expense_total, cash_balance}` hanya bila `finance_summary` publik |
| `public_info` | M-07 | Informasi statis: nama organisasi, deskripsi, versi, kebijakan data |

Respons selalu menyertakan `updated_at` (waktu server) untuk keterangan "Diperbarui hh:mm" di mobile.

**Penanganan error publik**: hanya `RATE_LIMITED`, `VALIDATION_ERROR` (parameter tidak sah), dan error server generik; tidak ada detail internal.

---

## 5. Ringkasan matriks otorisasi RPC

| RPC | Super Admin | Admin (izin) |
|---|---|---|
| `create_sale` | Ya | `pos.sell` (+ `pos.oversell` untuk oversell) |
| `void_sale` | Ya | `pos.void` |
| `adjust_stock` | Ya | `inventory.adjust` |
| `record_income`, `record_expense`, `reverse_cash_transaction` | Ya | `finance.record` |
| `open_cash_session`, `close_cash_session` | Ya | Tidak |
| `submit_cash_count` | Ya | `cash.count` |
| `open_sales_session`, `close_sales_session` | Ya | Tidak |
| `report_sales_session` | Ya | `report.view` |
| `set_member_access`, `set_visibility`, `check_integrity` | Ya | Tidak |
| `report_*` | Ya (gabungan juga) | `report.view` (+ `finance.view` untuk bagian keuangan) |
| `public_*` | — | Tanpa login (`anon`) |

---

## 6. Catatan implementasi Milestone 8 sampai 10

> Bagian ini mencatat bentuk akhir fungsi yang ditulis pada Milestone 8 sampai 10. Fungsi-fungsi ini **belum pernah dijalankan** (lihat `TESTING_REPORT.md`), kecuali bagian M8 yang berupa basis data.

| Fungsi | Milestone | Ringkasan |
|---|---|---|
| `submit_cash_count(p_session_id, p_counted_cash)` | M8 | Pemegang `cash.count` atau Super Admin; sesi harus terbuka; mengembalikan saldo sistem dan pratinjau selisih; diaudit (`cash.count`) |
| `close_cash_session(p_session_id, p_close_note)` | M8 | Hanya Super Admin; `FOR UPDATE` pada sesi sehingga menunggu penjualan berjalan; `COUNT_REQUIRED` bila uang fisik kosong; selisih dicatat `count_adjustment` ke `cash_variance`; diaudit (`cash.close`) |
| `cash_flow_summary(p_organization_id, p_session_id)` | M8 | Arus kas satu sesi; hasil operasional = penjualan bersih − pengeluaran bersih (tanpa modal dan selisih kas) |
| `dashboard_summary(p_organization_id, p_from, p_to)` | M8 | Invoker; `p_organization_id` null = gabungan (Super Admin); bagian keuangan `null` bila tidak berhak |
| `report_sales(p_org, p_from, p_to)` | M9 | Ringkasan, per hari, terlaris, per kategori, transaksi dibatalkan; butuh `report.view` |
| `report_finance(p_org, p_from, p_to)` | M9 | Hasil operasional, pemasukan non-penjualan terpisah, pengeluaran per kategori dan sumber dana, daftar pengeluaran, saldo sumber dana, sesi kas; butuh `report.view` **dan** hak keuangan |
| `report_inventory(p_org, p_from, p_to)` | M9 | Stok dan status, total pergerakan, daftar selisih stok |
| `set_visibility(p_key, p_is_public)` | M10 | Hanya Super Admin; diaudit (`visibility.update`) |
| `public_overview`, `public_sales_summary`, `public_sales_chart`, `public_best_sellers`, `public_stock_status`, `public_finance_summary`, `public_info` | M10 | Peran `anon`; hanya agregat; mengembalikan `{"available": false}` bila kategori dimatikan; rentang tetap `today`, `7d`, `all`; `statement_timeout` 3 detik |

Rentang laporan maksimum 366 hari (`VALIDATION_ERROR` bila melebihi).

---

## 7. Catatan Milestone 11: akses mode Gabungan dan Edge Function

| Fungsi | Ringkasan |
|---|---|
| `set_combined_access(p_user_id, p_allowed)` | Hanya Super Admin; target harus akun `admin` aktif (`NOT_FOUND` bila tidak); `p_allowed` null = `VALIDATION_ERROR`; diaudit `user.combined_access` hanya bila nilai berubah |
| `can_use_combined()` | Akun aktif yang Super Admin atau `can_view_combined` |
| `get_my_context()` | `profile` kini memuat `can_view_combined` (hanya untuk tampilan; backend tidak mempercayai klien) |
| `dashboard_summary(null, ...)` | Dapat dipakai akun yang disetujui; data tetap dibatasi RLS ke organisasi miliknya; `finance_visible` hanya true untuk Super Admin |

**Edge Function `admin-user-management`:**
- CORS memakai `ALLOWED_ORIGIN` (boleh dipisah koma) ditambah `http://localhost:5173`; header `Access-Control-Allow-Origin` hanya dikirim bila origin diizinkan; `x-client-info` diizinkan pada preflight.
- Galat basis data saat membaca profil pemanggil atau target dikembalikan `500 INTERNAL` (tidak lagi disamarkan sebagai `403`); `403` mencatat log `AUTH DIAGNOSTIC` berisi ID pemanggil, peran, dan status aktif saja.
- Pembuatan profil: `409 CONFLICT` hanya untuk kode PostgreSQL `23505`; galat lain `500 INTERNAL`. Akun auth yang sudah dibuat selalu dihapus kembali (kompensasi).

**Kasir mode Gabungan:** klien memanggil `create_sale` **satu kali per organisasi** dengan kunci idempotensi masing-masing; tidak ada RPC lintas organisasi. Uang diterima dipecah di klien (setiap organisasi menerima subtotalnya, sisa pada organisasi terakhir).

