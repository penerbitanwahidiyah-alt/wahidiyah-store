# Wahidiyah Store — Product Requirements Document (PRD)

| Item | Isi |
|---|---|
| Versi | 0.2 (Disetujui; lihat D-010) |
| Tanggal | 20 November 2026 |
| Fase | Phase 1: PRD |
| Pemilik produk | Majid |
| Dasar | Laporan Phase 0 yang disetujui dan Decision Log D-001 sampai D-009 |
| Status | Disetujui pemilik produk pada 20 Nov 2026; lanjut Phase 2 (UI/UX) |

**Konvensi.**

- **P0** = wajib ada di MVP. **P1** = penting, masuk MVP bila jadwal memungkinkan. **P2** = pasca-MVP.
- Tag `[D-xxx]` menandai requirement yang bersumber dari keputusan terkonfirmasi.
- Tag `[A-x]` menandai requirement yang bersandar pada **asumsi** dan belum menjadi keputusan bisnis. Jangan diimplementasikan sebelum dikonfirmasi (lihat Bagian 19).
- Istilah teknis tetap dalam bahasa Inggris.

---

## 1. Executive Summary

Wahidiyah Store adalah sistem **Event POS, inventori, manajemen keuangan, dan monitoring penjualan** untuk dua organisasi: **BTWP** dan **BUWP**. Setiap organisasi memiliki data operasional, stok, dan laporan keuangan sendiri, serta ada laporan gabungan dan monitoring terpusat.

Sistem terdiri dari dua aplikasi dengan satu backend bersama:

1. **Aplikasi web** untuk operasional: kasir, produk, stok, keuangan, laporan, dan manajemen pengguna.
2. **Aplikasi native Android dan iOS** untuk monitoring publik: tanpa login, hanya baca, hanya data agregat yang disetujui.

Nilai utama produk: kasir cepat saat event, pemisahan yang jelas antara modal dan pendapatan, serta transparansi data yang terkendali.

## 2. Product Vision

Menjadi satu sumber kebenaran untuk penjualan dan keuangan event BTWP dan BUWP, sehingga setiap rupiah yang masuk dan keluar dapat ditelusuri, dan pihak yang berkepentingan dapat memantau perkembangan penjualan kapan saja tanpa mengganggu operasional.

## 3. Product Objectives

| ID | Tujuan | Terkait modul |
|---|---|---|
| OBJ-1 | Mempercepat dan menyederhanakan operasional kasir saat event | POS |
| OBJ-2 | Mengelola produk dan stok secara akurat | Produk, Inventori |
| OBJ-3 | Mencatat setiap transaksi penjualan secara akurat dan tidak ganda | POS |
| OBJ-4 | Mencatat modal awal, dana tambahan, dan pemasukan lain secara terpisah dari pendapatan | Keuangan |
| OBJ-5 | Mencatat pengeluaran operasional dengan satu atau beberapa sumber dana | Keuangan |
| OBJ-6 | Memantau arus kas dan merekonsiliasi kas fisik | Cash Flow, Sesi Kas |
| OBJ-7 | Menghasilkan laporan per organisasi dan gabungan yang transparan | Laporan |
| OBJ-8 | Menyediakan monitoring publik di Android dan iOS tanpa membuka data sensitif | Mobile Publik |

## 4. Problem Statement

Operasional event sering mengandalkan pencatatan manual atau spreadsheet. Akibatnya:

- Transaksi lambat dan rawan salah hitung.
- Stok tidak sinkron dengan penjualan.
- Modal, pendapatan, dan pengeluaran bercampur sehingga laba terlihat keliru.
- Pengeluaran yang dibiayai beberapa sumber dana sulit ditelusuri.
- Kas fisik sulit dicocokkan dengan catatan.
- Dua organisasi berbagi event dan sebagian dana, sehingga pemisahan dan penggabungan laporan menjadi rumit.
- Pihak yang ingin memantau harus menunggu laporan manual.

## 5. Target Users

| Persona | Deskripsi | Kebutuhan utama |
|---|---|---|
| Super Admin | Pengelola sistem dan pengawas keuangan lintas organisasi | Mengatur akun dan izin, membuka dan menutup kas, melihat laporan gabungan, mengatur visibilitas data publik |
| Admin / Kasir | Petugas operasional organisasi (BTWP atau BUWP) | Transaksi cepat, kelola produk dan stok, catat keuangan sesuai izin |
| Pemantau publik | Pengguna aplikasi mobile tanpa akun | Melihat ringkasan penjualan dan informasi yang disetujui |

## 6. User Roles and Permissions

### 6.1 Peran

| Peran | Autentikasi | Cakupan |
|---|---|---|
| Super Admin | Login | Seluruh organisasi dan seluruh fitur |
| Admin | Login | Organisasi yang ditugaskan, sesuai izin `[D-001]` |
| Pemantau publik | Tanpa login | Hanya view publik read-only `[D-003]` |

### 6.2 Izin Admin

Izin Admin ditetapkan **per akun dan per organisasi** oleh Super Admin `[D-001]`.

| Kode izin | Deskripsi | Default |
|---|---|---|
| `org.access` | Tingkat akses ke sebuah organisasi: `none`, `view`, `manage` | `none` kecuali organisasi asal |
| `pos.sell` | Membuat transaksi penjualan | Ya untuk organisasi asal |
| `pos.oversell` | Menjual meski stok tercatat kurang `[D-005]` | Tidak |
| `pos.void` | Membatalkan transaksi `[A-4]` | Tidak |
| `product.manage` | Mengelola produk dan kategori | Tidak |
| `inventory.adjust` | Menambah, mengurangi, atau menyesuaikan stok | Tidak |
| `finance.record` | Mencatat pemasukan dan pengeluaran | Tidak |
| `finance.view` | Melihat data keuangan | Tidak |
| `report.view` | Melihat laporan | Tidak |
| `cash.count` | Menginput jumlah uang fisik saat tutup kas `[A-1]` | Tidak |

