import { describe, expect, it } from 'vitest';
import { rangeFor } from './range';

const NOW = Date.parse('2026-11-20T08:30:00Z'); // 15.30 WIB

describe('rangeFor', () => {
  it('hari ini = hari kalender WIB (UTC+7), batas atas eksklusif', () => {
    expect(rangeFor('today', NOW)).toEqual({
      fromIso: '2026-11-19T17:00:00.000Z',
      toIso: '2026-11-20T17:00:00.000Z',
    });
  });
  it('7 hari dan 30 hari terakhir mencakup hari ini', () => {
    expect(rangeFor('7d', NOW).fromIso).toBe('2026-11-13T17:00:00.000Z');
    expect(rangeFor('30d', NOW).fromIso).toBe('2026-10-21T17:00:00.000Z');
  });
  it('lewat tengah malam WIB sudah hari berikutnya', () => {
    const late = Date.parse('2026-11-20T17:30:00Z'); // 00.30 WIB 21 Nov
    expect(rangeFor('today', late).fromIso).toBe('2026-11-20T17:00:00.000Z');
  });
  it('semua: rentang sangat lebar', () => {
    expect(rangeFor('all', NOW).fromIso < '2001').toBe(true);
  });
});
