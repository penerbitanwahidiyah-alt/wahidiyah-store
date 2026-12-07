# Wahidiyah Store — UI/UX Specification

| Item | Isi |
|---|---|
| Versi | 0.1 (Draft untuk persetujuan) |
| Tanggal | 20 November 2026 |
| Fase | Phase 2: UI/UX Design |
| Dasar | PRD v0.2 (disetujui) dan Decision Log D-001 sampai D-010 |
| Status | Menunggu persetujuan sebelum Phase 3 (Technical Design) |
| Kode aplikasi | Tidak ada; dokumen ini hanya spesifikasi desain |

**Catatan penting tentang gambar referensi.** Gambar dashboard yang dirujuk brief belum terlihat di percakapan ini. Arah visual di bawah disusun dari deskripsi teks brief (minimalis, monokrom, kartu membulat, glassmorphism halus). Setelah gambar diterima, token warna, kepadatan layout, dan gaya grafik akan diselaraskan dan perbedaannya dicatat di versi berikutnya.

**Keputusan baru yang dicatat.**

| ID | Topik | Keputusan | Status |
|---|---|---|---|
| D-010 | Persetujuan PRD | PRD v0.1 disetujui ("gas aja", 20 Nov 2026) beserta usulan default untuk A-1 sampai A-8 dan Q-1 sampai Q-6 sebagai *working decision*; dapat direvisi | Disetujui sebagai default kerja |

Referensi ke requirement memakai ID PRD (contoh: POS-4, CASH-3).

---

# Langkah 1. UX Architecture

## 1.1 Prinsip desain

1. **Kecepatan kasir di atas dekorasi.** Layar POS minim efek visual dan minim langkah.
2. **Kejelasan keuangan.** Pemasukan, pengeluaran, dan saldo kas langsung terbaca; modal tidak pernah tampil seperti pendapatan.
3. **Izin terlihat.** Menu dan tombol yang tidak boleh dipakai disembunyikan atau dinonaktifkan dengan alasan yang jelas; backend tetap menjadi penegak aturan.
4. **Tidak ada aksi keuangan yang diam-diam.** Aksi yang mengubah kas (simpan transaksi, tutup kas, pembatalan, adjustment) selalu memberi konfirmasi hasil.
5. **Satu bahasa visual.** Web dan mobile berbagi token desain yang sama.
6. **Status tidak hanya warna.** Setiap status memakai ikon atau label teks selain warna.

## 1.2 Sitemap web

```
Wahidiyah Store (Web)
├── /login
├── /dashboard
├── /kasir                         (POS)
├── /transaksi
│   └── /transaksi/:id             (detail + struk digital)
├── /produk
│   ├── /produk/baru
│   ├── /produk/:id
│   └── /produk/kategori
├── /inventori
│   └── /inventori/pergerakan
├── /keuangan
│   ├── /keuangan/pemasukan
│   ├── /keuangan/pengeluaran
│   │   └── /keuangan/pengeluaran/baru
│   ├── /keuangan/sumber-dana
│   ├── /keuangan/cash-flow
│   └── /keuangan/sesi-kas         (buka/tutup: Super Admin)
├── /laporan
│   ├── /laporan/penjualan
│   ├── /laporan/keuangan
│   ├── /laporan/cash-flow
│   ├── /laporan/pengeluaran
│   └── /laporan/inventori
├── /pengguna                      (Super Admin)
├── /organisasi                    (Super Admin)
└── /pengaturan                    (Super Admin)
    ├── /pengaturan/visibilitas-publik
    ├── /pengaturan/kategori-pengeluaran
    └── /pengaturan/audit-log
```

## 1.3 Sitemap mobile (publik)

```
Wahidiyah Store (Mobile)  — tanpa login
├── Beranda          (dashboard ringkasan)
├── Organisasi       (BTWP | BUWP)
│   └── Ringkasan organisasi
├── Penjualan
│   ├── Ringkasan penjualan
│   ├── Grafik penjualan
│   └── Produk terlaris
├── Stok             (ringkasan stok yang disetujui)
└── Info             (informasi publik)
```

Navigasi mobile memakai *bottom tab* lima item: Beranda, Organisasi, Penjualan, Stok, Info.

## 1.4 Struktur navigasi web

- **Sidebar kiri** (dapat diciutkan): grup menu mengikuti sitemap.
- **Top bar**: pemilih organisasi, chip status sesi kas, filter tanggal global (di halaman yang relevan), menu pengguna.
- **Mode Kasir**: layar `/kasir` memakai tata letak penuh dengan sidebar otomatis menciut agar area produk dan keranjang maksimal; tombol "Keluar dari Kasir" kembali ke dashboard.
- **Breadcrumb** hanya di halaman bersarang (form, detail).

### Navigasi sadar izin

| Menu | Super Admin | Admin | Syarat Admin |
|---|---|---|---|
| Dashboard | Ya | Ya | `org.access` ≥ `view` |
| Kasir | Ya | Ya | `pos.sell` |
| Transaksi | Ya | Ya | `org.access` ≥ `view` |
| Produk, Kategori | Ya | Sebagian | Lihat: `view`; ubah: `product.manage` |
| Inventori | Ya | Sebagian | Lihat: `view`; ubah: `inventory.adjust` |
| Pemasukan, Pengeluaran, Sumber dana | Ya | Sebagian | `finance.view` (lihat), `finance.record` (catat) |
| Cash Flow | Ya | Sebagian | `finance.view` |
| Sesi Kas (buka/tutup) | Ya | Tidak | Hanya Super Admin `[D-009]` |
| Input uang fisik saat tutup kas | Ya | Sebagian | `cash.count` `[A-1]` |
| Laporan | Ya | Sebagian | `report.view` |
| Laporan gabungan | Ya | Tidak | Hanya Super Admin (kecuali ditetapkan lain) |
| Pengguna, Organisasi, Pengaturan | Ya | Tidak | — |

**Pemilih organisasi.** Admin hanya melihat organisasi yang izin `org.access`-nya bukan `none`. Bila hanya satu organisasi, pemilih ditampilkan sebagai label tetap. Super Admin mendapat opsi tambahan "Gabungan".

## 1.5 User journeys

