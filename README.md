# Wahidiyah Store

Sistem Event POS, inventori, keuangan, dan monitoring penjualan untuk **BTWP** dan **BUWP**.

- **Web** (`apps/web`): kasir, transaksi, produk, stok, keuangan (sesi kas, arus kas), dashboard, laporan, manajemen pengguna, dan pengaturan. Kasir dapat berjalan **offline** (PWA, antrean lokal, sinkronisasi otomatis), dan Super Admin dapat mengaktifkan **MFA** serta batas tidak aktif.
- **Mobile** (`apps/mobile`): monitoring publik read-only tanpa login (Expo). **Belum pernah dijalankan**, lihat [Status](#status).
- **Backend** (`supabase/`): PostgreSQL, Auth, RLS, RPC `SECURITY DEFINER`, dan Edge Function.
- **Paket bersama** (`packages/shared`): util uang tanpa floating point, daftar izin, navigasi, dan tipe.

## Status

Versi **0.2.0**. Belum dinyatakan siap produksi. Detail jujur ada di [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md).

| Bagian                                                                                                          | Status                                                                             |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Fondasi, autentikasi dan izin, organisasi dan audit, produk, inventori                                          | Teruji                                                                             |
| Keuangan, POS (kasir, void, struk), sesi kas dan tutup kas, dashboard                                           | Teruji, termasuk uji konkurensi di Postgres sungguhan                              |
| Laporan, data publik (`public_*`), akses mode Gabungan, seed                                                    | Teruji di basis data; layar Laporan dan panel Visibilitas belum punya tes komponen |
| Offline-first (PWA, antrean lokal, sinkronisasi) dan Sesi dan Keamanan (MFA TOTP, wajib MFA, batas tidak aktif) | Ditulis dengan tes; **belum diverifikasi di browser maupun Supabase sungguhan**    |
| Aplikasi mobile, `public-api`, CSP di `vercel.json`, workflow CI baru                                           | **Belum pernah dijalankan**                                                        |
| Uji di Supabase sungguhan, di browser, di Android dan iOS, serta deploy                                         | **Belum dilakukan**                                                                |

Tes terakhir yang tercatat di laporan: **653 lulus** (shared 24, backend 387, web 242), ditambah ESLint, TypeScript, Prettier, build web, dan pemeriksaan rahasia pada bundle. Angka ini **belum diperbarui** setelah penambahan offline-first dan Sesi dan Keamanan; jalankan `pnpm test` untuk angka terkini.

## Prasyarat

- Node.js 22 (`.nvmrc`) dan pnpm 9 (`corepack enable` atau `npm i -g pnpm@9`)
- Untuk backend lokal penuh: Docker dan [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)
- Untuk mobile: akun Expo dan emulator atau perangkat fisik

## Menjalankan lokal

```bash
pnpm install
cp .env.example .env.local        # isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY (kunci anon saja)
pnpm dev                          # web di http://localhost:5173
```

Perintah lain:

| Perintah                            | Fungsi                                                 |
| ----------------------------------- | ------------------------------------------------------ |
| `pnpm typecheck`                    | Pengecekan tipe seluruh workspace                      |
| `pnpm lint`                         | ESLint                                                 |
| `pnpm format` / `pnpm format:check` | Prettier                                               |
| `pnpm test`                         | Seluruh tes (shared, backend, web)                     |
| `pnpm build`                        | Build web ke `apps/web/dist`                           |
| `supabase start`                    | Basis data lokal (membutuhkan Docker)                  |
| `supabase db reset`                 | Terapkan semua migrasi dari nol **lalu jalankan seed** |
| `supabase test db`                  | Uji pgTAP (saat ini hanya uji asap)                    |

## Pengujian

Uji basis data berjalan **tanpa Docker** di `packages/backend-tests`:

- **PGlite** (Postgres WASM): RLS, constraint, RPC, laporan, fungsi publik, seed, dan uji properti.
- **embedded-postgres** (Postgres sungguhan, banyak koneksi): `src/concurrency.test.ts` membuktikan kunci baris pada stok, sumber dana, pembalikan, penjualan serentak, dan tutup kas. Di mesin yang berjalan sebagai root, harness membuat pengguna `postgres` otomatis.

Catatan: embedded-postgres memakai versi PostgreSQL yang lebih baru dari Supabase, sehingga semantik penguncian terbukti tetapi bukan pada versi persisnya.

Aplikasi mobile tidak termasuk `pnpm test` (lihat [`apps/mobile/README.md`](apps/mobile/README.md)).

## Menyiapkan backend (staging)

Panduan lengkap: [`docs/DEPLOYMENT_GUIDE.md`](docs/DEPLOYMENT_GUIDE.md). Ringkasnya:

1. Buat proyek Supabase staging, lalu `supabase link --project-ref <ref>` dan `supabase db push`.
2. Deploy fungsi: `supabase functions deploy admin-user-management` dan `public-api`. Set rahasia `ALLOWED_ORIGIN` berisi URL web; boleh beberapa origin dipisah koma. `http://localhost:5173` selalu diizinkan oleh `admin-user-management`. `SUPABASE_URL`, `SUPABASE_ANON_KEY`, dan `SUPABASE_SERVICE_ROLE_KEY` disediakan platform.
3. Buat Super Admin pertama (nilai dari environment, bukan argumen): lihat komentar di `scripts/create-super-admin.mjs`. Buat minimal **dua** Super Admin, karena kas hanya dapat ditutup Super Admin.
4. Isi `.env.local` web dengan `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` (kunci anon, bukan `service_role`).

### Seed data contoh

`supabase/seed.sql` berisi **data contoh untuk pengembangan**: 4 kategori dan 6 produk dummy untuk BTWP, MBSW, dan BUWP. Idempoten (aman dijalankan berulang, tidak menimpa perubahan Anda) dan hanya mengisi organisasi yang sudah ada (MBSW dilewati bila belum dibuat). Dijalankan oleh `supabase db reset`, tidak oleh `db push`. **Jangan dijalankan terhadap produksi.** Bila belum ada akun saat reset, jalankan ulang setelah Super Admin dibuat:

```bash
psql "$DATABASE_URL" -f supabase/seed.sql
```

## Peran dan mode Gabungan

| Peran           | Cakupan                                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| **Super Admin** | Semua organisasi, akun dan izin, buka dan tutup kas, visibilitas data publik, audit log, laporan gabungan |
| **Admin**       | Organisasi dan izin yang diberikan Super Admin (kasir, produk, stok, keuangan, laporan, hitung kas)       |
| **Publik**      | Hanya angka agregat di aplikasi mobile, tanpa akun                                                        |

**Mode Gabungan** (tampilan lintas organisasi) tersedia untuk Super Admin dan untuk Admin yang disetujui Super Admin (Pengguna → **Izinkan Gabungan**). Persetujuan hanya mengubah cakupan tampilan: RLS dan izin per organisasi tidak berubah. Admin yang disetujui mendapat Dashboard dan Kasir; laporan dan keuangan gabungan tetap khusus Super Admin. Kasir di mode Gabungan membuat satu penjualan dan struk per organisasi, dan berganti organisasi mengosongkan keranjang.

## Struktur

```
apps/web          Aplikasi web (React + Vite + TypeScript + Tailwind)
apps/mobile       Aplikasi mobile publik (Expo); di luar pnpm workspace, instal dengan npm
packages/shared   Util uang, izin, navigasi, tipe
packages/backend-tests  Uji basis data (PGlite dan Postgres sungguhan)
supabase/         Konfigurasi, migrasi, seed, Edge Function (admin-user-management, public-api), uji pgTAP
docs/             Dokumen proyek
scripts/          Skrip bantu (Super Admin pertama, pemeriksaan rahasia di bundle)
.github/workflows CI (`ci.yml`) dan deploy backend manual (`deploy-backend.yml`)
```

## Dokumentasi

| Dokumen                                                                        | Isi                                          |
| ------------------------------------------------------------------------------ | -------------------------------------------- |
| [`docs/Wahidiyah-Store-PRD.md`](docs/Wahidiyah-Store-PRD.md)                   | Kebutuhan produk dan keputusan bisnis        |
| [`docs/UI_UX_SPECIFICATION.md`](docs/UI_UX_SPECIFICATION.md)                   | Desain antarmuka dan alur                    |
| [`docs/TECHNICAL_DESIGN.md`](docs/TECHNICAL_DESIGN.md)                         | Arsitektur dan keputusan teknis              |
| [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md)                           | Skema, RLS, dan hak akses                    |
| [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md)                       | RPC, fungsi publik, dan Edge Function        |
| [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md)                   | Rencana milestone                            |
| [`docs/INSTALLATION_GUIDE.md`](docs/INSTALLATION_GUIDE.md)                     | Instalasi dan variabel environment           |
| [`docs/DEPLOYMENT_GUIDE.md`](docs/DEPLOYMENT_GUIDE.md)                         | Deploy Supabase, Vercel, dan EAS             |
| [`docs/SECURITY_GUIDELINES.md`](docs/SECURITY_GUIDELINES.md)                   | Kontrol keamanan dan daftar periksa produksi |
| [`docs/TESTING_REPORT.md`](docs/TESTING_REPORT.md)                             | Apa yang sudah dan belum diuji               |
| [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md)                                     | Panduan pengguna per peran                   |
| [`docs/FITUR.md`](docs/FITUR.md)                                               | Materi per fitur: fungsi, izin, cara pakai   |
| [`docs/OFFLINE_FIRST_AUDIT_AND_PLAN.md`](docs/OFFLINE_FIRST_AUDIT_AND_PLAN.md) | Audit dan rencana mode offline               |
| [`CHANGELOG.md`](CHANGELOG.md)                                                 | Riwayat perubahan                            |

## Keamanan

- Jangan commit `.env*` berisi nilai asli. `.env.example` hanya memuat nama variabel.
- `SUPABASE_SERVICE_ROLE_KEY` hanya untuk Edge Function dan CI; tidak pernah di klien.
- Pendaftaran publik dimatikan (`supabase/config.toml`); akun dibuat oleh Super Admin.
- Data uang, stok, penjualan, kas, dan audit hanya dapat berubah lewat RPC dan bersifat append-only; klien tidak punya hak tulis langsung ke tabelnya. Produk, kategori, kategori pengeluaran, dan nama organisasi ditulis langsung tetapi dibatasi hak per kolom dan RLS (tanpa hak DELETE). Peran `anon` tidak punya hak tabel dan hanya dapat memanggil fungsi `public_*` yang mengembalikan angka agregat.
- CI menjalankan `scripts/check-no-secrets.mjs` pada bundle build.
- MFA TOTP, wajib MFA Super Admin, dan batas tidak aktif diatur di Pengaturan > Sesi dan Keamanan. Aktifkan TOTP di Supabase (Authentication > Multi-Factor) lebih dulu.
- Daftar periksa sebelum produksi (MFA, backup, rotasi kunci): [`docs/SECURITY_GUIDELINES.md`](docs/SECURITY_GUIDELINES.md).
