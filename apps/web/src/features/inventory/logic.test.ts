import { describe, expect, it } from 'vitest';
import { computeAdjustment, wibRangeToIso } from './logic';

describe('computeAdjustment', () => {
  it('kosong: belum valid tanpa pesan error', () => {
    expect(computeAdjustment('stock_in', '  ', 5)).toEqual({ ok: false, empty: true });
  });

  it('tambah dan kurangi: pratinjau sebelum dan sesudah', () => {
    expect(computeAdjustment('stock_in', '10', 5)).toEqual({ ok: true, delta: 10, after: 15 });
    expect(computeAdjustment('stock_out', '5', 5)).toEqual({ ok: true, delta: -5, after: 0 });
  });

  it('pengurangan melebihi stok ditolak; sampai tepat nol diizinkan', () => {
    const res = computeAdjustment('stock_out', '6', 5);
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/negatif/) });
    expect(computeAdjustment('stock_out', '5', 5).ok).toBe(true);
  });

  it('penyesuaian bertanda; negatif melebihi stok ditolak', () => {
    expect(computeAdjustment('adjustment', '-3', 5)).toEqual({ ok: true, delta: -3, after: 2 });
    expect(computeAdjustment('adjustment', '4', 5)).toEqual({ ok: true, delta: 4, after: 9 });
    expect(computeAdjustment('adjustment', '-6', 5).ok).toBe(false);
  });

  it('stok negatif (hasil oversell) dapat dipulihkan dengan penambahan', () => {
    expect(computeAdjustment('stock_in', '1', -3)).toEqual({ ok: true, delta: 1, after: -2 });
    expect(computeAdjustment('stock_out', '1', -3).ok).toBe(false);
  });

  it.each([
    ['stock_in', '0'],
    ['stock_in', '-1'],
    ['stock_in', '1.5'],
    ['stock_in', 'abc'],
    ['adjustment', '0'],
    ['adjustment', '1e3'],
    ['stock_in', '1000001'],
  ] as const)('menolak masukan tidak sah: %s "%s"', (type, raw) => {
    const res = computeAdjustment(type, raw, 5);
    expect(res.ok).toBe(false);
    expect(res).toMatchObject({ empty: false, error: expect.any(String) });
  });

  it('menolak hasil yang melampaui batas integer', () => {
    expect(computeAdjustment('stock_in', '1000000', 2_147_000_000).ok).toBe(false);
  });
});

describe('wibRangeToIso', () => {
  it('menyusun batas [dari, sampai) dalam UTC dari tanggal WIB', () => {
    expect(wibRangeToIso('2026-11-20', '2026-11-20')).toEqual({
      fromIso: '2026-11-19T17:00:00.000Z',
      toIso: '2026-11-20T17:00:00.000Z',
    });
  });
  it('mengabaikan nilai kosong atau tidak valid', () => {
    expect(wibRangeToIso('', '')).toEqual({});
    expect(wibRangeToIso('20-11-2026', '2026-13-45')).toEqual({});
  });
});