| Persona | Tujuan | Ringkasan perjalanan |
|---|---|---|
| Kasir | Melayani pembeli cepat | Login → Kasir → cari produk → keranjang → bayar tunai → struk opsional → pembeli berikutnya |
| Admin keuangan | Mencatat biaya event | Pengeluaran baru → isi data → bagi sumber dana → simpan → lihat saldo sumber dana berubah |
| Super Admin | Mengendalikan kas | Buka sesi kas → pantau → tutup kas bersama Admin yang menghitung uang fisik → tinjau selisih → laporan |
| Pemantau publik | Memantau penjualan | Buka aplikasi → dashboard langsung tampil → pilih organisasi → lihat grafik dan produk terlaris |

## 1.6 User flows

### Flow A. Transaksi kasir

1. Kasir membuka **Kasir**.
2. Sistem memeriksa sesi kas. Bila **tertutup**, layar menampilkan keadaan terkunci: "Kas belum dibuka. Hubungi Super Admin." `[A-3]`
3. Kasir mencari atau memilih produk; tiap sentuhan menambah 1 ke keranjang.
4. Kasir mengatur kuantitas atau menghapus item.
5. Kasir menekan **Bayar**.
6. Dialog pembayaran menampilkan total; kasir memasukkan uang diterima (atau tombol cepat: *Uang pas*, nominal pecahan).
7. Sistem menghitung kembalian secara langsung.
8. Kasir menekan **Selesaikan**; tombol nonaktif dengan indikator proses (anti-klik ganda).
9. Berhasil: layar sukses menampilkan nomor transaksi, kembalian, dan tombol **Struk** (opsional) serta **Transaksi Baru**.
10. Gagal: pesan error spesifik; keranjang tetap utuh agar bisa dicoba ulang.

**Cabang stok kurang.** Tanpa izin `pos.oversell`: item ditandai "Stok tidak cukup" dan **Bayar** ditolak. Dengan izin: dialog peringatan meminta konfirmasi dan alasan singkat; transaksi diberi flag `[D-005]`.

### Flow B. Pengeluaran dengan beberapa sumber dana

1. Admin membuka **Pengeluaran baru**.
2. Mengisi tanggal, kategori, deskripsi, nominal, dan (opsional) lampiran nota.
3. Bagian **Sumber Dana** menampilkan baris alokasi dengan saldo tersedia per sumber.
4. Admin menambah baris alokasi dan mengisi nominal.
5. Penghitung langsung menampilkan **Sisa belum teralokasi**; bila ≠ 0, tombol Simpan nonaktif.
6. Bila alokasi melebihi saldo sumber, baris diberi pesan "Melebihi saldo".
7. Simpan → konfirmasi → saldo sumber dana diperbarui.

### Flow C. Buka dan tutup kas

1. **Buka kas** (Super Admin): pilih organisasi → tinjau saldo awal (dari saldo akhir sesi sebelumnya) → konfirmasi → sesi berstatus *Terbuka*.
2. **Tutup kas**: Super Admin memulai penutupan → layar menampilkan saldo sistem.
3. Admin berizin `cash.count` memasukkan jumlah uang fisik `[A-1]`.
4. Sistem menampilkan selisih (lebih, kurang, atau cocok) beserta kolom catatan.
5. Super Admin meninjau dan mengonfirmasi (dialog dengan ringkasan: saldo sistem, uang fisik, selisih).
6. Sesi *Tertutup*; adjustment selisih tercatat; ringkasan sesi dapat dilihat dan dicetak.

### Flow D. Pembatalan transaksi `[A-4]`

1. Pengguna berizin `pos.void` membuka detail transaksi.
2. Menekan **Batalkan transaksi**.
3. Dialog meminta alasan (wajib) dan menjelaskan dampak: stok dikembalikan, reversal tercatat, riwayat asli tetap ada.
4. Konfirmasi → status menjadi *Dibatalkan*; entri reversal tampil di riwayat.
5. Bila sesi kas tertutup, aksi hanya tersedia untuk Super Admin `[Q-3 default]`.

### Flow E. Penyesuaian stok

1. Admin berizin membuka **Inventori** → pilih produk → **Sesuaikan stok**.
2. Memilih jenis (tambah, kurang, penyesuaian), jumlah, dan alasan (wajib).
3. Pratinjau stok sebelum dan sesudah.
4. Simpan → muncul di riwayat pergerakan stok.

### Flow F. Pengaturan izin Admin `[D-001]`

1. Super Admin membuka **Pengguna** → pilih Admin.
2. Tab **Akses Organisasi** menampilkan tabel BTWP dan BUWP dengan pilihan `Tidak ada`, `Lihat`, `Kelola`.
3. Tab **Izin Fitur** berisi sakelar per izin (`pos.sell`, `pos.oversell`, `pos.void`, dan seterusnya) per organisasi.
4. Simpan → konfirmasi → perubahan tercatat di audit log.

### Flow G. Monitoring publik (mobile)

1. Pengguna membuka aplikasi; **Beranda** langsung tampil tanpa login.
2. Memilih organisasi (BTWP, BUWP, atau gabungan).
3. Menjelajah penjualan, grafik, produk terlaris, dan stok.
4. Tarik ke bawah untuk memuat ulang; keterangan "Diperbarui hh:mm".
5. Bila jaringan gagal: tampil data terakhir (bila ada) dengan banner "Tidak terhubung" dan tombol **Coba lagi**.

---

# Langkah 2. Wireframe Aplikasi Web

**Legenda.** `[ ]` tombol atau input, `( )` pilihan, `▢` kartu, `░` area grafik, `…` konten berulang. Semua angka dan nama di wireframe adalah **placeholder skematik**, bukan data.

**Kerangka umum (semua halaman kecuali Login dan Kasir)**

```
┌────────────┬──────────────────────────────────────────────────────────┐
│ SIDEBAR    │ TOP BAR:  [Organisasi ▾]  (● Kas Terbuka)  [Tanggal ▾] [👤]│
│  Dashboard ├──────────────────────────────────────────────────────────┤
│  Kasir     │ Judul Halaman                          [Aksi utama]      │
│  Transaksi │ ──────────────────────────────────────────────────────── │
│  Produk    │                                                          │
│  Inventori │                  AREA KONTEN                             │
│  Keuangan  │                                                          │
│  Laporan   │                                                          │
│  ...       │                                                          │
└────────────┴──────────────────────────────────────────────────────────┘
```

## W-01. Login