### 6.3 Izin eksklusif Super Admin

- Kelola organisasi, akun Admin, dan izin.
- **Buka dan tutup sesi kas** `[D-009]`.
- Atur visibilitas kategori data publik.
- Konfigurasi sistem.
- Laporan gabungan.

### 6.4 Matriks ringkas

| Kemampuan | Super Admin | Admin | Publik |
|---|---|---|---|
| Login | Ya | Ya | Tidak ada |
| Transaksi POS | Ya | Sesuai izin | Tidak |
| Kelola produk dan stok | Ya | Sesuai izin | Tidak |
| Catat keuangan | Ya | Sesuai izin | Tidak |
| Buka dan tutup kas | Ya | Tidak | Tidak |
| Laporan per organisasi | Ya | Sesuai izin | Tidak |
| Laporan gabungan | Ya | Tidak (kecuali ditetapkan) | Tidak |
| Ringkasan agregat publik | Ya | Ya | Ya (terbatas) |

## 7. Platform Requirements

| ID | Requirement | Prioritas |
|---|---|---|
| PLT-1 | Web responsif untuk desktop dan tablet; kasir dapat dipakai di tablet | P0 |
| PLT-2 | Web dapat dipakai di browser modern terbaru (Chrome, Edge, Safari, Firefox) | P0 |
| PLT-3 | Aplikasi native Android dan iOS (usulan: React Native + Expo) | P0 |
| PLT-4 | Web dan mobile memakai satu backend `[Keputusan 13]` | P0 |
| PLT-5 | Mobile tidak punya login, registrasi, fitur kasir, atau fitur tulis `[Keputusan 7, 8]` | P0 |
| PLT-6 | Seluruh data yang tampil di mobile harus berasal dari view atau RPC publik yang disetujui | P0 |
| PLT-7 | Bahasa antarmuka Indonesia; mata uang Rupiah (IDR); zona waktu WIB | P0 |

Teknologi yang diusulkan (React, TypeScript, Vite, Tailwind, Supabase, Expo) akan divalidasi di Phase 3.

---

## 8. Functional Requirements

### 8.1 Autentikasi dan Otorisasi (AUTH)

| ID | Requirement | Prioritas |
|---|---|---|
| AUTH-1 | Pengguna login dengan kredensial pribadi; tidak ada kredensial hardcoded | P0 |
| AUTH-2 | Super Admin membuat, menonaktifkan, dan mengatur akun Admin | P0 |
| AUTH-3 | Super Admin mengatur izin per akun per organisasi `[D-001]` | P0 |
| AUTH-4 | Otorisasi ditegakkan di backend; pemeriksaan di frontend hanya untuk tampilan | P0 |
| AUTH-5 | Navigasi hanya menampilkan menu sesuai izin | P0 |
| AUTH-6 | Sesi memiliki masa berlaku dan dapat diakhiri; logout tersedia | P0 |
| AUTH-7 | Akun nonaktif tidak dapat login tetapi riwayat data tetap utuh | P0 |
| AUTH-8 | Reset password oleh Super Admin atau alur pemulihan | P1 |

### 8.2 Organisasi (ORG)

| ID | Requirement | Prioritas |
|---|---|---|
| ORG-1 | Sistem memiliki dua organisasi: BTWP dan BUWP, dengan data operasional terpisah `[Keputusan 2]` | P0 |
| ORG-2 | Setiap produk, transaksi, stok, dan catatan keuangan terikat pada satu organisasi, kecuali dana bersama | P0 |
| ORG-3 | Setiap organisasi memiliki satu stand `[D-006]`; tidak ada entitas stand | P0 |
| ORG-4 | Super Admin dapat mengubah profil organisasi (nama, logo) | P1 |

### 8.3 Dashboard (DASH)

| ID | Requirement | Prioritas |
|---|---|---|
| DASH-1 | Menampilkan total pendapatan penjualan, jumlah transaksi, jumlah produk terjual | P0 |
| DASH-2 | Menampilkan tren penjualan dan produk terlaris | P0 |
| DASH-3 | Menampilkan transaksi terbaru | P0 |
| DASH-4 | Menampilkan ringkasan pengeluaran dan saldo kas | P0 |
| DASH-5 | Filter organisasi (sesuai izin) dan filter tanggal | P0 |
| DASH-6 | Menampilkan status sesi kas (terbuka atau tertutup) | P0 |
| DASH-7 | Data pada dashboard hanya yang boleh dilihat peran pengguna | P0 |

### 8.4 Point of Sale (POS)

| ID | Requirement | Prioritas |
|---|---|---|
| POS-1 | Pencarian produk dan filter kategori | P0 |
| POS-2 | Keranjang dengan pengelolaan kuantitas | P0 |
| POS-3 | Perhitungan total otomatis | P0 |
| POS-4 | Input jumlah uang diterima dan perhitungan kembalian; pembayaran **tunai saja** `[D-004]` | P0 |
| POS-5 | Penyimpanan transaksi bersifat atomik: item, pengurangan stok, pembayaran, dan pencatatan kas masuk berhasil semua atau gagal semua | P0 |
| POS-6 | Harga ditentukan dan divalidasi di backend, bukan dari klien | P0 |
| POS-7 | Stok berkurang otomatis setelah transaksi berhasil; transaksi ditolak bila stok tidak cukup `[D-005]` | P0 |
| POS-8 | Admin dengan izin `pos.oversell` dapat menjual melebihi stok tercatat; transaksi diberi flag dan masuk audit log `[D-005]` | P1 |
| POS-9 | Pencegahan transaksi ganda (idempotency) saat klik ganda atau jaringan mengulang permintaan | P0 |
| POS-10 | Transaksi hanya dapat dibuat saat sesi kas organisasi **terbuka** `[A-3]` | P0 |
| POS-11 | Setiap transaksi mencatat penginput dan waktu `[D-007]` | P0 |
| POS-12 | Riwayat transaksi dengan pencarian dan filter | P0 |
| POS-13 | Pembatalan transaksi oleh pengguna berizin: membuat catatan reversal, mengembalikan stok, tanpa menghapus data `[A-4]` | P0 |
| POS-14 | Struk digital opsional: tampilan struk di layar, dapat dicetak lewat browser atau dibagikan; tanpa printer thermal `[D-008]` | P1 |
| POS-15 | Tidak ada pemindaian barcode di MVP `[Keputusan 9]` | — |
| POS-16 | Antarmuka kasir mengutamakan kecepatan input di tablet | P0 |

