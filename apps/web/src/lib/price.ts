import { parseDecimalString } from '@wahidiyah/shared';
import type { MinorUnits } from '@wahidiyah/shared';

/** PostgREST mengirim numeric(14,2) sebagai angka JSON; ubah ke sen tanpa galat floating point. */
export function priceToMinor(value: number | string): MinorUnits {
  return parseDecimalString(typeof value === 'number' ? value.toFixed(2) : value);
}