```
┌──────────────────────────────────────────────┐
│                 Wahidiyah Store              │
│                                              │
│   ┌──────────────────────────────────────┐   │
│   │  Masuk                               │   │
│   │  [ Email                           ] │   │
│   │  [ Kata sandi              (mata) ]  │   │
│   │  [        Masuk        ]             │   │
│   │  Pesan error inline di bawah input   │   │
│   └──────────────────────────────────────┘   │
└──────────────────────────────────────────────┘
```

- Tidak ada tombol registrasi `[AUTH-2]`.
- Error generik ("Email atau kata sandi salah") agar tidak membocorkan keberadaan akun.
- Akun nonaktif: pesan "Akun tidak aktif. Hubungi Super Admin."
- Fokus otomatis di kolom email; Enter mengirim.

## W-02. Dashboard utama

```
┌──────────────────────────────────────────────────────────────────────┐
│ Ringkasan  [Hari ini ▾]  [BTWP | BUWP | Gabungan]                     │
├────────────┬────────────┬────────────┬────────────┬──────────────────┤
│▢ Penjualan │▢ Transaksi │▢ Produk    │▢ Pengeluaran│▢ Saldo Kas       │
│  Rp ···    │  ···       │  terjual ··│  Rp ···    │  Rp ···          │
├────────────┴────────────┴────────────┼────────────┴──────────────────┤
│ ▢ Tren Penjualan                     │ ▢ Produk Terlaris             │
│ ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │  1. ······  ██████            │
│ ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │  2. ······  ████              │
├──────────────────────────────────────┼───────────────────────────────┤
│ ▢ Transaksi Terbaru                  │ ▢ Status Sesi Kas & Sumber Dana│
│  #··· waktu  penginput  Rp ···       │  ● Terbuka   Saldo awal Rp ··· │
│  …                                   │  Modal · Penjualan · Tambahan  │
└──────────────────────────────────────┴───────────────────────────────┘
```

- Pemisahan visual: **Penjualan** (pendapatan) dan **Saldo Kas** dalam kartu berbeda; modal hanya muncul di kartu Sumber Dana `[FIN-3]`.
- Kartu hanya tampil sesuai izin (`finance.view` untuk Pengeluaran, Saldo Kas, Sumber Dana).
- Mode "Gabungan" hanya untuk Super Admin.
- Kartu Pengeluaran dan Saldo Kas dibedakan dengan ikon dan label panah (masuk, keluar), bukan hanya warna.

## W-03. Kasir (POS)

Dirancang **tablet-first** (landscape 1024×768 atau lebih).

```
┌──────────────────────────────────────────────────────────────────────┐
│ ← Keluar Kasir      [BTWP]   ● Kas Terbuka          Kasir: <nama>     │
├───────────────────────────────────────────┬──────────────────────────┤
│ [🔍 Cari produk…  ( / )]                   │ KERANJANG                │
│ ( Semua )( Kategori A )( Kategori B )…    │ ┌──────────────────────┐ │
│ ┌────────┐┌────────┐┌────────┐┌────────┐  │ │ Nama produk   [−] 2 [+]│ │
│ │ [foto] ││ [foto] ││ [foto] ││ [foto] │  │ │ Rp ··· × 2   Rp ···  [🗑]│ │
│ │ Nama   ││ Nama   ││ Nama   ││ Nama   │  │ └──────────────────────┘ │
│ │ Rp ··· ││ Rp ··· ││ Rp ··· ││ Rp ··· │  │ …                        │
│ │ stok ··││ stok ··││ HABIS  ││ stok ··│  │ ──────────────────────── │
│ └────────┘└────────┘└────────┘└────────┘  │ Total          Rp ···    │
│ …                                          │ [Kosongkan]  [  BAYAR  ] │
└───────────────────────────────────────────┴──────────────────────────┘
```

**Dialog Pembayaran**

```
┌──────────────────────────────────────┐
│ Pembayaran Tunai                   ✕ │
│ Total                      Rp ···    │
│ Uang diterima  [ Rp ········ ]       │
│ ( Uang pas )( 50rb )( 100rb )( … )   │
│ Kembalian                  Rp ···    │
│ [ Batal ]        [ Selesaikan ]      │
└──────────────────────────────────────┘
```

- Pembayaran **tunai saja** `[D-004]`; tidak ada pilihan metode.
- **Selesaikan** nonaktif bila uang diterima < total.
- Kartu produk: ketuk = tambah 1; ketuk-tahan atau ikon "+" untuk menentukan jumlah.
- Produk stok 0: lencana "HABIS"; tanpa izin `pos.oversell` tidak dapat ditambahkan; dengan izin, kartu tampil dengan peringatan.
- Pintasan keyboard desktop: `/` fokus pencarian, `Enter` tambah produk hasil pencarian teratas, `F2` bayar, `Esc` tutup dialog.
- Mode terkunci jika kas tertutup `[A-3]`: area produk di-nonaktifkan dengan pesan.
- Area sentuh produk dan tombol minimal 48×48 px.

## W-04. Manajemen Produk (daftar)

```
┌──────────────────────────────────────────────────────────────────────┐
│ Produk                                        [+ Produk baru]        │
│ [🔍 Cari]  [Kategori ▾]  [Status ▾]                                   │
├──────────────────────────────────────────────────────────────────────┤
│ Foto │ Nama │ Kategori │ Harga │ Stok │ Status │ Aksi                  │
│ …    │ …    │ …        │ Rp ···│ ···  │ ● Aktif│ [Ubah]                │
└──────────────────────────────────────────────────────────────────────┘
```

- Tombol **Produk baru** dan **Ubah** hanya untuk `product.manage`; selain itu tabel hanya-baca.
- Nonaktifkan produk menggantikan hapus bila produk sudah memiliki transaksi `[PROD-6]`.
- Pagination atau pemuatan bertahap; pencarian dengan jeda ketik singkat.

## W-05. Form Produk

```
┌──────────────────────────────────────────────┐
│ Produk Baru / Ubah Produk                    │
│ [ Nama produk *          ]                   │
│ [ Kategori * ▾ ]   [ Harga jual (Rp) * ]     │
│ Status ( ● Aktif ) ( ○ Nonaktif )            │
│ Gambar  [ Unggah ]  pratinjau                │
│ Organisasi: BTWP (tetap, dari konteks)       │
│ [ Batal ]                    [ Simpan ]      │
└──────────────────────────────────────────────┘
```

- Validasi inline: nama wajib, harga angka ≥ 0, ukuran dan tipe gambar dibatasi.
- Perubahan harga menampilkan catatan: "Tidak mengubah transaksi lama" `[PROD-5]`.
- Stok awal tidak diisi di form ini; dikelola lewat Inventori agar tercatat sebagai pergerakan stok.