### 8.5 Manajemen Produk (PROD)

| ID | Requirement | Prioritas |
|---|---|---|
| PROD-1 | Membuat dan mengedit produk (nama, kategori, harga jual, status aktif atau nonaktif, gambar opsional) | P0 |
| PROD-2 | Produk terikat pada satu organisasi | P0 |
| PROD-3 | Kategori produk dapat dibuat, diubah, dan dinonaktifkan | P0 |
| PROD-4 | Produk nonaktif tidak muncul di POS tetapi tetap ada di riwayat | P0 |
| PROD-5 | Perubahan harga tidak mengubah transaksi lama (harga tersimpan pada item transaksi) | P0 |
| PROD-6 | Produk tidak dihapus permanen bila sudah memiliki transaksi | P0 |
| PROD-7 | Unggah gambar produk dengan validasi tipe dan ukuran | P1 |

### 8.6 Manajemen Inventori (INV)

| ID | Requirement | Prioritas |
|---|---|---|
| INV-1 | Menampilkan stok saat ini per produk | P0 |
| INV-2 | Penambahan stok, pengurangan stok, dan penyesuaian, masing-masing dengan alasan | P0 |
| INV-3 | Riwayat pergerakan stok (jenis, jumlah, penginput, waktu, referensi transaksi) | P0 |
| INV-4 | Validasi: pengurangan manual tidak boleh membuat stok negatif tanpa izin | P0 |
| INV-5 | Pembatalan transaksi mengembalikan stok melalui catatan pergerakan, bukan mengubah catatan lama | P0 |
| INV-6 | Laporan inventori | P0 |
| INV-7 | Stok negatif akibat oversell ditandai dan ditampilkan sebagai selisih yang perlu ditindaklanjuti | P1 |

### 8.7 Keuangan: Pemasukan dan Pengeluaran (FIN)

| ID | Requirement | Prioritas |
|---|---|---|
| FIN-1 | Jenis pemasukan: modal awal, pendapatan penjualan, dana tambahan, pemasukan lain | P0 |
| FIN-2 | Pendapatan penjualan tercatat otomatis dari transaksi POS, tidak diinput manual | P0 |
| FIN-3 | Modal awal dan dana tambahan **tidak pernah** dihitung sebagai pendapatan atau laba | P0 |
| FIN-4 | Kategori pengeluaran awal: makan dan minum petugas kasir, transportasi, perlengkapan operasional, pembelian produk, peralatan, lainnya | P0 |
| FIN-5 | Setiap pengeluaran mencatat: organisasi, tanggal, kategori, deskripsi, nominal, sumber dana, penginput, dan lampiran nota opsional | P0 |
| FIN-6 | Kategori pengeluaran dapat dikelola Super Admin | P1 |
| FIN-7 | Lampiran nota (gambar atau PDF) dengan validasi tipe dan ukuran | P1 |
| FIN-8 | Pencatatan keuangan hanya saat sesi kas terbuka `[A-3]` | P0 |
| FIN-9 | Transaksi keuangan tidak pernah dihapus permanen; koreksi lewat reversal atau adjustment yang terdokumentasi | P0 |
| FIN-10 | Setiap pencatatan menyimpan penginput dan waktu `[D-007]` | P0 |

### 8.8 Sumber Dana dan Alokasi (FUND)

| ID | Requirement | Prioritas |
|---|---|---|
| FUND-1 | Sumber dana: Modal Awal per organisasi, **Modal Bersama**, Dana Tambahan, Hasil Penjualan, Pemasukan Lain `[D-002]` | P0 |
| FUND-2 | Setiap sumber dana memiliki cakupan: milik satu organisasi atau bersama `[D-002]`, `[A-7]` | P0 |
| FUND-3 | Satu pengeluaran dapat dialokasikan ke satu atau beberapa sumber dana, termasuk gabungan dana organisasi dan dana bersama `[D-002]` | P0 |
| FUND-4 | Total alokasi harus sama persis dengan nominal pengeluaran; bila tidak sama, pengeluaran ditolak | P0 |
| FUND-5 | Alokasi ke suatu sumber dana tidak boleh melebihi saldo sumber dana tersebut | P0 |
| FUND-6 | Saldo setiap sumber dana dihitung dan ditampilkan terpisah | P0 |
| FUND-7 | Pemakaian dana bersama oleh Admin mengikuti aturan izin yang ditetapkan `[Q-1]` | P0 |
| FUND-8 | Pembebanan pengeluaran dana bersama pada laporan per organisasi mengikuti aturan yang ditetapkan `[Q-1]` | P0 |

### 8.9 Cash Flow dan Sesi Kas (CASH)

