import { formatIDR } from '@wahidiyah/shared';

/** Hasil perbandingan uang fisik dan saldo sistem untuk tampilan (ikon + teks, bukan hanya warna). */
export function differenceLabel(diffMinor: number): {
  text: string;
  tone: 'success' | 'warning' | 'danger';
} {
  if (diffMinor === 0) return { text: 'Cocok', tone: 'success' };
  return diffMinor > 0
    ? { text: `Lebih ${formatIDR(diffMinor)}`, tone: 'warning' }
    : { text: `Kurang ${formatIDR(-diffMinor)}`, tone: 'danger' };
}