## W-06. Manajemen Kategori

Daftar kategori produk dengan aksi tambah, ubah nama, dan nonaktifkan; jumlah produk per kategori ditampilkan. Dialog kecil (modal) untuk tambah atau ubah. Kategori yang masih dipakai tidak dapat dihapus, hanya dinonaktifkan.

## W-07. Inventori

```
┌──────────────────────────────────────────────────────────────────────┐
│ Inventori                       [Riwayat pergerakan]                  │
│ [🔍 Cari]  [Kategori ▾]  ( Semua )( Menipis )( Habis )( Selisih )     │
├──────────────────────────────────────────────────────────────────────┤
│ Produk │ Kategori │ Stok │ Status │ Aksi                              │
│ …      │ …        │ ···  │ Tersedia / Menipis / Habis / ⚠ Selisih │ [Sesuaikan]│
└──────────────────────────────────────────────────────────────────────┘
```

- Stok negatif akibat oversell tampil dengan lencana "⚠ Selisih" dan angka asli (hanya di web internal) `[INV-7]`.
- Definisi ambang "Menipis" menunggu konfirmasi (Pertanyaan Desain QD-1).
- **Sesuaikan** membuka dialog: jenis (tambah, kurang, penyesuaian), jumlah, alasan, pratinjau stok sebelum dan sesudah.

## W-08. Pergerakan Stok

Tabel kronologis: waktu, produk, jenis (Masuk, Keluar, Penyesuaian, Penjualan, Pembatalan), jumlah (+/−), alasan, referensi transaksi (tautan), penginput. Filter: produk, jenis, rentang tanggal. Hanya-baca; tidak ada aksi ubah atau hapus `[BR-7]`.

## W-09. Riwayat Transaksi

```
┌──────────────────────────────────────────────────────────────────────┐
│ Transaksi                                                             │
│ [🔍 No./penginput]  [Tanggal ▾]  [Status ▾]  [Flag ▾]                 │
├──────────────────────────────────────────────────────────────────────┤
│ No. │ Waktu │ Penginput │ Item │ Total │ Status │ Flag               │
│ …   │ …     │ …         │ ··   │ Rp ···│ Selesai / Dibatalkan │ ⚠ │
└──────────────────────────────────────────────────────────────────────┘
```

Klik baris membuka detail. Filter "Flag" menampilkan transaksi oversell.

## W-10. Detail Transaksi

```
┌──────────────────────────────────────────────────────────────┐
│ ← Transaksi  #·····          Status: ● Selesai               │
│ Waktu · Penginput · Organisasi                               │
│ ┌ Item ─────────────────────────────────────────────────┐    │
│ │ Produk │ Harga saat transaksi │ Qty │ Subtotal         │    │
│ └───────────────────────────────────────────────────────┘    │
│ Total · Uang diterima · Kembalian                            │
│ ⚠ Flag oversell (jika ada) + alasan                          │
│ [Lihat struk]  [Cetak/Bagikan]  [Batalkan transaksi]*        │
│ Riwayat: dibuat · dibatalkan (alasan, oleh, waktu) · reversal│
└──────────────────────────────────────────────────────────────┘
```

\* Tombol Batalkan hanya untuk `pos.void` `[A-4]`. Struk digital tampil sebagai panel sempit yang dapat dicetak lewat browser `[D-008]`.

## W-11. Manajemen Pemasukan

Daftar pemasukan non-penjualan (modal awal, dana tambahan, pemasukan lain) dengan kolom tanggal, jenis, cakupan (organisasi atau Bersama), nominal, penginput. Penjualan **tidak** diinput di sini (otomatis dari POS) dan ditampilkan sebagai ringkasan tersendiri bertuliskan "Pendapatan penjualan (otomatis)".

Form **Pemasukan baru** (dialog): jenis, cakupan (BTWP, BUWP, atau Bersama `[A-7]`), tanggal, nominal, catatan. Teks bantu pada jenis "Modal awal" dan "Dana tambahan": "Bukan pendapatan; tidak dihitung dalam hasil operasional."

## W-12. Manajemen Pengeluaran

Tabel: tanggal, kategori, deskripsi, nominal, ringkasan sumber dana (misal "2 sumber"), penginput, status (Aktif, Direversal). Filter: tanggal, kategori, sumber dana. Klik baris membuka rincian alokasi dan nota. Koreksi lewat **Reversal** atau **Adjustment** dengan alasan; tidak ada tombol hapus `[FIN-9]`.

## W-13. Form Pengeluaran

```
┌────────────────────────────────────────────────────────────┐
│ Pengeluaran Baru                                           │
│ [Tanggal *]  [Kategori * ▾]  [Nominal (Rp) *]              │
│ [Deskripsi *                                  ]            │
│ Nota (opsional) [ Unggah ]                                 │
│ ── Sumber Dana ──────────────────────────────────────────  │
│ [Modal Awal BTWP ▾] saldo Rp ···   [ Rp ····· ]      [🗑]   │
│ [Hasil Penjualan BTWP ▾] saldo Rp ··· [ Rp ····· ]   [🗑]   │
│ [+ Tambah sumber dana]            [Bagi otomatis]          │
│ Teralokasi Rp ··· dari Rp ···    Sisa: Rp 0 ✓              │
│ [ Batal ]                              [ Simpan ]          │
└────────────────────────────────────────────────────────────┘
```

- **Sisa belum teralokasi** selalu terlihat. Simpan aktif hanya jika sisa = 0 dan tidak ada baris melebihi saldo `[FUND-4, FUND-5]`.
- Baris alokasi menampilkan saldo tersedia sumber dana; kesalahan: "Melebihi saldo".
- Opsi "Modal Bersama" muncul sesuai izin `[FUND-7, Q-1 default]` dan diberi label "Bersama".
- Tombol **Bagi otomatis** hanya membantu pengisian; pengguna tetap meninjau.
- Penginput terisi otomatis dari akun masuk dan tidak dapat diubah `[D-007]`.

## W-14. Dashboard Cash Flow