| ID | Requirement | Prioritas |
|---|---|---|
| CASH-1 | Saldo akhir = saldo awal + total kas masuk − total kas keluar | P0 |
| CASH-2 | Memisahkan tampilan: modal awal, hasil penjualan, dana tambahan, pemasukan lain, pengeluaran, saldo kas, dan hasil operasional | P0 |
| CASH-3 | **Sesi kas** per organisasi dibuka dan ditutup **hanya oleh Super Admin** `[D-009]` | P0 |
| CASH-4 | Selama sesi kas tertutup, transaksi penjualan dan pencatatan keuangan baru ditolak `[A-3]` | P0 |
| CASH-5 | Saat tutup kas, jumlah uang fisik diinput dan sistem menghitung selisih terhadap saldo sistem `[D-009]`, `[A-1]` | P0 |
| CASH-6 | Selisih dicatat sebagai adjustment terdokumentasi (penginput, waktu, catatan) dan tidak mengubah transaksi asli `[A-2]` | P0 |
| CASH-7 | Saldo awal sesi berikutnya sama dengan saldo akhir sesi sebelumnya setelah adjustment `[A-2]` | P0 |
| CASH-8 | Riwayat seluruh sesi kas dapat dilihat oleh pihak berizin | P0 |
| CASH-9 | Batas selisih yang dapat diterima saat tutup kas `[Q-5]` | P2 |
| CASH-10 | Hasil operasional = pendapatan penjualan − pengeluaran; modal awal dan dana tambahan dikecualikan | P0 |

### 8.10 Laporan (RPT)

| ID | Requirement | Prioritas |
|---|---|---|
| RPT-1 | Laporan penjualan BTWP, BUWP, dan gabungan | P0 |
| RPT-2 | Laporan keuangan BTWP, BUWP, dan gabungan | P0 |
| RPT-3 | Laporan cash flow | P0 |
| RPT-4 | Laporan pengeluaran | P0 |
| RPT-5 | Laporan inventori | P0 |
| RPT-6 | Filter tanggal, organisasi, dan sesi kas | P0 |
| RPT-7 | Laporan gabungan tidak menghitung ganda dana bersama `[A-6]` | P0 |
| RPT-8 | Laporan dapat diekspor (usulan: CSV dan PDF) | P1 |
| RPT-9 | Akses laporan mengikuti izin `report.view` dan akses organisasi | P0 |

### 8.11 Monitoring Publik Mobile (PUB)

| ID | Requirement | Prioritas |
|---|---|---|
| PUB-1 | Aplikasi langsung membuka dashboard tanpa login `[Keputusan 7]` | P0 |
| PUB-2 | Seluruh akses hanya baca `[Keputusan 8]` | P0 |
| PUB-3 | Data publik yang disetujui `[D-003]`: total penjualan, jumlah transaksi, grafik penjualan, produk terlaris, ringkasan per organisasi, informasi stok, ringkasan keuangan | P0 |
| PUB-4 | Hanya **angka agregat** yang tampil; tidak ada transaksi individual, nama penginput, nota, atau rincian pengeluaran `[A-8]` | P0 |
| PUB-5 | Data diambil lewat view atau RPC publik khusus; tabel transaksi tidak pernah dibuka langsung ke klien publik | P0 |
| PUB-6 | Informasi stok publik menampilkan status (tersedia, menipis, habis), bukan angka negatif `[A-5]` | P0 |
| PUB-7 | Super Admin dapat menyalakan atau mematikan tiap kategori data publik tanpa merilis ulang aplikasi `[A-8]` | P1 |
| PUB-8 | Tampilan loading, kosong, dan error saat jaringan bermasalah | P0 |
| PUB-9 | Aplikasi mobile tidak menyimpan kredensial atau secret apa pun | P0 |

### 8.12 Audit (AUD)

| ID | Requirement | Prioritas |
|---|---|---|
| AUD-1 | Audit log mencatat: pembuatan dan pembatalan transaksi, penyesuaian stok, pencatatan dan koreksi keuangan, buka dan tutup kas, perubahan izin, perubahan visibilitas publik | P0 |
| AUD-2 | Entri audit tidak dapat diubah atau dihapus oleh pengguna aplikasi | P0 |
| AUD-3 | Super Admin dapat melihat dan memfilter audit log | P1 |

---

## 9. Non-Functional Requirements

| ID | Kategori | Requirement | Prioritas |
|---|---|---|---|
| NFR-1 | Kinerja | Alur kasir terasa instan; target usulan: pencarian produk dan penambahan ke keranjang di bawah 1 detik pada jaringan normal | P0 |
| NFR-2 | Kinerja | Penyimpanan transaksi selesai dalam waktu wajar (target usulan: di bawah 3 detik pada jaringan normal) | P0 |
| NFR-3 | Keandalan | Tidak ada penulisan parsial; kegagalan jaringan tidak boleh menghasilkan data ganda atau setengah jadi | P0 |
| NFR-4 | Keamanan | Lihat Bagian 15 | P0 |
| NFR-5 | Integritas data | Data keuangan konsisten; nilai uang disimpan sebagai angka presisi tetap (bukan floating point) | P0 |
| NFR-6 | Auditabilitas | Seluruh perubahan keuangan dan stok dapat ditelusuri | P0 |
| NFR-7 | Kegunaan | Antarmuka jelas di layar tablet; target sentuh memadai; kesalahan input ditampilkan dengan pesan yang dapat dipahami | P0 |
| NFR-8 | Aksesibilitas | Kontras teks memadai dan tidak hanya mengandalkan warna untuk status keuangan | P1 |
| NFR-9 | Kompatibilitas | Web: browser modern terbaru; Mobile: versi Android dan iOS minimum ditetapkan di Phase 3 | P0 |
| NFR-10 | Ketersediaan | Backup basis data terjadwal dan dapat dipulihkan | P0 |
| NFR-11 | Ketahanan jaringan | Mode offline kasir `[Q-4]`; minimal retry aman dan pesan error jelas | P1 |
| NFR-12 | Pemeliharaan | Kode modular, bertipe (TypeScript), konfigurasi lewat environment variable | P0 |
| NFR-13 | Lokalisasi | Format tanggal Indonesia, angka dan Rupiah (contoh tampilan: Rp150.000) | P0 |

---

## 10. Business Rules

