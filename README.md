# Wahidiyah Store

Sistem Event POS, inventori, keuangan, dan monitoring penjualan untuk **BTWP** dan **BUWP**.

- **Web** (`apps/web`): kasir, produk, stok, keuangan, laporan, manajemen pengguna.
- **Mobile** (`apps/mobile`, Milestone 10): monitoring publik read-only tanpa login.
- **Backend**: Supabase (PostgreSQL, Auth, RLS, RPC) di `supabase/`.
- **Paket bersama** (`packages/shared`): util uang tanpa floating point, daftar izin, tipe.

Dokumen perancangan ada di [`docs/`](docs): PRD, UI/UX, Technical Design, Database Schema, API, dan Implementation Plan.

## Status

Milestone 1 (fondasi proyek) selesai. Berikutnya Milestone 2 (autentikasi dan izin). Lihat `docs/IMPLEMENTATION_PLAN.md`.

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
