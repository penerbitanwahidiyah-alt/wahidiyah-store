# Wahidiyah Store — Deployment Guide

> **Status:** panduan ini **belum pernah dijalankan end-to-end**. Tidak ada proyek Supabase, Vercel, Expo, atau akun toko aplikasi yang dipakai selama pengembangan. Ikuti urutan ini dan catat hasil tiap langkah. Jangan menyatakan aplikasi sudah terpublikasi sebelum dikonfirmasi.

## 1. Backend (Supabase)

1. Buat proyek **staging** dan **production** terpisah. Catat project ref dan kata sandi database.
2. Periksa paket layanan: kebijakan jeda proyek, backup harian, dan *point-in-time recovery* (belum diverifikasi, `TQ-3`).
3. Konfigurasi Auth: matikan pendaftaran publik, kata sandi minimal 10 karakter, aktifkan MFA.
4. Terapkan migrasi: `supabase link --project-ref <ref>` lalu `supabase db push` (atau workflow manual `Deploy backend`).
5. Deploy fungsi: `supabase functions deploy admin-user-management` dan `public-api`; set rahasia `ALLOWED_ORIGIN` berisi URL web; boleh beberapa origin dipisah koma (mis. `https://app.example.com,https://admin.example.com`). `http://localhost:5173` selalu diizinkan oleh `admin-user-management`; bila tidak diinginkan di produksi, hapus `DEV_ORIGIN` dari `logic.ts` sebelum deploy.
6. Buat Super Admin pertama dengan `scripts/create-super-admin.mjs` (nilai dari environment). Buat **dua** Super Admin.
7. Verifikasi bucket `product-images` dan `receipts` ada dan privat; verifikasi seed (BTWP, BUWP, sumber dana, kategori).
8. Verifikasi RLS di proyek nyata (lihat `SECURITY_GUIDELINES.md` bagian 3).

## 2. Web (Vercel)

1. Impor repositori; direktori root `apps/web`; build `pnpm build`; output `dist`.
2. Set environment: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (anon saja).
3. Hubungkan domain; pastikan HTTPS aktif.
4. Verifikasi: login, header keamanan (CSP tidak memblokir), alur kasir, tutup kas.

## 3. Mobile (Expo EAS)

1. Ganti `bundleIdentifier` dan `package` di `apps/mobile/app.config.ts` dengan identitas organisasi.
2. `cd apps/mobile && npm install && npx expo install --fix`; kunci versi paket setelah berhasil.
3. `eas login`, `eas build:configure`, lalu `eas build --profile preview --platform all`.
4. Uji di perangkat Android dan iOS nyata, termasuk jaringan terputus dan layar kecil.
5. **Android:** akun Google Play Developer (biaya satu kali); unggah AAB, uji internal, lalu pengajuan.
6. **iOS:** keanggotaan **Apple Developer Program** (berbayar tahunan), sertifikat dan profil lewat EAS, uji lewat TestFlight, lalu pengajuan App Store. Siapkan kebijakan privasi dan deskripsi data (aplikasi hanya menampilkan agregat tanpa login).
7. Review toko dapat memakan waktu; mulai lebih awal.

## 4. Verifikasi pasca-deploy

- [ ] Login Super Admin dan Admin berfungsi; Admin A tidak melihat data B.
- [ ] Buka kas → jual → belanja → hitung fisik → tutup kas berjalan; selisih tercatat.
- [ ] Laporan sesuai angka dashboard.
- [ ] Mobile menampilkan data; mematikan kategori di Pengaturan menghilangkannya tanpa rilis ulang.
- [ ] `anon` tidak dapat membaca tabel (uji dengan kunci anon via REST).
- [ ] Backup berjalan.

## 5. Rollback

- Web: promosikan deployment Vercel sebelumnya.
- Basis data: migrasi bersifat maju-saja; perbaiki dengan migrasi baru. Data hanya dipulihkan dari backup.
- Mobile: tarik rilis di konsol toko dan unggah build sebelumnya.