| ID | Aturan |
|---|---|
| BR-1 | Modal awal dan dana tambahan bukan pendapatan dan bukan laba `[Keputusan 12]` |
| BR-2 | Saldo akhir = saldo awal + kas masuk − kas keluar |
| BR-3 | Seluruh pembayaran di MVP adalah tunai; seluruh hasil penjualan masuk sebagai kas fisik `[D-004]` |
| BR-4 | Satu pengeluaran dapat memiliki banyak alokasi sumber dana; total alokasi = nominal pengeluaran `[Keputusan 11]` |
| BR-5 | Alokasi tidak boleh melebihi saldo sumber dana yang dipakai |
| BR-6 | Modal bersama dapat dipakai pengeluaran organisasi mana pun sesuai izin `[D-002]` |
| BR-7 | Data transaksi, stok, dan keuangan tidak dihapus permanen; koreksi lewat reversal atau adjustment |
| BR-8 | Admin hanya mengakses organisasi sesuai izin yang diberikan Super Admin `[D-001]` |
| BR-9 | Stok berkurang otomatis saat transaksi berhasil; penjualan melebihi stok hanya oleh Admin berizin dan wajib ditandai `[D-005]` |
| BR-10 | Setiap data masukan mencatat penginputnya `[D-007]` |
| BR-11 | Hanya Super Admin yang membuka dan menutup sesi kas `[D-009]` |
| BR-12 | Selisih kas fisik dicatat sebagai adjustment dan tidak mengubah transaksi asli `[A-2]` |
| BR-13 | Pembatalan transaksi: stok dikembalikan lewat pergerakan stok, pendapatan dikoreksi lewat reversal, riwayat asli tetap ada `[A-4]` |
| BR-14 | Mobile publik hanya melihat angka agregat yang disetujui `[D-003]`, `[A-8]` |
| BR-15 | Harga pada item transaksi adalah harga saat transaksi, dan tidak berubah bila harga produk diubah |

---

## 11. User Stories

| ID | Sebagai | Saya ingin | Agar | Requirement |
|---|---|---|---|---|
| US-1 | Super Admin | membuat akun Admin dan mengatur izin per organisasi | akses sesuai tanggung jawab | AUTH-2, AUTH-3 |
| US-2 | Admin | login dan hanya melihat menu yang sesuai izin saya | tidak salah akses | AUTH-1, AUTH-5 |
| US-3 | Kasir | mencari produk, menambah ke keranjang, dan menyelesaikan pembayaran tunai | pembeli dilayani cepat | POS-1 sampai POS-5 |
| US-4 | Kasir | ditolak bila stok tidak cukup | stok tidak salah | POS-7 |
| US-5 | Admin berizin | menjual melebihi stok tercatat dengan tanda khusus | penjualan tidak terhenti | POS-8 |
| US-6 | Admin | transaksi tidak tersimpan dua kali saat jaringan lambat | data tidak ganda | POS-9 |
| US-7 | Admin berizin | membatalkan transaksi dengan catatan reversal | kesalahan terkoreksi tanpa menghapus riwayat | POS-13 |
| US-8 | Admin | mengelola produk dan kategori | katalog selalu benar | PROD-1 sampai PROD-4 |
| US-9 | Admin | menambah dan menyesuaikan stok dengan alasan | stok akurat dan terlacak | INV-2, INV-3 |
| US-10 | Admin | mencatat modal awal dan dana tambahan | modal tercatat terpisah dari pendapatan | FIN-1, FIN-3 |
| US-11 | Admin | mencatat pengeluaran dengan satu atau beberapa sumber dana | pembiayaan tercatat benar | FIN-5, FUND-3, FUND-4 |
| US-12 | Admin | ditolak bila alokasi tidak sama dengan nominal atau melebihi saldo | keuangan konsisten | FUND-4, FUND-5 |
| US-13 | Super Admin | membuka dan menutup sesi kas per organisasi | periode kas terkendali | CASH-3, CASH-4 |
| US-14 | Admin | menginput uang fisik saat tutup kas dan melihat selisih | kas fisik dan sistem cocok | CASH-5, CASH-6 |
| US-15 | Super Admin | melihat laporan per organisasi dan gabungan | evaluasi menyeluruh | RPT-1 sampai RPT-7 |
| US-16 | Pemantau publik | membuka aplikasi dan langsung melihat ringkasan penjualan | memantau tanpa akun | PUB-1 sampai PUB-4 |
| US-17 | Super Admin | mengatur kategori data yang tampil publik | kontrol keterbukaan data | PUB-7 |
| US-18 | Super Admin | melihat siapa menginput dan mengubah data | akuntabilitas | AUD-1, AUD-3 |
| US-19 | Admin | mencetak atau membagikan struk digital | pembeli bisa mendapat bukti | POS-14 |

---

## 12. Acceptance Criteria

Format: *Given* (kondisi awal), *When* (aksi), *Then* (hasil yang dapat diuji).

**AC-US-3 (transaksi tunai)**

1. Given sesi kas terbuka dan produk tersedia, when kasir menyimpan transaksi dengan uang diterima ≥ total, then transaksi tersimpan, stok berkurang sesuai kuantitas, kas masuk tercatat, dan kembalian = uang diterima − total.
2. Given uang diterima < total, when kasir menyimpan, then transaksi ditolak dengan pesan jelas dan tidak ada data tersimpan.
3. Given harga produk di klien dimanipulasi, when transaksi dikirim, then backend memakai harga resmi dan menolak atau mengoreksi ketidaksesuaian.

**AC-US-4 (stok tidak cukup)**

1. Given stok produk A = 2, when kasir menjual 3 tanpa izin `pos.oversell`, then transaksi ditolak, stok tetap 2, dan tidak ada catatan transaksi.

**AC-US-5 (oversell)**

1. Given Admin berizin `pos.oversell` dan stok A = 2, when menjual 3, then transaksi tersimpan, transaksi diberi flag, audit log tercatat, dan selisih stok terlihat di laporan inventori.
2. Given Admin tanpa izin tersebut, when mencoba hal yang sama lewat API langsung, then ditolak oleh backend.

**AC-US-6 (anti ganda)**

1. Given permintaan simpan transaksi yang sama dikirim dua kali dengan kunci idempotency yang sama, then hanya satu transaksi tersimpan dan stok berkurang sekali.