```
┌──────────────────────────────────────────────────────────────────────┐
│ Cash Flow   [Sesi: Sesi aktif ▾]   [BTWP ▾]                           │
├───────────┬───────────┬───────────┬───────────┬──────────────────────┤
│Saldo Awal │ + Kas     │ − Kas     │ = Saldo   │ Hasil Operasional    │
│           │   Masuk   │   Keluar  │   Akhir   │ (penjualan − biaya)  │
├───────────┴───────────┴───────────┴───────────┴──────────────────────┤
│ Saldo per Sumber Dana                                                │
│ Modal Awal · Modal Bersama · Hasil Penjualan · Dana Tambahan · Lain   │
├──────────────────────────────────────────────────────────────────────┤
│ ░░ Grafik arus kas (masuk vs keluar) ░░                              │
├──────────────────────────────────────────────────────────────────────┤
│ Mutasi terbaru: waktu │ jenis │ keterangan │ masuk │ keluar │ penginput │
└──────────────────────────────────────────────────────────────────────┘
```

- Rumus ditampilkan jelas: **Saldo Akhir = Saldo Awal + Masuk − Keluar** `[CASH-1]`.
- Hasil Operasional memiliki teks bantu: "Tidak termasuk modal awal dan dana tambahan" `[CASH-10]`.

## W-14b. Sesi Kas (Super Admin)

```
┌──────────────────────────────────────────────────────────────┐
│ Sesi Kas — BTWP     Status: ● Terbuka sejak ·····            │
│ Saldo awal Rp ···   Saldo sistem saat ini Rp ···             │
│ [ Mulai Tutup Kas ]                                          │
├──────────────────────────────────────────────────────────────┤
│ Tutup Kas                                                    │
│ Saldo sistem          Rp ···                                 │
│ Uang fisik (diisi petugas berizin)  [ Rp ······ ]            │
│ Selisih               ± Rp ···   (Cocok / Lebih / Kurang)    │
│ Catatan               [                    ]                 │
│ [ Batal ]                  [ Tinjau & Konfirmasi ]           │
├──────────────────────────────────────────────────────────────┤
│ Riwayat sesi: buka │ tutup │ saldo awal │ akhir │ selisih     │
└──────────────────────────────────────────────────────────────┘
```

- Kas tertutup: tombol utama **Buka Kas**.
- Konfirmasi tutup kas memakai dialog ringkasan dan tidak dapat dibatalkan setelah dikonfirmasi; koreksi lewat adjustment baru `[A-2]`.

## W-15. Laporan Keuangan

Filter: organisasi (BTWP, BUWP, Gabungan untuk Super Admin), rentang tanggal atau sesi kas. Bagian: (1) Pemasukan per jenis, **dipisahkan** dari pendapatan penjualan; (2) Pengeluaran per kategori; (3) Hasil operasional; (4) Saldo per sumber dana; (5) Catatan dana bersama `[A-6, Q-1]`. Tombol **Ekspor** (CSV, PDF) `[RPT-8]`.

## W-16. Laporan Penjualan

Filter sama. Bagian: ringkasan (total, jumlah transaksi, produk terjual), grafik tren, tabel produk terlaris, tabel per kategori, daftar transaksi dibatalkan sebagai reversal. Tombol **Ekspor**.

Halaman laporan lain (Cash Flow, Pengeluaran, Inventori) memakai pola yang sama: filter di atas, ringkasan kartu, grafik, tabel rincian, ekspor.

## W-17. Manajemen Pengguna (Super Admin)

```
┌──────────────────────────────────────────────────────────────┐
│ Pengguna                                   [+ Admin baru]    │
│ Nama │ Email │ Peran │ Akses (BTWP / BUWP) │ Status │ [Ubah] │
├──────────────────────────────────────────────────────────────┤
│ Detail pengguna:  [Profil] [Akses Organisasi] [Izin Fitur]   │
│  Akses Organisasi:  BTWP ( Tidak ada | Lihat | Kelola )       │
│                     BUWP ( Tidak ada | Lihat | Kelola )       │
│  Izin Fitur (per organisasi): sakelar pos.sell, pos.oversell, │
│   pos.void, product.manage, inventory.adjust, finance.record, │
│   finance.view, report.view, cash.count                       │
└──────────────────────────────────────────────────────────────┘
```

- Nonaktifkan akun menggantikan hapus `[AUTH-7]`.
- Perubahan izin meminta konfirmasi dan tercatat di audit log.
- Peringatan saat memberi `pos.oversell` atau `pos.void`: dampaknya dijelaskan singkat.

## W-18. Pengaturan Organisasi (Super Admin)

Daftar BTWP dan BUWP; ubah nama tampilan dan logo; lihat status sesi kas, ringkasan sumber dana, dan daftar Admin yang memiliki akses. Pembuatan organisasi di luar dua organisasi awal bukan bagian MVP `[ORG-1]`.

## W-19. Pengaturan Sistem (Super Admin)

Tab:

1. **Visibilitas Publik**: sakelar per kategori data mobile (total penjualan dan transaksi, grafik, produk terlaris, ringkasan organisasi, info stok, ringkasan keuangan) dengan pratinjau tampilan mobile `[PUB-7]`. Perubahan meminta konfirmasi dan tercatat.
2. **Kategori Pengeluaran**: kelola daftar kategori `[FIN-6]`.
3. **Audit Log**: tabel (waktu, pelaku, aksi, objek, ringkasan perubahan) dengan filter; hanya-baca `[AUD-3]`.
4. **Sesi dan Keamanan**: durasi sesi dan kebijakan kata sandi (rinciannya di Phase 3).

---

# Langkah 3. Wireframe Aplikasi Mobile (Publik)

Aturan umum: **tanpa login, tanpa registrasi, hanya baca**. Tidak ada tombol ubah, tambah, atau hapus. Hanya angka agregat `[PUB-4]`. Data diambil dari view atau RPC publik `[PUB-5]`.

**Kerangka**

```
┌────────────────────────────┐
│ Wahidiyah Store   [BTWP ▾] │  ← pemilih: BTWP / BUWP / Gabungan
├────────────────────────────┤
│        KONTEN              │
│  (tarik ke bawah: muat ulang)│
├────────────────────────────┤
│ Beranda Organisasi Penjualan Stok Info │
└────────────────────────────┘
```

## M-01. Dashboard (Beranda)

