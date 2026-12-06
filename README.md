# Wahidiyah Store

Sistem Event POS, inventori, keuangan, dan monitoring penjualan untuk **BTWP** dan **BUWP**.

- **Web** (`apps/web`): kasir, produk, stok, keuangan, laporan, manajemen pengguna.
- **Mobile** (`apps/mobile`, Milestone 10): monitoring publik read-only tanpa login.
- **Backend**: Supabase (PostgreSQL, Auth, RLS, RPC) di `supabase/`.
- **Paket bersama** (`packages/shared`): util uang tanpa floating point, daftar izin, tipe.

Dokumen perancangan ada di [`docs/`](docs): PRD, UI/UX, Technical Design, Database Schema, API, dan Implementation Plan.

## Status

Milestone 1 (fondasi), 2 (autentikasi dan izin), 3 (organisasi dan audit log), 4 (produk dan kategori), 5 (inventori), 7 (keuangan), dan 6 (POS) selesai dan teruji. Milestone 8 sampai 10 teruji di sisi basis data dan web (605 tes). **Belum terbukti:** aplikasi mobile, gerbang `public-api`, CSP, deploy, dan uji di Supabase serta perangkat nyata. Baca `docs/TESTING_REPORT.md` sebelum memakai. Lihat `docs/IMPLEMENTATION_PLAN.md`.

### Menyiapkan backend (Milestone 2)

1. Buat proyek Supabase (staging), lalu terapkan migrasi: `supabase link --project-ref <ref>` dan `supabase db push`.
2. Deploy Edge Function: `supabase functions deploy admin-user-management` dan set rahasia
   `ALLOWED_ORIGIN` (URL web). `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` disediakan platform.
3. Buat Super Admin pertama (nilai dari environment, bukan argumen): lihat komentar di `scripts/create-super-admin.mjs`.
4. Isi `.env.local` web dengan `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` (kunci anon, bukan service_role).

Uji basis data berjalan tanpa Docker di `packages/backend-tests`:

- **PGlite** (Postgres WASM): uji RLS, constraint, RPC, dan uji properti.
- **embedded-postgres** (Postgres sungguhan, banyak koneksi): `src/concurrency.test.ts` membuktikan kunci baris pada stok, sumber dana, pembalikan, dan sesi kas. Di mesin yang memakai root, harness membuat pengguna `postgres` otomatis.

Semua berjalan lewat `pnpm test` dan di CI.

## Prasyarat

- Node.js 22 (`.nvmrc`) dan pnpm 9 (`corepack enable` atau `npm i -g pnpm@9`)
- Untuk backend lokal: Docker dan [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)

## Menjalankan lokal

```bash
pnpm install
cp .env.example .env.local        # isi nilai Supabase bila sudah ada (mulai Milestone 2)
pnpm dev                          # web di http://localhost:5173
```

Perintah lain:

| Perintah                            | Fungsi                                |
| ----------------------------------- | ------------------------------------- |
| `pnpm typecheck`                    | Pengecekan tipe seluruh workspace     |
| `pnpm lint`                         | ESLint                                |
| `pnpm format` / `pnpm format:check` | Prettier                              |
| `pnpm test`                         | Uji unit (Vitest)                     |
| `pnpm build`                        | Build web ke `apps/web/dist`          |
| `supabase start`                    | Basis data lokal (membutuhkan Docker) |
| `supabase db reset`                 | Terapkan semua migrasi dari nol       |
| `supabase test db`                  | Jalankan uji pgTAP                    |

## Struktur

```
apps/web          Aplikasi web (React + Vite + TypeScript + Tailwind)
packages/shared   Util uang, izin, tipe (dipakai web dan mobile)
supabase/         Konfigurasi, migrasi, fungsi Edge, uji pgTAP
docs/             Dokumen proyek
scripts/          Skrip bantu (mis. pemeriksaan rahasia di bundle)
```

## Keamanan

- Jangan commit `.env*` berisi nilai asli. `.env.example` hanya memuat nama variabel.
- `SUPABASE_SERVICE_ROLE_KEY` hanya untuk Edge Function dan CI; tidak pernah di klien.
- Pendaftaran publik dimatikan (`supabase/config.toml`); akun dibuat oleh Super Admin.
- CI menjalankan `scripts/check-no-secrets.mjs` pada bundle build.