**AC-US-7 (pembatalan)** `[A-4]`

1. Given transaksi sah dan pengguna berizin `pos.void`, when dibatalkan, then status transaksi menjadi dibatalkan, stok kembali lewat pergerakan stok, reversal tercatat di keuangan, dan data asli tidak terhapus.
2. Given pengguna tanpa izin, when mencoba membatalkan, then ditolak.

**AC-US-11 dan US-12 (alokasi pengeluaran)**

1. Given pengeluaran Rp150.000 dengan alokasi Modal Awal Rp50.000 dan Hasil Penjualan Rp100.000, when disimpan, then tersimpan dan saldo kedua sumber dana berkurang sesuai alokasi.
2. Given total alokasi ≠ Rp150.000, when disimpan, then ditolak.
3. Given saldo sumber dana lebih kecil dari alokasi, when disimpan, then ditolak.
4. Given pengeluaran memakai modal awal saja, atau hasil penjualan saja, then masing-masing tersimpan benar dan saldo sumber lain tidak berubah.
5. Given pengeluaran memakai Modal Bersama dan dana organisasi, then dicatat sesuai aturan pada `[Q-1]`.

**AC-US-10 (modal bukan pendapatan)**

1. Given modal awal Rp1.000.000 dicatat dan tidak ada penjualan, then pendapatan penjualan = Rp0, hasil operasional = Rp0, dan saldo kas = Rp1.000.000.

**AC-US-13 dan US-14 (sesi kas)**

1. Given sesi kas tertutup, when Admin mencoba menyimpan transaksi atau pengeluaran, then ditolak.
2. Given Admin, when mencoba membuka atau menutup sesi kas, then ditolak; hanya Super Admin yang berhasil.
3. Given saldo sistem Rp500.000 dan uang fisik Rp490.000 saat tutup kas, then selisih −Rp10.000 tercatat sebagai adjustment dengan penginput dan waktu, transaksi asli tidak berubah, dan saldo awal sesi berikutnya mengikuti hasil adjustment `[A-2]`.

**AC-US-2 dan isolasi data (organisasi)**

1. Given Admin BTWP tanpa izin lintas organisasi, when meminta data BUWP (UI atau API), then ditolak dan tidak ada data bocor.
2. Given Admin BTWP dengan akses `view` ke BUWP, when mencoba mengubah data BUWP, then ditolak.

**AC-US-16 dan US-17 (mobile publik)**

1. Given aplikasi mobile dibuka tanpa akun, then dashboard publik tampil dan tidak ada layar login.
2. Given klien publik meminta tabel transaksi atau rincian pengeluaran, then ditolak.
3. Given Super Admin mematikan kategori "ringkasan keuangan", then kategori itu tidak lagi muncul di mobile tanpa rilis ulang `[A-8]`.
4. Given stok produk negatif, then mobile menampilkan status "habis", bukan angka negatif `[A-5]`.

**AC-US-15 (laporan)**

1. Given data BTWP dan BUWP, then laporan BTWP hanya berisi data BTWP, laporan BUWP hanya data BUWP, dan laporan gabungan = jumlah keduanya tanpa penghitungan ganda dana bersama.

---

## 13. Data Requirements

Skema final dirancang di Phase 3. Berikut kebutuhan data tingkat konseptual.

| Entitas konseptual | Keterangan |
|---|---|
| Pengguna dan profil | Identitas, status aktif, peran |
| Organisasi | BTWP dan BUWP |
| Keanggotaan dan izin | Hubungan pengguna-organisasi beserta izin `[D-001]` |
| Kategori dan produk | Terikat organisasi; harga, status aktif, gambar |
| Transaksi dan item transaksi | Harga saat transaksi, uang diterima, kembalian, status, flag oversell, penginput |
| Pergerakan stok | Jenis, jumlah, alasan, referensi, penginput |
| Sumber dana | Jenis, cakupan (organisasi atau bersama), saldo turunan |
| Transaksi kas dan alokasinya | Pemasukan dan pengeluaran; alokasi per sumber dana |
| Kategori pengeluaran | Daftar dapat dikelola |
| Sesi kas | Organisasi, pembuka, penutup, waktu, saldo awal, saldo sistem, uang fisik, selisih |
| Pengaturan visibilitas publik | Status per kategori data `[A-8]` |
| Audit log | Aksi, pelaku, waktu, objek, nilai sebelum dan sesudah |

**Aturan data.**

- Nilai uang bertipe angka presisi tetap.
- Tidak ada penghapusan permanen untuk transaksi, keuangan, dan stok.
- Semua catatan memiliki penginput dan stempel waktu.
- Data produksi tidak boleh berisi data palsu; data uji hanya di lingkungan non-produksi.

## 14. Reporting Requirements

| Laporan | Isi utama | Cakupan |
|---|---|---|
| Penjualan | Total penjualan, jumlah transaksi, produk terjual, produk terlaris, tren | BTWP, BUWP, gabungan |
| Keuangan | Pemasukan per jenis, pengeluaran per kategori, hasil operasional, saldo per sumber dana | BTWP, BUWP, gabungan |
| Cash flow | Saldo awal, kas masuk, kas keluar, saldo akhir, per sesi kas | Per organisasi |
| Pengeluaran | Daftar dan ringkasan per kategori dan sumber dana | Per organisasi |
| Inventori | Stok saat ini, pergerakan, selisih akibat oversell | Per organisasi |

**Aturan laporan.**

- Laporan memakai filter tanggal dan sesi kas.
- Modal awal dan dana tambahan ditampilkan terpisah dari pendapatan.
- Transaksi dibatalkan tampil sebagai reversal, bukan menghilang.
- Hak akses laporan mengikuti izin dan akses organisasi.

---

## 15. Security Requirements

