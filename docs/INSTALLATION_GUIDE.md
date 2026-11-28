# Wahidiyah Store — Installation Guide

## Prasyarat

- Node.js 22 (`.nvmrc`) dan pnpm 9
- Untuk backend lokal penuh: Docker dan [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)
- Untuk mobile: akun Expo dan emulator Android/iOS atau perangkat fisik

## Web dan tes

```bash
pnpm install
cp .env.example .env.local      # isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY (anon saja)
pnpm dev                        # http://localhost:5173
pnpm test                       # shared + backend (PGlite dan Postgres sungguhan) + web
```

Uji basis data tidak membutuhkan Docker: `packages/backend-tests` memakai PGlite (Postgres WASM) dan `embedded-postgres` (Postgres sungguhan untuk uji konkurensi). Di mesin yang berjalan sebagai root harness membuat pengguna `postgres` otomatis.

## Backend lokal (opsional)

```bash
supabase start
supabase db reset               # menerapkan semua migrasi dari nol
```

## Backend jarak jauh

Lihat `DEPLOYMENT_GUIDE.md`.

## Mobile

```bash
cd apps/mobile
cp .env.example .env
npm install
npx expo install --fix
npx expo start
```

Aplikasi mobile berada di luar pnpm workspace dan belum pernah dijalankan (lihat `TESTING_REPORT.md`).

## Variabel environment

| Variabel | Tempat | Rahasia? |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Web | Tidak (anon publik) |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Mobile | Tidak (anon publik) |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Function, skrip Super Admin pertama | **Ya** |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` | CI deploy | **Ya** |
| `ALLOWED_ORIGIN` | Edge Function `admin-user-management` | Tidak |
| `EXPO_TOKEN` | CI build mobile | **Ya** |

## Pemecahan masalah

- `pnpm install` gagal karena versi: gunakan Node 22 dan pnpm 9.
- Tes konkurensi gagal memulai Postgres: pastikan port acak 50000–59999 bebas dan ruang disk cukup di `/tmp`.
- Layar web menampilkan "Aplikasi belum dikonfigurasi": isi `.env.local`.