```
┌────────────────────────────┐
│ Ringkasan Hari Ini         │
│ ┌────────────────────────┐ │
│ │ Total Penjualan        │ │
│ │ Rp ···                 │ │
│ └────────────────────────┘ │
│ ┌──────────┐ ┌──────────┐  │
│ │Transaksi │ │ Terjual  │  │
│ │  ···     │ │  ···     │  │
│ └──────────┘ └──────────┘  │
│ ▢ Grafik Penjualan ░░░░░░  │
│ ▢ Produk Terlaris  1 2 3   │
│ ▢ Ringkasan Keuangan*      │
│ Diperbarui hh:mm           │
└────────────────────────────┘
```

\* Hanya tampil bila kategori diaktifkan Super Admin.

## M-02. Ringkasan Organisasi

Kartu per organisasi (BTWP, BUWP): total penjualan, jumlah transaksi, status sesi kas (Terbuka atau Tertutup) bila kategori ringkasan diizinkan. Mengetuk kartu memfilter seluruh tab ke organisasi itu. Pada pilihan "Gabungan", ada kartu total gabungan tanpa penghitungan ganda dana bersama `[A-6]`.

## M-03. Ringkasan Penjualan

Segmen waktu: *Hari ini*, *7 hari*, *Semua*. Kartu: total penjualan, jumlah transaksi, produk terjual, rata-rata per transaksi. Tanpa daftar transaksi individual.

## M-04. Grafik Penjualan

Grafik garis (tren harian) dan batang (per jam bila *Hari ini*). Ketuk titik menampilkan tooltip nilai. Tersedia **tabel alternatif** ringkas di bawah grafik untuk keterbacaan dan aksesibilitas.

## M-05. Produk Terlaris

Daftar peringkat 1 sampai N (nama produk, jumlah terjual) dengan batang proporsional. Tanpa harga modal atau data keuangan internal.

## M-06. Ringkasan Stok (disetujui)

Daftar produk dengan **status**: Tersedia, Menipis, Habis `[A-5]`. Tidak menampilkan angka negatif dan tidak menampilkan flag selisih internal. Filter status; pencarian produk.

## M-07. Informasi Publik

Konten statis dan informasi organisasi (nama, deskripsi singkat, versi aplikasi, kebijakan data yang ditampilkan). Isi pastinya ditentukan pemilik produk (Pertanyaan Desain QD-2).

## Status layar mobile

| Status | Tampilan |
|---|---|
| Loading awal | Skeleton kartu (tanpa spinner penuh layar) |
| Kosong | Ikon + "Belum ada data penjualan" |
| Kategori dimatikan Super Admin | Bagian disembunyikan sepenuhnya, bukan kosong |
| Offline dengan data tersimpan | Banner "Tidak terhubung. Menampilkan data terakhir" + waktu pembaruan |
| Offline tanpa data | Layar error + tombol **Coba lagi** |
| Error server | Pesan ramah + **Coba lagi**; tanpa detail teknis |

---

# Langkah 4. Design System

## 4.1 Prinsip visual

Modern minimalis, monokrom (hitam, putih, abu netral), lapang, kartu membulat, bayangan lembut, glassmorphism **halus dan terbatas**, tipografi bersih, grafik elegan, minim noise `[Brief Part 4]`. Aksen warna hanya untuk status keuangan.

## 4.2 Palet warna (token)

**Netral**

| Token | Hex | Penggunaan |
|---|---|---|
| `--bg` | `#F7F7F8` | Latar halaman |
| `--surface` | `#FFFFFF` | Kartu, tabel, dialog |
| `--surface-2` | `#F1F1F3` | Area sekunder, baris zebra, input nonaktif |
| `--border` | `#E4E4E7` | Garis halus |
| `--border-strong` | `#D4D4D8` | Input fokus netral, pemisah |
| `--text` | `#0A0A0B` | Teks utama |
| `--text-muted` | `#5F5F69` | Teks sekunder (kontras ≥ 4.5:1 di atas `--surface`) |
| `--primary` | `#0A0A0B` | Tombol utama, elemen aktif |
| `--primary-fg` | `#FFFFFF` | Teks di atas primary |

**Aksen status keuangan**

| Status | Teks/ikon | Latar lembut | Arti |
|---|---|---|---|
| Pemasukan / positif | `#15803D` | `#ECFDF3` | Kas masuk, selisih lebih |
| Pengeluaran / negatif | `#B91C1C` | `#FEF2F2` | Kas keluar, selisih kurang, error |
| Peringatan | `#B45309` | `#FFFBEB` | Stok menipis, oversell, kas tertutup |
| Informasi | `#1D4ED8` | `#EFF6FF` | Catatan, sesi terbuka |

Warna aksen selalu dipasangkan dengan **ikon dan teks** (misalnya ▲ Masuk, ▼ Keluar). Warna tidak pernah menjadi satu-satunya pembeda `[NFR-8]`.

**Mode gelap** tidak termasuk MVP; token disusun agar dapat ditambahkan nanti (P2).

## 4.3 Tipografi

- Font: **Inter** dengan fallback `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`.
- Angka uang dan tabel memakai `font-variant-numeric: tabular-nums` agar kolom sejajar.
- Format uang: `Rp150.000` (titik pemisah ribuan, tanpa desimal kecuali dibutuhkan).

| Gaya | Ukuran / tinggi baris | Bobot | Penggunaan |
|---|---|---|---|
| Display | 32 / 40 | 600 | Angka utama dashboard |
| H1 | 24 / 32 | 600 | Judul halaman |
| H2 | 20 / 28 | 600 | Judul kartu atau seksi |
| H3 | 16 / 24 | 600 | Sub-judul |
| Body | 14 / 20 | 400 | Teks umum, tabel |
| Body-lg | 16 / 24 | 400 | Teks kasir |
| Caption | 12 / 16 | 500 | Label, bantuan, lencana |
| POS-price | 20 / 28 | 600 | Harga di kartu produk kasir |
| POS-total | 28 / 36 | 700 | Total keranjang |

## 4.4 Spacing, grid, radius, bayangan

**Spacing** berbasis kelipatan 4 px: 4, 8, 12, 16, 24, 32, 48, 64.

**Grid**

| Perangkat | Kolom | Gutter | Margin | Lebar maks konten |
|---|---|---|---|---|
| Desktop ≥ 1280 | 12 | 24 | 32 | 1440 |
| Tablet 768 sampai 1279 | 8 | 16 | 24 | fluid |
| Mobile < 768 | 4 | 16 | 16 | fluid |

**Radius**

| Token | Nilai | Pemakaian |
|---|---|---|
| `--r-sm` | 8 | Input, tombol kecil, lencana |
| `--r-md` | 12 | Tombol, kartu kecil |
| `--r-lg` | 16 | Kartu utama |
| `--r-xl` | 24 | Panel besar, bottom sheet |
| `--r-pill` | 999 | Chip, status |

