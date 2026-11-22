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

const DATE_ONLY = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });

/** Tanggal kalender "YYYY-MM-DD" (tanpa zona waktu) ditampilkan apa adanya, tanpa bergeser hari. */
export function formatDateOnly(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? isoDate : DATE_ONLY.format(date);
}

/** Tanggal hari ini di WIB sebagai "YYYY-MM-DD". */
export function todayWIB(now: number = Date.now()): string {
  return new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
}
