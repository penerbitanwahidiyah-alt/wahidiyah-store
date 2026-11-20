/**
 * Util uang tanpa floating point.
 * Nilai disimpan sebagai integer "sen" (minor unit): Rp150.000 = 15_000_000.
 * Sejalan dengan kolom numeric(14,2) di database; maksimum aman 999.999.999.999,99 (~1e14 sen).
 */

export type MinorUnits = number;

const MAX_MINOR = 99_999_999_999_999; // 999.999.999.999,99 dalam sen

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

function assertSafe(value: number): MinorUnits {
  if (!Number.isSafeInteger(value) || Math.abs(value) > MAX_MINOR) {
    throw new MoneyError('Nominal di luar rentang yang diizinkan');
  }
  return value;
}

/** Parse string desimal format API ("150000", "150000.5", "150000.50") ke sen. */
export function parseDecimalString(input: string): MinorUnits {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) throw new MoneyError(`Format nominal tidak valid: "${input}"`);
  const [, sign, whole = '0', fraction = ''] = match;
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return assertSafe(sign === '-' ? -minor : minor);
}

/** Ubah sen ke string desimal untuk dikirim ke RPC ("150000.00"). */
export function toDecimalString(minor: MinorUnits): string {
  assertSafe(minor);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  const whole = Math.trunc(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${fraction}`;
}

/** Ambil teks input pengguna (hanya digit rupiah utuh) dan ubah ke sen. Kosong menjadi 0. */
export function parseRupiahInput(text: string): MinorUnits {
  const digits = text.replace(/\D/g, '');
  if (digits === '') return 0;
  return assertSafe(Number(digits) * 100);
}

/** Format tampilan: "Rp150.000" (tanpa desimal bila bulat), "Rp150.000,50" bila ada sen. */
export function formatIDR(minor: MinorUnits): string {
  assertSafe(minor);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  const whole = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = abs % 100;
  const fraction = cents === 0 ? '' : `,${String(cents).padStart(2, '0')}`;
  return `${sign}Rp${whole}${fraction}`;
}

export function addMoney(...values: MinorUnits[]): MinorUnits {
  return assertSafe(values.reduce((sum, v) => sum + assertSafe(v), 0));
}

export function subtractMoney(a: MinorUnits, b: MinorUnits): MinorUnits {
  return assertSafe(assertSafe(a) - assertSafe(b));
}

/** Kuantitas × harga satuan (kuantitas integer positif). */
export function multiplyMoney(unitPrice: MinorUnits, quantity: number): MinorUnits {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new MoneyError('Kuantitas harus bilangan bulat tidak negatif');
  }
  return assertSafe(assertSafe(unitPrice) * quantity);
}
