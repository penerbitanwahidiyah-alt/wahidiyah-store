import { describe, expect, it } from 'vitest';
import { formatDateOnly, formatDateTimeWIB, todayWIB } from './format';

describe('formatDateTimeWIB', () => {
  it('mengonversi UTC ke WIB (+7)', () => {
    expect(formatDateTimeWIB('2026-11-20T08:30:00Z')).toMatch(/15[.:]30/);
  });
  it('mengembalikan teks asli bila tidak valid', () => {
    expect(formatDateTimeWIB('bukan-tanggal')).toBe('bukan-tanggal');
  });
});

describe('formatDateOnly dan todayWIB', () => {
  it('tanggal kalender tidak bergeser hari', () => {
    expect(formatDateOnly('2026-11-20')).toMatch(/20/);
    expect(formatDateOnly('2026-11-20')).toMatch(/2026/);
    expect(formatDateOnly('bukan')).toBe('bukan');
  });
  it('hari ini WIB: lewat tengah malam UTC+7 sudah hari berikutnya', () => {
    expect(todayWIB(Date.parse('2026-11-20T16:59:00Z'))).toBe('2026-11-20');
    expect(todayWIB(Date.parse('2026-11-20T17:01:00Z'))).toBe('2026-11-21');
  });
});