| ID | Requirement | Prioritas |
|---|---|---|
| SEC-1 | Row Level Security aktif di semua tabel; akses berdasarkan peran dan izin per organisasi | P0 |
| SEC-2 | Semua otorisasi ditegakkan di backend; frontend tidak dipercaya | P0 |
| SEC-3 | Klien publik hanya dapat mengakses view atau RPC publik khusus; tidak ada akses langsung ke tabel transaksi atau keuangan | P0 |
| SEC-4 | Kunci `service_role` dan secret lain tidak pernah ada di kode klien web maupun mobile | P0 |
| SEC-5 | Tidak ada kredensial hardcoded; konfigurasi lewat environment variable | P0 |
| SEC-6 | Validasi input di backend untuk semua operasi (nominal, tipe, panjang, rentang) | P0 |
| SEC-7 | Operasi transaksi dan keuangan dilakukan lewat fungsi atomik di database | P0 |
| SEC-8 | Pencegahan duplikasi permintaan (idempotency) pada operasi tulis penting | P0 |
| SEC-9 | Audit log tidak dapat diubah atau dihapus oleh pengguna aplikasi | P0 |
| SEC-10 | Unggahan file (gambar produk, nota) dibatasi tipe dan ukuran, dan penyimpanan diatur aksesnya | P1 |
| SEC-11 | Rate limiting pada endpoint publik dan login | P1 |
| SEC-12 | Tidak ada data sensitif pada log klien atau URL | P0 |
| SEC-13 | Pengujian isolasi organisasi dan batas data publik wajib lulus sebelum rilis | P0 |

## 16. MVP Scope

**Termasuk MVP (P0 dan P1):**

- Login, manajemen akun, izin per organisasi.
- Dashboard.
- POS tunai dengan validasi stok, anti-ganda, pembatalan, dan struk digital.
- Produk, kategori, dan inventori dengan riwayat pergerakan stok.
- Keuangan: modal awal, dana tambahan, pemasukan lain, pengeluaran dengan alokasi multi-sumber dana.
- Sesi kas dan rekonsiliasi (buka dan tutup oleh Super Admin, input uang fisik, adjustment selisih).
- Laporan penjualan, keuangan, cash flow, pengeluaran, dan inventori; per organisasi dan gabungan.
- Aplikasi mobile publik Android dan iOS dengan data agregat yang disetujui.
- Audit log.

**Di luar MVP:**

- Barcode `[Keputusan 9]`.
- Metode pembayaran selain tunai `[D-004]`.
- Printer thermal `[D-008]`.
- Entitas stand dan multi-stand `[D-006]`.
- Mode offline penuh (kecuali diputuskan lain di `[Q-4]`).
- Notifikasi push, akun publik, dan fitur tulis di mobile.

## 17. Future Development

| Ide | Catatan |
|---|---|
| Mode offline kasir dengan sinkronisasi | Tergantung `[Q-4]` |
| QRIS dan transfer bank | Perlu rekonsiliasi non-tunai |
| Printer thermal | Perlu kompatibilitas perangkat |
| Barcode scanning | Dikecualikan dari MVP |
| Multi-stand per event | Perlu entitas stand |
| Entitas event dan laporan per event | Tergantung `[Q-2]` |
| Notifikasi stok menipis | Penyempurnaan inventori |
| Ekspor lanjutan dan analitik tambahan | Penyempurnaan laporan |

## 18. Risks and Dependencies

### 18.1 Risiko

| ID | Risiko | Dampak | Mitigasi |
|---|---|---|---|
| R-1 | Sinyal buruk di lokasi event | Kasir terhenti | Putuskan `[Q-4]`; retry aman dan pesan error jelas |
| R-2 | Data publik tanpa login terbuka bagi siapa saja | Kebocoran informasi | Hanya agregat, view atau RPC khusus, sakelar per kategori, rate limiting |
| R-3 | Oversell menimbulkan stok negatif | Data stok tidak akurat | Flag, audit log, izin khusus, laporan selisih |
| R-4 | Izin lintas organisasi per akun membuat RLS kompleks | Celah akses atau bug | Matriks izin eksplisit dan pengujian isolasi data |
| R-5 | Dana bersama menyebabkan penghitungan ganda atau pembebanan tidak jelas | Laporan keliru | Selesaikan `[Q-1]` sebelum Phase 3 |
| R-6 | Proses tutup kas terhambat karena hanya Super Admin yang dapat menutup | Operasional menunggu | Pastikan ada lebih dari satu Super Admin dan prosedur jelas |
| R-7 | Proses pendaftaran dan review App Store iOS | Jadwal rilis tertunda | Mulai lebih awal; siapkan akun Apple Developer |
| R-8 | Gambar referensi UI belum diterima | Phase 2 tertunda | Kirim gambar sebelum Phase 2 |
| R-9 | Kesalahan input uang fisik saat tutup kas | Adjustment keliru | Konfirmasi sebelum simpan dan riwayat adjustment tidak dihapus |

### 18.2 Dependensi

- Persetujuan PRD ini sebelum Phase 2.
- Jawaban pertanyaan terbuka, terutama `[Q-1]` sebelum Phase 3.
- Gambar referensi dashboard untuk Phase 2.
- Akun layanan: Supabase, Vercel, Expo EAS, Google Play Developer, Apple Developer.

## 19. Open Questions dan Asumsi

### 19.1 Asumsi (belum menjadi keputusan bisnis)

| ID | Asumsi | Perlu dikonfirmasi |
|---|---|---|
| A-1 | Super Admin menentukan waktu tutup kas, sedangkan Admin berizin `cash.count` yang menginput uang fisik | Majid |
| A-2 | Selisih kas dicatat sebagai adjustment; saldo awal sesi berikutnya = saldo akhir setelah adjustment | Majid |
| A-3 | Saat sesi kas tertutup, transaksi penjualan dan pencatatan keuangan baru ditolak | Majid |
| A-4 | Pembatalan transaksi mengembalikan stok dan membuat reversal; hanya pengguna berizin `pos.void` | Majid |
| A-5 | Stok publik ditampilkan sebagai status, bukan angka negatif | Majid |
| A-6 | Laporan gabungan tidak menghitung ganda dana bersama | Majid |
| A-7 | Dana tambahan dan pemasukan lain juga dapat bercakupan organisasi atau bersama, seperti modal awal | Majid |
| A-8 | Data publik hanya angka agregat, dengan sakelar per kategori oleh Super Admin | Majid |

