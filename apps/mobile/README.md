# Wahidiyah Store Mobile (publik, read-only)

Aplikasi Expo (React Native + TypeScript) tanpa login yang menampilkan ringkasan angka agregat dari fungsi `public_*` di Supabase.

## Menjalankan

```bash
cd apps/mobile
cp .env.example .env            # isi EXPO_PUBLIC_SUPABASE_URL dan EXPO_PUBLIC_SUPABASE_ANON_KEY (kunci anon saja)
npm install
npx expo install --fix          # menyelaraskan versi paket dengan versi Expo yang terpasang
npx expo start
```

## Catatan penting

- **Belum pernah dijalankan.** Kode ini ditulis tanpa emulator atau perangkat. Uji di Android dan iOS nyata sebelum rilis (lihat `docs/TESTING_REPORT.md`).
- Versi paket di `package.json` memakai `*` agar `npx expo install --fix` memilih versi yang cocok; kunci versi setelah berhasil dijalankan.
- Aplikasi ini **tidak** bagian dari pnpm workspace (agar CI web tidak bergantung pada paket React Native).
- Identitas aplikasi (`bundleIdentifier`, `package`) di `app.config.ts` masih placeholder.
