/** Salinan kecil format rupiah (aplikasi mobile berdiri sendiri, tidak memakai paket workspace). Nilai dalam rupiah. */
export function formatIDR(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const whole = Math.trunc(abs)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = Math.round((abs - Math.trunc(abs)) * 100);
  return `${sign}Rp${whole}${cents === 0 ? '' : `,${String(cents).padStart(2, '0')}`}`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).format(d);
}
