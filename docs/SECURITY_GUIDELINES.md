# Wahidiyah Store — Security Guidelines

## 1. Kontrol yang dirancang dan diterapkan di kode

| Area | Kontrol |
|---|---|
| Data | RLS `ENABLE` + `FORCE` di semua tabel; `anon` tanpa hak tabel sama sekali; hak default objek baru dicabut; penulisan data bisnis hanya lewat fungsi `SECURITY DEFINER` dengan `search_path = ''` |
| Otorisasi | Peran + akses per organisasi + izin fitur; seluruhnya dievaluasi di backend (`has_perm`, `can_view_org`, `can_see_finance`); UI hanya menyembunyikan |
| Buku besar | Stok, kas, alokasi, transaksi, item, dan audit bersifat append-only (trigger menolak UPDATE/DELETE/TRUNCATE); koreksi lewat pembalikan |
| Uang | `numeric(14,2)` di database, sen bilangan bulat di klien; total transaksi dan alokasi diperiksa oleh constraint tertunda |
| Konkurensi | Kunci baris berurutan, kunci advisory idempotency, indeks unik (sesi terbuka, pembalikan, kunci idempotency) |
| Publik | Hanya fungsi `public_*` (angka agregat), sakelar per kategori oleh Super Admin, rentang tetap, `statement_timeout` |
| Rahasia | `service_role` hanya di Edge Function `admin-user-management`; tidak ada di bundle web/mobile; skrip pemeriksa bundle di CI |
| Akun | Pendaftaran publik dimatikan; akun dibuat Super Admin; kata sandi minimal 10 karakter; penonaktifan lewat ban token |
| Web | CSP ketat, HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (`apps/web/vercel.json`) |
| Unggahan | Bucket privat; tipe dan ukuran dibatasi; path wajib `{organization_id}/...`; nota tanpa UPDATE/DELETE klien |
| Audit | Semua perubahan penting (akses, harga, stok, kas, pengeluaran, penjualan, visibilitas) tercatat dengan pelaku dan nilai sebelum/sesudah; hanya Super Admin membaca |

## 2. Yang BELUM dilakukan atau belum terverifikasi

- **MFA Super Admin**: fitur tersedia (Pengaturan > Sesi dan Keamanan, penegakan AAL2 di `is_super_admin()`), tetapi belum diverifikasi di proyek nyata; TOTP harus diaktifkan di Supabase Auth dan sakelar wajib MFA dinyalakan Super Admin.
- **Pembatasan laju** untuk fungsi publik: `public-api` hanya memberi upaya terbaik per instance. Untuk batas global gunakan WAF/CDN.
- **Backup dan pemulihan**: bergantung paket Supabase; belum diverifikasi dan belum pernah diuji pemulihan.
- **Pemindaian dependensi** otomatis (mis. `pnpm audit`) belum ada di CI.
- **Uji penetrasi** manual (manipulasi harga/ID organisasi dari klien nyata, replay, injeksi input) belum dilakukan terhadap sistem yang ter-deploy.
- Kode M9 sampai M11 belum pernah dijalankan.

## 3. Daftar periksa sebelum produksi

1. Jalankan seluruh tes (`pnpm test`) dan pastikan hijau; jalankan juga terhadap Postgres versi yang sama dengan Supabase.
2. Pastikan `enable_signup = false` dan kata sandi minimal di konfigurasi Auth proyek produksi.
3. Aktifkan MFA untuk semua Super Admin.
4. Pastikan `SUPABASE_SERVICE_ROLE_KEY` hanya ada di environment Edge Function dan rahasia CI.
5. Buat minimal **dua** Super Admin (kas hanya dapat ditutup Super Admin).
6. Verifikasi RLS di proyek nyata: Admin organisasi A tidak dapat membaca/mengubah data B; `anon` tidak dapat membaca tabel apa pun.
7. Verifikasi bahwa `visibility_settings` sesuai keputusan pemilik; ubah dan pastikan mobile mengikuti.
8. Konfirmasi backup berjalan dan uji satu kali pemulihan ke proyek staging.
9. Periksa header keamanan di domain produksi (CSP tidak memblokir aplikasi).
10. Siapkan prosedur rotasi kunci bila kunci bocor.

## 4. Penanganan insiden (ringkas)

- Kunci bocor: rotasi di Supabase, perbarui rahasia di Edge Function dan CI, cabut sesi pengguna.
- Akun disalahgunakan: Super Admin menonaktifkan akun (token tidak dapat diperbarui), tinjau audit log, balik transaksi/pengeluaran yang salah lewat pembalikan (jangan menghapus).
- Data publik tidak semestinya terbuka: matikan kategori terkait di Pengaturan → Visibilitas Publik (berlaku langsung).

## 5. Akses mode Gabungan dan CORS

- **Mode Gabungan** bukan hak akses data. Akun yang disetujui Super Admin hanya mendapat tampilan lintas organisasi atas data yang **sudah** boleh dilihatnya; RLS dan izin per organisasi tidak berubah. Pemberian dan pencabutan diaudit. Klien tidak dapat mengubah flag sendiri (tanpa hak UPDATE pada `profiles`).
- **Risiko yang diterima:** `http://localhost:5173` selalu diizinkan CORS pada `admin-user-management` untuk pengembangan. CORS hanya mengatur pembacaan oleh peramban; fungsi tetap menolak pemanggil yang bukan Super Admin. Meski demikian, di produksi sebaiknya hapus `DEV_ORIGIN`.
- **Seed:** `supabase/seed.sql` berisi data contoh dan hanya dijalankan oleh `supabase db reset`. Jangan menjalankannya terhadap produksi.
- **Kasir lintas organisasi:** penjualan sebagian dapat berhasil sementara organisasi lain gagal; hasil yang tersimpan ditampilkan jelas dan tidak dikirim ulang (kunci idempotensi per organisasi).