**Bayangan**

| Token | Nilai | Pemakaian |
|---|---|---|
| `--shadow-sm` | `0 1px 2px rgba(10,10,11,.06)` | Kartu, input |
| `--shadow-md` | `0 4px 16px rgba(10,10,11,.08)` | Kartu terangkat, dropdown |
| `--shadow-lg` | `0 12px 32px rgba(10,10,11,.12)` | Dialog |

**Glassmorphism (terbatas).** Hanya untuk permukaan *mengambang*: top bar, sidebar, dan bottom navigation mobile. Latar putih 72% opasitas, `backdrop-filter: blur(12px)`, border 1 px `--border`. **Tidak dipakai** pada tabel, form, area POS, atau kartu data agar keterbacaan tidak terganggu. Jika dukungan blur tidak ada, fallback ke warna solid `--surface`.

## 4.5 Ikonografi

**Lucide** (web dan mobile), ukuran 16/20/24 px, stroke 1.75. Ikon fungsional selalu disertai label teks, kecuali tombol ikon yang memiliki *tooltip* dan label aksesibilitas.

## 4.6 Komponen

**Tombol**

| Varian | Gaya | Pemakaian |
|---|---|---|
| Primary | Latar `--primary`, teks putih | Aksi utama (Simpan, Bayar) |
| Secondary | Latar putih, border `--border-strong` | Aksi pendukung |
| Ghost | Tanpa latar | Aksi tersier |
| Destructive | Teks/ikon `#B91C1C`, border merah lembut | Batalkan transaksi, nonaktifkan |

Tinggi: 40 (desktop), **48 (kasir dan mobile)**. State: default, hover, fokus (ring 2 px `--primary` offset 2), tekan, nonaktif (opasitas 40%), loading (spinner + teks tetap, klik diblokir).

**Input.** Tinggi 40 (48 di kasir). Label di atas, teks bantu di bawah, error merah dengan ikon dan pesan spesifik. Input uang: prefiks "Rp", pemisah ribuan otomatis, keyboard numerik di perangkat sentuh.

**Tabel.** Header abu lembut, baris 48 px, garis pemisah halus, hover baris, kolom angka rata kanan, header lengket pada tabel panjang, pagination, dan keadaan kosong dalam tabel. Pada tablet, kolom sekunder dapat disembunyikan; pada layar sempit tabel dapat digulir horizontal di dalam kontainernya.

**Kartu.** Latar `--surface`, radius `--r-lg`, border `--border`, `--shadow-sm`, padding 20 sampai 24. Kartu metrik: label (caption), angka (display), indikator perubahan dengan ikon.

**Dialog.** Pusat layar, lebar 480 (standar) atau 640 (form), radius `--r-lg`, `--shadow-lg`, overlay gelap 40%. Fokus terperangkap di dalam dialog, `Esc` menutup (kecuali konfirmasi kritis), tombol utama di kanan bawah. Dialog konfirmasi aksi keuangan menyebutkan dampak dan nominal.

**Navigasi.** Sidebar 248 px (menciut 72 px), item aktif berlatar `--surface-2` dengan indikator kiri hitam. Mobile: bottom tab 5 item, tinggi 64 plus safe area.

**Grafik.** Garis dan batang dengan palet netral (hitam, abu tua, abu sedang); aksen hijau/merah hanya untuk arus masuk dan keluar dan **selalu dengan pola atau label** (bukan warna saja). Sumbu minimal, grid garis halus, tooltip jelas, tabel alternatif tersedia, dan keadaan kosong, loading (skeleton), serta error.

**Lencana status.** Pill dengan ikon dan teks: Selesai, Dibatalkan, Terbuka, Tertutup, Menipis, Habis, Selisih.

## 4.7 Keadaan antarmuka

| Keadaan | Pola |
|---|---|
| Loading | Skeleton yang menyerupai bentuk konten; spinner kecil di tombol saat submit |
| Kosong | Ikon abu, judul singkat, satu kalimat penjelas, aksi utama bila relevan (contoh: "Belum ada produk" + **Tambah produk**) |
| Error | Ikon peringatan, pesan spesifik, tindakan pemulihan (**Coba lagi**); error validasi inline di dekat kolom |
| Sukses | Toast singkat (4 detik) untuk aksi ringan; layar atau panel sukses untuk transaksi dan penutupan kas |
| Tidak berwenang | Halaman "Anda tidak memiliki akses" dengan tautan kembali; tidak membocorkan data |
| Offline | Banner tetap di atas halaman dengan tombol **Coba lagi** |

---

# Langkah 5. Spesifikasi High-Fidelity

Spesifikasi di bawah menjelaskan tata letak final per perangkat memakai token Langkah 4. File desain visual (frame berwarna) dibuat berdasarkan spesifikasi ini setelah gambar referensi diterima dan dokumen ini disetujui.

## 5.1 Desktop (1440 × 900)

- **Sidebar** 248 px, glass halus; **top bar** 64 px.
- Konten: grid 12 kolom, margin 32, gutter 24.
- **Dashboard**: baris kartu metrik 5 kolom (masing-masing span 2 sampai 3 kolom grid, menyesuaikan), lalu baris grafik tren (span 8) + produk terlaris (span 4), lalu transaksi terbaru (span 7) + sumber dana (span 5).
- **Tabel data** memakai lebar penuh konten; ruang kosong secukupnya, kepadatan baris 48 px.

## 5.2 Tablet (1024 × 768 landscape, 820 × 1180 portrait)

- **Kasir** (landscape): produk 2/3 lebar (grid 4 kolom, kartu minimal 160 px), keranjang 1/3 lebar lengket di kanan.
- **Kasir** (portrait): produk di atas, keranjang berupa panel bawah yang dapat ditarik naik (bottom sheet 70% tinggi) dengan bar ringkasan tetap (jumlah item + total + **Bayar**).
- Sidebar otomatis menciut menjadi ikon; kartu metrik menjadi 2 sampai 3 kolom.
- Dialog pembayaran memakai tombol nominal besar (min 56 px).

## 5.3 Android (360 sampai 412 dp)

- Margin 16 dp; kartu radius 16.
- Bottom tab 5 item (64 dp + inset navigasi sistem).
- Status bar mengikuti tema terang; target sentuh ≥ 48 dp.
- Grafik tinggi 200 dp, label sumbu 12 sp.

