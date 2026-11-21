import { describe, expect, it } from 'vitest';
import { formatDateTimeWIB } from './format';

describe('formatDateTimeWIB', () => {
  it('mengonversi UTC ke WIB (+7)', () => {
    expect(formatDateTimeWIB('2026-11-20T08:30:00Z')).toMatch(/15[.:]30/);
  });
  it('mengembalikan teks asli bila tidak valid', () => {
    expect(formatDateTimeWIB('bukan-tanggal')).toBe('bukan-tanggal');
  });
});
