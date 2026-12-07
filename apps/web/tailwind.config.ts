import type { Config } from 'tailwindcss';

/**
 * Token desain dari UI_UX_SPECIFICATION Langkah 4.
 * Nilai warna ada di CSS variables (src/styles/index.css) agar mudah disesuaikan
 * saat gambar referensi diterima, tanpa mengubah komponen.
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        surface: { DEFAULT: 'var(--surface)', 2: 'var(--surface-2)' },
        border: { DEFAULT: 'var(--border)', strong: 'var(--border-strong)' },
        ink: { DEFAULT: 'var(--text)', muted: 'var(--text-muted)' },
        primary: { DEFAULT: 'var(--primary)', fg: 'var(--primary-fg)' },
        success: { DEFAULT: 'var(--success)', soft: 'var(--success-soft)' },
        danger: { DEFAULT: 'var(--danger)', soft: 'var(--danger-soft)' },
        warning: { DEFAULT: 'var(--warning)', soft: 'var(--warning-soft)' },
        info: { DEFAULT: 'var(--info)', soft: 'var(--info-soft)' },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      fontSize: {
        display: ['2rem', { lineHeight: '2.5rem', fontWeight: '600' }],
        h1: ['1.5rem', { lineHeight: '2rem', fontWeight: '600' }],
        h2: ['1.25rem', { lineHeight: '1.75rem', fontWeight: '600' }],
        h3: ['1rem', { lineHeight: '1.5rem', fontWeight: '600' }],
        body: ['0.875rem', { lineHeight: '1.25rem' }],
        'body-lg': ['1rem', { lineHeight: '1.5rem' }],
        caption: ['0.75rem', { lineHeight: '1rem', fontWeight: '500' }],
        'pos-price': ['1.25rem', { lineHeight: '1.75rem', fontWeight: '600' }],
        'pos-total': ['1.75rem', { lineHeight: '2.25rem', fontWeight: '700' }],
      },
      borderRadius: {
        sm: '8px',
        md: '12px',
        lg: '16px',
        xl: '24px',
      },
      // Gerak: UI_UX_SPECIFICATION (120 sampai 200 ms, easing lembut, hanya umpan balik).
      transitionDuration: {
        fast: 'var(--motion-fast)',
        base: 'var(--motion-base)',
        slow: 'var(--motion-slow)',
      },
      transitionTimingFunction: { soft: 'var(--ease-soft)' },
      boxShadow: {
        sm: '0 1px 2px rgba(10,10,11,.06)',
        md: '0 4px 16px rgba(10,10,11,.08)',
        lg: '0 12px 32px rgba(10,10,11,.12)',
      },
    },
  },
  plugins: [],
} satisfies Config;
