# Wahidiyah Store — Panduan Pengguna

## Peran

| Peran | Bisa melakukan |
|---|---|
| **Super Admin** | Kelola akun dan izin, buka dan tutup kas, atur data publik, lihat laporan gabungan dan audit log |
| **Admin** | Sesuai izin yang diberikan Super Admin per organisasi (kasir, produk, stok, keuangan, laporan, hitung uang fisik) |
| **Pemantau publik** | Hanya melihat ringkasan angka di aplikasi mobile (tanpa akun) |

## Alur harian event

1. **Super Admin membuka kas** (Keuangan → Sesi Kas → Buka Kas). Tanpa kas terbuka, penjualan dan pencatatan ditolak.
2. **Pencatat keuangan** mencatat modal awal atau dana tambahan (Keuangan → Pemasukan). Ini **bukan pendapatan**.
3. **Kasir** berjualan di menu Kasir: ketuk produk, atur jumlah, tekan Bayar (atau F2), isi uang diterima, Selesaikan. Struk dapat dilihat, dicetak, atau dibagikan.
4. Belanja operasional dicatat di Keuangan → Pengeluaran → Pengeluaran baru. Satu pengeluaran boleh memakai beberapa sumber dana; **Sisa belum teralokasi harus Rp0** dan tiap alokasi tidak boleh melebihi saldo sumber dana. Tombol "Bagi otomatis" membantu mengisi.
5. **Akhir sesi:** petugas dengan izin `cash.count` menghitung uang fisik dan mengisinya di Sesi Kas. **Super Admin** meninjau selisih lalu menutup kas. Selisih dicatat terpisah dan tidak mengubah modal atau penjualan.

## Kasir

- Produk habis tidak dapat ditambah, kecuali Anda berizin "menjual melebihi stok" (wajib mengisi alasan; transaksi diberi tanda).
- Jika jaringan putus saat menyelesaikan transaksi, tekan **Selesaikan** lagi dengan keranjang yang sama: sistem aman dari transaksi ganda.
- Salah transaksi? Minta orang berizin "membatalkan transaksi" membatalkannya (Transaksi → pilih transaksi → Batalkan). Stok kembali dan kas dibalik; catatan asli tetap ada.

## Keuangan

- **Modal awal, dana tambahan, pemasukan lain** masuk ke sumber dana masing-masing, bukan ke pendapatan.
- **Hasil operasional** = penjualan bersih − pengeluaran bersih.
- **Dana bersama** dapat dipakai pengeluaran organisasi mana pun, tetapi hanya oleh Super Admin atau pengguna yang berizin mencatat keuangan di semua organisasi.
- Salah catat? Gunakan **Balik** pada pemasukan/pengeluaran. Catatan tidak pernah dihapus.

## Super Admin

- **Pengguna:** buat akun Admin (kata sandi sementara; pengguna wajib menggantinya), atur akses per organisasi (Tidak ada/Lihat/Kelola) dan izin, reset sandi, nonaktifkan.
- **Pengaturan → Visibilitas Publik:** nyalakan atau matikan informasi yang tampil di aplikasi mobile; berlaku langsung.
- **Pengaturan → Audit Log:** riwayat perubahan penting (hanya baca).
- Buat minimal dua Super Admin agar kas tetap dapat ditutup bila satu berhalangan.

## Istilah

| Istilah | Arti |
|---|---|
| Sesi kas | Periode kas yang dibuka dan ditutup Super Admin |
| Sumber dana | Kantong dana: modal awal, dana tambahan, hasil penjualan, pemasukan lain, selisih kas |
| Pembalikan | Catatan pembalik untuk membatalkan efek catatan lama tanpa menghapusnya |
| Selisih kas | Beda antara uang fisik dan saldo sistem saat tutup kas |

## Mode Gabungan dan Kasir lintas organisasi

- **Super Admin** dapat memilih **Gabungan** di pemilih organisasi (Dashboard, Kasir, Laporan). Untuk **Admin**, Super Admin harus mengizinkannya lebih dulu: Pengguna → **Izinkan Gabungan** (dapat dicabut kapan saja).
- Akun yang diizinkan melihat Dashboard dan Kasir di mode Gabungan, hanya untuk organisasi tempat ia menjadi anggota. Laporan gabungan dan keuangan gabungan tetap khusus Super Admin.
- **Kasir Gabungan:** produk dari beberapa organisasi tampil dengan label organisasi. Saat Bayar, sistem membuat **satu struk per organisasi**. Jika salah satu gagal (mis. kas organisasi itu belum dibuka), yang sudah tersimpan tidak diulang; sisa keranjang dapat dicoba lagi.
- Berganti organisasi di Kasir **mengosongkan keranjang**, menutup dialog bayar, dan menghapus struk sebelumnya.

