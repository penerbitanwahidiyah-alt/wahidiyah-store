const WIB = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});

/** Waktu server (UTC, ISO 8601) ditampilkan dalam WIB (PLT-7). */
export function formatDateTimeWIB(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : WIB.format(date);
}