### 19.2 Pertanyaan terbuka

| ID | Pertanyaan | Usulan awal (belum keputusan) |
|---|---|---|
| Q-1 | Siapa yang boleh memakai dana bersama, dan bagaimana pengeluaran yang memakai dana bersama dibebankan di laporan per organisasi? | Hanya Super Admin atau Admin berizin pada kedua organisasi; beban dicatat pada organisasi pemilik pengeluaran dengan penanda dana bersama |
| Q-2 | Apakah perlu pemisahan data per **event** (periode kegiatan), atau cukup tanggal dan sesi kas? | Cukup tanggal dan sesi kas di MVP |
| Q-3 | Siapa yang boleh membatalkan transaksi, dan apakah boleh setelah sesi kas ditutup? | Hanya izin `pos.void`, dan hanya pada sesi kas terbuka; setelah tutup perlu Super Admin |
| Q-4 | Apakah kasir perlu mode offline? | Tidak di MVP; retry aman saja |
| Q-5 | Adakah batas selisih kas yang dapat diterima saat tutup kas? | Tanpa batas, semua selisih dicatat |
| Q-6 | Bagaimana pembelian produk diperlakukan dalam hasil operasional? | Dihitung sebagai pengeluaran biasa pada periode pencatatan |
| Q-7 | Bisa kirim gambar referensi dashboard? | Diperlukan sebelum Phase 2 |

## 20. Success Metrics

Target di bawah adalah **usulan** dan perlu disepakati.

| Metrik | Cara ukur | Target usulan |
|---|---|---|
| Kecepatan transaksi kasir | Waktu dari pilih produk sampai transaksi tersimpan | Lebih cepat dari pencatatan manual sebelumnya |
| Akurasi kas | Selisih kas fisik vs sistem per tutup kas | Mendekati nol; selisih selalu terdokumentasi |
| Integritas data | Transaksi ganda atau parsial | Nol kasus |
| Keamanan | Pengujian isolasi organisasi dan batas data publik | Seluruh skenario lulus |
| Kelengkapan audit | Persentase data bertanda penginput | 100% |
| Adopsi mobile | Jumlah pemantau aktif | Ditetapkan setelah peluncuran |

---

## Lampiran A. Decision Log

| ID | Topik | Keputusan | Status | Tanggal |
|---|---|---|---|---|
| D-001 | Akses Admin lintas organisasi | Izin ditentukan per akun Admin oleh Super Admin | Terkonfirmasi | 20 Nov 2026 |
| D-002 | Modal awal | Per organisasi dan bersama; pengeluaran dapat dialokasikan dari keduanya | Terkonfirmasi | 20 Nov 2026 |
| D-003 | Data publik di mobile | Total penjualan, jumlah transaksi, grafik, produk terlaris, ringkasan per organisasi, info stok, ringkasan keuangan | Terkonfirmasi | 20 Nov 2026 |
| D-004 | Metode pembayaran | Tunai saja | Terkonfirmasi | 20 Nov 2026 |
| D-005 | Pengurangan stok | Otomatis; Admin berizin boleh menjual meski stok tercatat kurang | Terkonfirmasi | 20 Nov 2026 |
| D-006 | Stand per event | Satu stand per organisasi; tanpa entitas stand | Terkonfirmasi | 20 Nov 2026 |
| D-007 | Pelacakan penginput | Setiap data mencatat siapa penginputnya | Terkonfirmasi | 20 Nov 2026 |
| D-008 | Struk | Opsional; struk digital, tanpa printer thermal | Terkonfirmasi | 20 Nov 2026 |
| D-009 | Rekonsiliasi kas | Tutup kas harian per organisasi; Super Admin menentukan buka dan tutup kas | Terkonfirmasi | 20 Nov 2026 |
| D-010 | Persetujuan PRD | PRD v0.1 disetujui beserta usulan default untuk A-1 sampai A-8 dan Q-1 sampai Q-6 sebagai working decision; dapat direvisi | Disetujui sebagai default kerja | 20 Nov 2026 |

Keputusan awal 1 sampai 15 pada brief proyek (nama, dua organisasi, laporan terpisah dan gabungan, web, Android, iOS, tanpa login dan read-only di mobile, tanpa barcode, keuangan dengan pemasukan dan pengeluaran, multi-sumber dana, modal terpisah dari pendapatan, satu backend, Supabase dan PostgreSQL, gambar referensi) dirujuk sebagai `[Keputusan n]`.

## Lampiran B. Glosarium

| Istilah | Arti |
|---|---|
| BTWP, BUWP | Dua organisasi pengguna sistem |
| Sesi kas | Periode kas yang dibuka dan ditutup oleh Super Admin untuk satu organisasi |
| Modal Awal | Dana awal operasional; bukan pendapatan |
| Modal Bersama | Dana awal yang dipakai bersama BTWP dan BUWP |
| Dana Tambahan | Tambahan dana selama operasional; bukan pendapatan |
| Hasil Penjualan | Total penjualan POS yang diterima tunai |
| Hasil operasional | Pendapatan penjualan dikurangi pengeluaran |
| Adjustment | Catatan koreksi tanpa mengubah data asli |
| Reversal | Catatan pembalik untuk membatalkan efek transaksi |
| Oversell | Penjualan melebihi stok tercatat oleh Admin berizin |
| Idempotency | Jaminan permintaan yang diulang tidak menghasilkan data ganda |
| RLS | Row Level Security di PostgreSQL |
| RPC | Fungsi database yang dipanggil dari klien |