## 5.4 iOS (390 × 844 pt)

- Margin 16 pt; mengikuti **safe area** (notch dan home indicator).
- Bottom tab 5 item dengan efek glass halus; gestur geser-kembali bawaan sistem tidak diganggu.
- Pull-to-refresh bawaan; ukuran teks mengikuti Dynamic Type sampai batas yang menjaga layout.
- Target sentuh ≥ 44 pt.

## 5.5 Spesifikasi interaksi

| Interaksi | Perilaku |
|---|---|
| Tambah produk ke keranjang | Ketuk kartu → item masuk, kartu memberi umpan balik singkat (kedip 150 ms); angka kuantitas di keranjang bertambah |
| Ubah kuantitas | Tombol − dan +; mengetik angka langsung diizinkan; 0 menghapus item (dengan konfirmasi singkat bila kuantitas > 1) |
| Bayar | Dialog; fokus otomatis di uang diterima; kembalian dihitung saat mengetik |
| Selesaikan transaksi | Tombol terkunci + spinner; sukses → panel sukses; gagal → error spesifik, keranjang utuh |
| Stok kurang | Tanpa izin: item bertanda dan **Bayar** nonaktif dengan alasan; dengan izin: dialog peringatan + alasan |
| Alokasi pengeluaran | Penghitung **Sisa** diperbarui saat mengetik; Simpan aktif saat sisa = 0 |
| Tutup kas | Dialog konfirmasi bertahap (ringkasan saldo, uang fisik, selisih); tidak dapat dibatalkan setelah konfirmasi |
| Pembatalan transaksi | Alasan wajib; dialog menjelaskan dampak stok dan keuangan |
| Perubahan izin atau visibilitas publik | Dialog konfirmasi + toast sukses; tercatat di audit log |
| Pull-to-refresh (mobile) | Memuat ulang; keterangan "Diperbarui hh:mm" |
| Jaringan terputus | Banner persisten; aksi tulis ditolak dengan pesan, tidak diantrekan diam-diam (mode offline ditunda `[Q-4]`) |

Animasi: durasi 120 sampai 200 ms, easing lembut, hanya untuk umpan balik (tidak dekoratif); hormati preferensi *reduce motion*.

## 5.6 Aturan responsif

| Breakpoint | Perilaku |
|---|---|
| ≥ 1280 | Sidebar terbuka; grid 12 kolom; tabel penuh |
| 1024 sampai 1279 | Sidebar dapat diciutkan; kartu metrik 3 kolom; kolom tabel sekunder opsional |
| 768 sampai 1023 | Sidebar menjadi ikon/hamburger; kasir mode portrait dengan bottom sheet; kartu 2 kolom |
| < 768 (web di ponsel) | Didukung seadanya: satu kolom, tabel dapat digulir; **tidak dioptimalkan untuk kasir** `[PLT-1]` |
| Mobile app | Satu kolom; tab bawah; kartu penuh lebar |

Prioritas konten saat ruang menyempit: total dan tombol aksi utama selalu terlihat; kolom sekunder yang disembunyikan tetap dapat dibuka lewat baris detail.

## 5.7 Aksesibilitas

- Kontras teks ≥ 4.5:1, ikon dan kontrol ≥ 3:1.
- Seluruh fungsi dapat dijangkau dengan keyboard di web; urutan fokus logis; ring fokus terlihat.
- Label dan *aria* untuk kontrol ikon; status tidak hanya warna.
- Grafik memiliki tabel alternatif; ukuran sentuh sesuai standar platform.

---

# Ringkasan Cakupan terhadap Brief Phase 2

| Brief | Lokasi di dokumen |
|---|---|
| Information architecture, sitemap, navigasi, user journeys, user flows, navigasi sadar izin | Langkah 1 |
| 19 wireframe web (Login sampai Pengaturan Sistem) | Langkah 2 (W-01 sampai W-19, plus W-14b Sesi Kas) |
| 7 layar mobile | Langkah 3 (M-01 sampai M-07) |
| Design system | Langkah 4 |
| Spesifikasi high-fidelity desktop, tablet, Android, iOS, interaksi, responsif | Langkah 5 |

# Pertanyaan Desain Terbuka

| ID | Pertanyaan | Usulan default |
|---|---|---|
| QD-1 | Ambang "Menipis" untuk stok: angka tetap global atau per produk? | Ambang per produk, bila kosong memakai ambang global yang dikelola Super Admin |
| QD-2 | Isi halaman **Info** di mobile publik (M-07) | Nama organisasi, deskripsi singkat, kebijakan data, versi aplikasi |
| QD-3 | Apakah mode gelap diinginkan setelah MVP? | Ditunda (P2) |
| QD-4 | Gambar referensi dashboard | Dibutuhkan untuk finalisasi token dan layout high-fidelity |

Pertanyaan bisnis yang tersisa (Q-1 sampai Q-6) mengikuti usulan default di PRD sampai ada keputusan lain.

## Implementasi gerak (Milestone 11)

Token di `apps/web/src/styles/index.css`: `--motion-fast` 120 ms, `--motion-base` 160 ms, `--motion-slow` 200 ms, `--ease-soft` `cubic-bezier(0.2, 0, 0, 1)`; tersedia sebagai utilitas Tailwind `duration-fast|base|slow` dan `ease-soft`.

| Elemen | Gerak |
|---|---|
| Dialog dan latarnya | Muncul: skala 0,97 ke 1 dan memudar (160 ms) |
| Perpindahan halaman | Konten baru memudar dan naik 6 px (200 ms) |
| Tabel, kartu metrik | Memudar saat data menggantikan skeleton (160 ms) |
| Pesan status dan galat (`role=status|alert`) | Memudar masuk (160 ms) |
| Tombol, produk Kasir | Warna 120 ms; ditekan: skala 0,98 (0,97 untuk produk) |
| Menu, tab, baris tabel | Transisi warna 120 ms |
| Baris keranjang baru, panel sukses | Memudar masuk, panel sukses dengan skala |

Aturan: hanya `opacity` dan `transform`; tidak ada animasi berulang; `prefers-reduced-motion` mematikan animasi dan transisi. Hanya animasi **masuk** yang ada: komponen dilepas dari DOM saat ditutup sehingga animasi keluar tidak tampil. Tes `styles/motion.test.ts` menjaga aturan ini.

