import type { ExpoConfig } from 'expo/config';

// Identitas aplikasi masih PLACEHOLDER: ganti sebelum build rilis (lihat docs/DEPLOYMENT_GUIDE.md).
const config: ExpoConfig = {
  name: 'Wahidiyah Store',
  slug: 'wahidiyah-store',
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  ios: { bundleIdentifier: 'com.example.wahidiyahstore', supportsTablet: true },
  android: { package: 'com.example.wahidiyahstore' },
  // Hanya URL dan kunci anon (publik by design). Tidak ada rahasia di bundle.
  extra: {
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  },
};
export default config;
