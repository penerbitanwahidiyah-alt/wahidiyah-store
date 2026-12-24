import type { CSSProperties, ReactNode } from 'react';
import MagicBento from '../../components/ui/MagicBento';
import { cn } from '../../lib/cn';

/**
 * Border glow MagicBento untuk satu panel: tinggi mengikuti isi, tanpa efek klik.
 * `dark` dipakai di dasar gelap, dengan warna cahaya terbalik (putih).
 */
export function GlowPanel({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <MagicBento
      items={[{ id: 'panel', content: <div className="min-w-0 select-text">{children}</div> }]}
      columns={1}
      rowHeight={1}
      radius={12}
      theme={dark ? 'dark' : 'light'}
      glowColor={dark ? '#ffffff' : undefined}
      clickEffect={false}
      intro={false}
      className={cn('h-full rounded-xl', dark && 'sidebar-dark')}
      style={
        {
          '--mb-pad': '0px',
          '--mb-surface': 'var(--surface)',
          '--mb-edge': dark ? 'transparent' : 'var(--border)',
          '--mb-highlight': 'transparent',
          '--mb-ink': 'var(--text)',
        } as CSSProperties
      }
    />
  );
}
