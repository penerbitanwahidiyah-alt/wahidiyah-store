# Wahidiyah Store — Materi Fitur

Dokumen ini menjelaskan setiap fitur: untuk apa, siapa yang boleh memakai, cara memakainya, aturan pentingnya, dan perilakunya saat offline. Bahan pelatihan petugas dan presentasi. Detail kebutuhan ada di [`Wahidiyah-Store-PRD.md`](Wahidiyah-Store-PRD.md) (kode seperti `POS-9` merujuk ke sana), panduan harian di [`USER_GUIDE.md`](USER_GUIDE.md), dan status pengujian di [`TESTING_REPORT.md`](TESTING_REPORT.md).

## Daftar isi

1. [Gambaran umum](#1-gambaran-umum)
2. [Masuk dan akun](#2-masuk-dan-akun)
3. [Pemilih organisasi dan mode Gabungan](#3-pemilih-organisasi-dan-mode-gabungan)
4. [Dashboard](#4-dashboard)
5. [Kasir](#5-kasir)
6. [Transaksi](#6-transaksi)
7. [Produk dan kategori](#7-produk-dan-kategori)
8. [Inventori](#8-inventori)
9. [Keuangan](#9-keuangan)
10. [Laporan](#10-laporan)
11. [Pengguna](#11-pengguna)
12. [Organisasi](#12-organisasi)
13. [Pengaturan](#13-pengaturan)
14. [Mode offline dan sinkronisasi](#14-mode-offline-dan-sinkronisasi)
15. [Aplikasi mobile publik](#15-aplikasi-mobile-publik)
16. [Ringkasan izin](#16-ringkasan-izin)

## 1. Gambaran umum

Wahidiyah Store dipakai untuk event: berjualan (kasir), mengelola stok, mencatat uang masuk dan keluar, dan memantau hasilnya. Ada dua organisasi, **BTWP** dan **BUWP**, dengan data terpisah. Menu yang tampil mengikuti peran dan izin akun, tetapi penegakan sebenarnya ada di server (RLS dan RPC), bukan di tampilan.

Aturan yang berlaku di seluruh aplikasi:

- **Uang hanya tunai** dan dihitung dalam bilangan bulat (sen), tanpa pembulatan floating point.
- **Tidak ada penghapusan** untuk transaksi, stok, keuangan, dan audit. Koreksi dilakukan dengan catatan pembalik, sehingga catatan asli tetap ada.
- **Sesi kas harus terbuka** sebelum penjualan atau pencatatan keuangan baru dapat dibuat.
- **Setiap perubahan penting masuk audit log** dengan pelaku, waktu, serta nilai sebelum dan sesudah.

## 2. Masuk dan akun

**Tujuan.** Setiap orang memakai akun pribadi; tidak ada akun bersama. Pendaftaran publik dimatikan, akun dibuat Super Admin.

**Cara pakai**

1. Buka aplikasi, isi email dan kata sandi, lalu Masuk.
2. Akun baru atau yang kata sandinya direset wajib mengganti kata sandi sementara sebelum melanjutkan (10 sampai 72 karakter).
3. Tombol **Keluar** tersedia di bilah atas.

**Aturan penting**

- Akun nonaktif ditolak, tetapi riwayat datanya tetap utuh (`AUTH-7`).
- Super Admin yang sudah mendaftarkan MFA diminta kode 6 digit dari aplikasi authenticator setelah memasukkan kata sandi. Lihat [Sesi dan Keamanan](#134-sesi-dan-keamanan).
- Bila batas tidak aktif diatur, pengguna keluar otomatis setelah diam selama waktu itu (tidak berlaku saat offline).

## 3. Pemilih organisasi dan mode Gabungan

**Tujuan.** Menentukan data organisasi mana yang sedang dilihat.

- Pilih **BTWP** atau **BUWP** sesuai akses akun. Pilihan ini memengaruhi Dashboard, Kasir, Produk, Inventori, Keuangan, dan Laporan.
- **Gabungan** menampilkan lintas organisasi. Tersedia untuk Super Admin dan untuk Admin yang diizinkan Super Admin (Pengguna, **Izinkan Gabungan**).
- Admin yang diizinkan mendapat Dashboard dan Kasir di mode Gabungan, hanya untuk organisasi tempat ia menjadi anggota. Transaksi, Laporan, dan keuangan gabungan tetap khusus Super Admin.
- **Transaksi** gabungan (Super Admin): riwayat semua organisasi aktif dalam satu daftar, dengan filter organisasi, tanggal, status, nomor struk, urutan tanggal, dan halaman.
- Persetujuan Gabungan hanya mengubah cakupan tampilan. RLS dan izin per organisasi tidak berubah.

## 4. Dashboard

**Siapa.** Semua pengguna yang masuk, sesuai data yang boleh dilihat.

**Isi**

- Total penjualan, jumlah transaksi, dan jumlah produk terjual.
- Tren penjualan dan produk terlaris.
- Transaksi terbaru.
- Ringkasan pengeluaran dan saldo kas (bagi yang berizin keuangan).
- Status sesi kas: terbuka atau tertutup.

**Cara pakai.** Pilih organisasi, lalu pilih rentang: **Hari ini**, **7 hari terakhir**, **30 hari terakhir**, atau **Semua**. Tanggal dihitung menurut hari kalender WIB.

**Offline.** Dashboard tetap dapat dibuka.

## 5. Kasir

**Siapa.** Izin `pos.sell`. Izin tambahan: `pos.oversell` (jual melebihi stok), `pos.void` (batalkan transaksi).

**Alur menjual**

1. Pastikan kas organisasi sudah **dibuka** Super Admin. Bila belum, penjualan ditolak dengan pesan jelas.
2. Cari produk atau pilih kategori, lalu ketuk produk untuk menambah ke keranjang.
3. Atur jumlah di keranjang; total dihitung otomatis.
4. Tekan **Bayar** (atau **F2**), isi uang diterima, kembalian dihitung otomatis.
5. Tekan **Selesaikan**. Struk tampil dan dapat dicetak lewat browser atau dibagikan.

**Aturan penting**

- Harga dan total dihitung ulang di server dari data produk, bukan dipercaya dari perangkat (`POS-6`).
- Stok berkurang otomatis. Produk habis tidak dapat ditambah, kecuali akun berizin `pos.oversell`; ia wajib mengisi alasan (minimal 3 karakter) dan transaksi diberi tanda (`POS-8`).
- Aman dari transaksi ganda: bila jaringan putus saat Selesaikan, tekan lagi dengan keranjang yang sama. Kunci idempotensi mencegah pencatatan dua kali (`POS-9`).
- Mode Gabungan: satu keranjang dapat berisi produk beberapa organisasi. Sistem membuat **satu struk per organisasi**. Bila salah satu gagal, yang sudah tersimpan tidak diulang dan sisanya dapat dicoba lagi. Berganti organisasi mengosongkan keranjang.
- Tidak ada pemindaian barcode dan tidak ada printer thermal (`POS-15`, `POS-14`).

**Offline.** Kasir dapat berjualan tanpa internet setelah data master tersinkron. Lihat [bagian 14](#14-mode-offline-dan-sinkronisasi).

## 6. Transaksi

**Siapa.** Semua yang berhak melihat transaksi organisasi tersebut. Pembatalan butuh izin `pos.void`.

**Cara pakai**

- **Daftar transaksi:** cari dan filter riwayat. Super Admin juga dapat menyaring menurut gender kasir (pembuat transaksi), termasuk yang belum diisi. Gender mengikuti profil saat ini.
- **Detail transaksi:** item, harga saat itu, pembayaran, penginput, nomor struk, dan status.
- **Batalkan:** Transaksi, pilih transaksi, **Batalkan**, isi alasan.

**Aturan penting**

- Pembatalan tidak menghapus apa pun. Stok kembali lewat catatan pergerakan, kas dibalik, dan catatan asli tetap ada (`POS-13`, `INV-5`).
- Perubahan harga produk tidak mengubah transaksi lama, karena harga disimpan pada item transaksi.
- Transaksi yang dibuat offline ditandai **lokal (belum tersinkron)** sampai server menerimanya.

**Offline.** Daftar dan detail transaksi lokal tetap dapat dibuka.

## 7. Produk dan kategori

**Siapa.** Melihat: akses organisasi. Mengubah: izin `product.manage`.

**Cara pakai**

- **Tambah atau ubah produk:** nama, kategori, harga jual, status aktif atau nonaktif, dan gambar opsional (JPEG, PNG, atau WebP, maksimal 2 MB).
- **Kategori:** buat, ubah, nonaktifkan.

**Aturan penting**

- Produk nonaktif tidak muncul di Kasir tetapi tetap ada di riwayat.
- Produk yang sudah punya transaksi tidak dihapus permanen.
- Setiap perubahan produk, termasuk harga, tercatat di audit log.

**Offline.** Daftar produk dapat dibaca. Tambah dan ubah produk serta kategori **memerlukan internet**.

## 8. Inventori

**Siapa.** Melihat: akses organisasi. Menyesuaikan: izin `inventory.adjust`.

**Isi**

- **Stok saat ini** per produk dengan status Tersedia, Menipis, atau Habis. Ambang Menipis bisa per produk, atau memakai ambang bawaan dari Pengaturan, Umum.
- **Sesuaikan stok:** tambah, kurangi, atau koreksi, **selalu dengan alasan**.
- **Pergerakan stok:** riwayat jenis, jumlah, penginput, waktu, dan referensi transaksi.

**Aturan penting**

- Pengurangan manual tidak boleh membuat stok negatif.
- Stok negatif hanya muncul dari penjualan melebihi stok oleh akun berizin; ia ditandai sebagai selisih yang perlu ditindaklanjuti (`INV-7`).
- Stok tidak dapat diubah langsung dari klien; semua lewat buku besar yang hanya bisa ditambah.

**Offline.** Memerlukan internet.

## 9. Keuangan

**Siapa.** Melihat: `finance.view`. Mencatat: `finance.record`. Sesi kas: buka dan tutup hanya **Super Admin**; menginput uang fisik butuh `cash.count`.

### 9.1 Sesi kas

Periode kas per organisasi. Super Admin membuka sebelum event dan menutup di akhir.

1. **Buka Kas** (Super Admin). Tanpa kas terbuka, penjualan dan pencatatan ditolak.
2. Selama sesi berjalan, semua penjualan dan pencatatan masuk ke sesi ini.
3. Di akhir, petugas berizin `cash.count` menginput **uang fisik** hasil hitung.
4. Super Admin meninjau **selisih** dan **menutup kas**.

Selisih kas dicatat sebagai adjustment terpisah dan tidak mengubah modal atau penjualan. Saldo awal sesi berikutnya sama dengan saldo akhir sebelumnya. Buat minimal dua Super Admin agar kas tetap dapat ditutup bila satu berhalangan.

### 9.2 Pemasukan

Jenis: modal awal, dana tambahan, pemasukan lain. Pendapatan penjualan **tercatat otomatis** dari Kasir dan tidak diinput manual. Modal awal dan dana tambahan **tidak pernah dihitung sebagai pendapatan atau laba**.

### 9.3 Pengeluaran

Pengeluaran baru mencatat tanggal, kategori, deskripsi, nominal, sumber dana, dan nota opsional (gambar atau PDF).

- Satu pengeluaran boleh memakai beberapa sumber dana, termasuk dana bersama.
- **Sisa belum teralokasi harus Rp0**, dan tiap alokasi tidak boleh melebihi saldo sumber dananya. Tombol **Bagi otomatis** membantu mengisi.
- Dana bersama hanya dapat dipakai Super Admin atau pengguna yang berizin mencatat keuangan di semua organisasi.

### 9.4 Sumber dana dan Cash Flow

- Sumber dana: modal awal (per organisasi), modal bersama, dana tambahan, hasil penjualan, pemasukan lain, selisih kas. Saldo tiap sumber dihitung terpisah.
- Saldo akhir = saldo awal + kas masuk − kas keluar.
- **Hasil operasional** = penjualan bersih − pengeluaran bersih.

### 9.5 Koreksi

Salah catat? Gunakan **Balik** pada pemasukan atau pengeluaran. Catatan tidak pernah dihapus, dan pembalikan hanya bisa sekali.

**Offline.** Seluruh Keuangan **memerlukan internet**.

## 10. Laporan

**Siapa.** Izin `report.view` pada organisasi tersebut. Laporan gabungan hanya Super Admin.

**Isi.** Tiga tab: **Penjualan**, **Keuangan** (hanya bagi yang berizin keuangan), dan **Inventori**. Dapat difilter dan **diekspor ke CSV**.

**Aturan penting**

- Laporan gabungan adalah jumlah per organisasi dan tidak menghitung ganda dana bersama.
- Modal terpisah dari pendapatan; pembalikan menetralkan catatan lama.

**Status.** Fungsi basis datanya teruji, tetapi layar Laporan belum punya tes komponen (lihat [`TESTING_REPORT.md`](TESTING_REPORT.md)).

**Offline.** Memerlukan internet.

## 11. Pengguna

**Siapa.** Hanya Super Admin.

**Cara pakai**

- **Buat akun Admin** dengan kata sandi sementara; pengguna wajib menggantinya saat masuk pertama.
- **Atur akses per organisasi:** Tidak ada, Lihat, atau Kelola, lalu centang izin fitur.
- **Izinkan Gabungan** atau cabut kapan saja.
- **Detail** dan gender (Laki-laki atau Perempuan, opsional). Hanya Super Admin yang dapat mengisi atau mengubahnya; gender tidak memengaruhi hak akses.
- **Reset kata sandi** dan **nonaktifkan** akun.

**Aturan penting**

- Akses **Lihat** tidak boleh memuat izin tulis (`pos.sell`, `pos.oversell`, `pos.void`, `product.manage`, `inventory.adjust`, `finance.record`, `cash.count`). Aturan ini ditegakkan di server.
- Tanpa baris akses berarti tanpa akses sama sekali.
- Semua perubahan akses dan akun masuk audit log.

**Offline.** Memerlukan internet.

## 12. Organisasi

**Siapa.** Hanya Super Admin. Mengubah **nama** BTWP dan BUWP. Perubahan diaudit. **Offline:** memerlukan internet.

## 13. Pengaturan

Halaman ini hanya untuk Super Admin dan memerlukan internet. Ada lima tab.

### 13.1 Umum

Ambang stok menipis bawaan (bilangan bulat 0 sampai 1.000.000). Ambang per produk menimpa nilai ini.

### 13.2 Visibilitas Publik

Sakelar tiap kategori data yang tampil di aplikasi mobile: total penjualan dan jumlah transaksi, grafik penjualan, produk terlaris, ringkasan per organisasi, informasi stok, dan ringkasan keuangan. Perubahan **langsung berlaku** tanpa rilis ulang aplikasi dan tercatat di audit.

### 13.3 Kategori Pengeluaran

Kelola kategori yang muncul di formulir pengeluaran. Kategori awal: makan dan minum petugas kasir, transportasi, perlengkapan operasional, pembelian produk, peralatan, lainnya.

### 13.4 Audit Log

Riwayat perubahan penting, **hanya baca**: siapa, kapan, aksi, dan ringkasan nilai sebelum dan sesudah. Dapat difilter per jenis aksi dan dimuat bertahap. Catatan audit tidak dapat diubah atau dihapus siapa pun, termasuk Super Admin.

### 13.5 Sesi dan Keamanan

| Pengaturan | Fungsi |
|---|---|
| **MFA (TOTP)** | Daftar dengan memindai kode QR di aplikasi authenticator dan memasukkan kode 6 digit. Nonaktifkan hanya dari sesi yang sudah lolos MFA dan saat MFA tidak diwajibkan |
| **Wajibkan MFA untuk Super Admin** | Bila aktif, Super Admin tanpa verifikasi MFA kehilangan hak Super Admin di database. Super Admin lain wajib mendaftar saat masuk berikutnya. Hanya bisa diaktifkan dari sesi yang sudah lolos MFA, agar tidak mengunci diri sendiri |
| **Batas tidak aktif** | Keluar otomatis setelah diam: 0 (mati) atau 5 sampai 1440 menit, untuk semua pengguna. Tidak berlaku saat perangkat offline |
| **Kata sandi dan masa berlaku sesi** | Hanya keterangan: minimal 10 karakter, diatur di Supabase Auth proyek ini, bukan dari aplikasi |

Sebelum menyalakan wajib MFA di produksi, pastikan TOTP diaktifkan di Supabase (Authentication, Multi-Factor) dan setiap Super Admin sudah bisa mendaftar di staging.

## 14. Mode offline dan sinkronisasi

**Tujuan.** Kasir tetap bisa berjualan bila internet event tidak stabil. Aplikasi dapat dipasang sebagai PWA.

**Yang berjalan offline** (setelah data master tersinkron dan pengguna sudah masuk): **Kasir, Transaksi, Produk (hanya baca), dan Dashboard**. Menu lain menampilkan pesan "Memerlukan Koneksi Internet".

**Cara kerja**

- Transaksi disimpan lebih dulu di perangkat (IndexedDB), lalu dikirim otomatis saat online, dengan percobaan ulang bertahap.
- Setiap transaksi punya kunci idempotensi, sehingga kirim ulang tidak menggandakan penjualan atau mengurangi stok dua kali.
- Sesi lokal berlaku maksimal **24 jam** tanpa verifikasi ulang ke server. Setelah itu perlu masuk lagi saat online; transaksi yang tertunda tetap tersimpan.
- Indikator di bilah atas menunjukkan status: **Online, Tersinkron**, **Offline** (dengan jumlah tertunda), **Menyinkronkan**, atau **Konflik data**. Ketuk untuk membuka rincian, riwayat galat, dan sinkron manual.

**Konflik yang mungkin muncul saat sinkron**

| Kasus | Yang terjadi |
|---|---|
| Stok habis di server (perangkat lain menjual lebih dulu) | Ditolak atau perlu alasan penjualan melebihi stok; tidak pernah diam-diam menimpa stok |
| Harga berubah sejak transaksi dibuat offline | `PRICE_CONFLICT`; perlu keputusan pengguna |
| Produk dinonaktifkan | `PRODUCT_INACTIVE` |
| Kas sudah ditutup Super Admin | `SESSION_CLOSED`; transaksi menunggu hingga ada sesi terbuka |

Rancangan lengkap: [`OFFLINE_FIRST_AUDIT_AND_PLAN.md`](OFFLINE_FIRST_AUDIT_AND_PLAN.md).

## 15. Aplikasi mobile publik

Aplikasi Expo yang **langsung membuka dashboard tanpa login** dan **hanya-baca**. Hanya menampilkan angka agregat yang dinyalakan Super Admin di Visibilitas Publik. Tidak ada transaksi individual, nama penginput, nomor struk, atau rincian pengeluaran. Stok tampil sebagai status (Tersedia, Menipis, Habis), bukan angka. Data diambil lewat fungsi `public_*`; peran `anon` tidak punya hak atas tabel apa pun.

**Status.** Belum pernah dijalankan atau diuji di emulator maupun perangkat (lihat [`TESTING_REPORT.md`](TESTING_REPORT.md)).

## 16. Ringkasan izin

| Izin | Bisa | Catatan |
|---|---|---|
| `pos.sell` | Berjualan di Kasir | Akses Kelola |
| `pos.oversell` | Menjual melebihi stok (wajib alasan) | Akses Kelola |
| `pos.void` | Membatalkan transaksi | Akses Kelola |
| `product.manage` | Tambah dan ubah produk dan kategori | Akses Kelola |
| `inventory.adjust` | Menyesuaikan stok | Akses Kelola |
| `finance.record` | Mencatat pemasukan dan pengeluaran, membalik catatan | Akses Kelola |
| `finance.view` | Melihat keuangan dan cash flow | Boleh dengan akses Lihat |
| `report.view` | Melihat laporan | Boleh dengan akses Lihat |
| `cash.count` | Menginput uang fisik saat tutup kas | Akses Kelola |

Hak khusus **Super Admin**: buka dan tutup kas, kelola pengguna dan organisasi, Pengaturan (termasuk Audit Log dan Sesi dan Keamanan), mode Gabungan penuh, dan laporan gabungan.
