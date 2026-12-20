import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

export type SkeletonVariant = 'block' | 'text' | 'circle';

export interface SkeletonProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /**
   * `block` (bawaan): kotak berukuran bebas lewat `className`, mis. `h-28`.
   * `text`: satu baris teks (tinggi bawaan `h-4`).
   * `circle`: bulat dan persegi (avatar, ikon); atur ukurannya lewat `className`, mis. `h-10 w-10`.
   */
  variant?: SkeletonVariant;
  /** Hanya untuk `variant="text"`: jumlah baris. Baris terakhir dibuat lebih pendek. */
  lines?: number;
}

/**
 * Statis: aturan gerak UI/UX melarang animasi berulang (infinite), jadi skeleton hanya
 * muncul dengan fade-in sekali lewat token gerak global (`motion-fade-in`).
 */
const BASE = 'skeleton motion-fade-in bg-surface-2';

const SHAPE: Record<SkeletonVariant, string> = {
  block: 'rounded-md',
  text: 'h-4 rounded-sm',
  circle: 'rounded-full',
};

/** Penanda tempat konten yang sedang dimuat. Dekoratif, jadi disembunyikan dari pembaca layar. */
export function Skeleton({ variant = 'block', lines = 1, className, ...rest }: SkeletonProps) {
  if (variant === 'text' && lines > 1) {
    return (
      <div {...rest} aria-hidden="true" className={cn('flex flex-col gap-2', className)}>
        {Array.from({ length: lines }, (_, i) => (
          <div key={i} className={cn(BASE, SHAPE.text, i === lines - 1 && 'w-2/3')} />
        ))}
      </div>
    );
  }
  return <div {...rest} aria-hidden="true" className={cn(BASE, SHAPE[variant], className)} />;
}
