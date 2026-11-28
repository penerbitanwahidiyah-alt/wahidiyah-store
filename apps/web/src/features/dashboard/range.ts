import { todayWIB } from '../../lib/format';

export type RangeKind = 'today' | '7d' | '30d' | 'all';
export const RANGE_LABELS: Record<RangeKind, string> = {
  today: 'Hari ini',
  '7d': '7 hari terakhir',
  '30d': '30 hari terakhir',
  all: 'Semua',
};

const DAY = 86_400_000;
const startOfWibDay = (date: string) => new Date(`${date}T00:00:00+07:00`).getTime();

/** Rentang [dari, sampai) dalam ISO UTC untuk hari kalender WIB. */
export function rangeFor(
  kind: RangeKind,
  now: number = Date.now(),
): { fromIso: string; toIso: string } {
  const today = startOfWibDay(todayWIB(now));
  const to = new Date(today + DAY).toISOString();
  if (kind === 'all')
    return { fromIso: '2000-01-01T00:00:00.000Z', toIso: '2100-01-01T00:00:00.000Z' };
  const days = kind === 'today' ? 0 : kind === '7d' ? 6 : 29;
  return { fromIso: new Date(today - days * DAY).toISOString(), toIso: to };
}
