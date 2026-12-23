# Paket Bundling (fixed bundle)

## Desain
- Tabel: `bundles`, `bundle_components` (2-20 produk berbeda, jumlah 1-999, satu organisasi), `transaction_bundle_items` dan `transaction_bundle_components` (snapshot yang tidak dapat diubah). Paket bukan produk dan tidak punya stok sendiri.
- Klien hanya membaca tabel (RLS). Perubahan lewat RPC `save_bundle` dan `set_bundle_active` (izin `product.manage`, diaudit). Paket tidak dihapus, hanya dinonaktifkan.
- `create_sale` (signature tidak berubah) menerima baris `{bundle_id, quantity}`. Harga dan komposisi diambil dari basis data. Kebutuhan stok produk satuan dan komponen paket dijumlahkan, lalu dicatat sebagai satu pergerakan stok per produk per transaksi.
- `void_sale` memulihkan stok dari snapshot, sehingga perubahan paket sesudah penjualan tidak berpengaruh.
- Omzet paket dihitung satu kali pada harga paket (view `v_sale_lines`). Komponen tidak menambah omzet. Di laporan, paket masuk kategori "Paket Bundling".

## Kebijakan konflik offline
Penjualan offline menyimpan harga dan komposisi saat dijual. Server memeriksanya saat sinkronisasi dan tidak pernah mengubah atau membuang transaksi secara diam-diam.

| Kondisi | Hasil | Tindakan |
|---|---|---|
| Harga paket berubah | `price_changed` | Terima harga server, atau batalkan antrean lokal |
| Komposisi berubah | `bundle_changed` | Admin mengembalikan komposisi lalu coba lagi, atau batalkan antrean |
| Paket nonaktif | `bundle_inactive` | Aktifkan paket lalu coba lagi, atau batalkan antrean |
| Komponen nonaktif / stok kurang / kas tertutup / izin dicabut | konflik yang sudah ada | Sama seperti produk satuan |
| Sesi login berakhir | `auth_required` | Masuk lagi lalu sinkronkan |

Percobaan ulang memakai kunci idempotency yang sama. Master paket hanya dapat diubah saat online.

## Urutan deploy
1. Terapkan migrasi `20261223000100` lalu `20261223000200` (uji di staging dulu).
2. Deploy web segera sesudahnya. Jangan membuat paket sebelum semua perangkat kasir memakai web baru.

Migrasi `20261223000100` menjadikan dua fungsi pemeriksa ledger `security definer`. Tanpa itu, pada PostgreSQL 17 ke bawah pemeriksaan tertunda saat COMMIT berjalan dengan RLS peran pemanggil dan dapat menolak penjualan yang sah.

## Kompatibilitas dan rollback
Migrasi bersifat aditif. Rollback yang disarankan:
1. Nonaktifkan semua paket, lalu deploy ulang web versi sebelumnya.
2. Bila fungsi perlu dikembalikan, buat migrasi baru yang menyalin definisi sebelumnya (`create_sale`/`_sale_payload` dari `20261215000100`, `void_sale` dan `check_transaction_total` dari migrasi m6, fungsi laporan dari m9, m10, m11). Lakukan hanya bila belum ada penjualan paket: fungsi lama tidak memulihkan stok komponen saat void dan menolak total yang berisi paket.
3. Jangan menghapus tabel paket yang sudah berisi transaksi.
4. `alter function public.check_cash_allocation_sum() security invoker;` dan `alter function public.check_transaction_total() security invoker;` mengembalikan perilaku lama.

Catatan:
- Web lama tidak menampilkan baris paket pada riwayat.
- Antrean paket yang disinkronkan oleh web lama berakhir sebagai konflik `PRODUCT_INACTIVE`; transaksi lokalnya tetap ada.
- IndexedDB naik ke versi 2. Uji dulu perilaku web lama pada perangkat yang sudah versi 2, dan sinkronkan semua antrean sebelum rollback.
