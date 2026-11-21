import { describe, expect, it } from 'vitest';
import { priceToMinor } from './price';

describe('priceToMinor', () => {
  it('angka JSON dari numeric(14,2)', () => {
    expect(priceToMinor(7500.5)).toBe(750_050);
    expect(priceToMinor(8000)).toBe(800_000);
    expect(priceToMinor(0.07)).toBe(7);
  });
  it('string desimal', () => {
    expect(priceToMinor('19.99')).toBe(1999);
  });
});
