import { describe, expect, it } from 'vitest';
import {
  MoneyError,
  addMoney,
  formatIDR,
  multiplyMoney,
  parseDecimalString,
  parseRupiahInput,
  subtractMoney,
  toDecimalString,
} from './money';

describe('money', () => {
  it('mengurai string desimal API ke sen', () => {
    expect(parseDecimalString('150000')).toBe(15_000_000);
    expect(parseDecimalString('150000.5')).toBe(15_000_050);
    expect(parseDecimalString('150000.50')).toBe(15_000_050);
    expect(parseDecimalString('0.07')).toBe(7);
  });

  it('menolak format tidak valid', () => {
    expect(() => parseDecimalString('1,5')).toThrow(MoneyError);
    expect(() => parseDecimalString('abc')).toThrow(MoneyError);
    expect(() => parseDecimalString('1.234')).toThrow(MoneyError);
    expect(() => parseDecimalString('')).toThrow(MoneyError);
  });

  it('mengubah sen ke string desimal', () => {
    expect(toDecimalString(15_000_000)).toBe('150000.00');
    expect(toDecimalString(7)).toBe('0.07');
    expect(toDecimalString(-250)).toBe('-2.50');
  });

  it('memformat rupiah tampilan', () => {
    expect(formatIDR(15_000_000)).toBe('Rp150.000');
    expect(formatIDR(0)).toBe('Rp0');
    expect(formatIDR(100_000_000)).toBe('Rp1.000.000');
    expect(formatIDR(15_000_050)).toBe('Rp150.000,50');
    expect(formatIDR(-5_000_000)).toBe('-Rp50.000');
  });

  it('mengurai input pengguna hanya digit', () => {
    expect(parseRupiahInput('Rp 150.000')).toBe(15_000_000);
    expect(parseRupiahInput('')).toBe(0);
  });

  it('tidak memiliki galat floating point', () => {
    // 0,1 + 0,2 harus tepat 0,30
    expect(addMoney(parseDecimalString('0.10'), parseDecimalString('0.20'))).toBe(30);
    expect(multiplyMoney(parseDecimalString('19.99'), 3)).toBe(5997);
  });

  it('alokasi pengeluaran contoh PRD berjumlah tepat', () => {
    const total = parseDecimalString('150000');
    const alokasi = addMoney(parseDecimalString('50000'), parseDecimalString('100000'));
    expect(alokasi).toBe(total);
    expect(subtractMoney(total, alokasi)).toBe(0);
  });

  it('menolak nominal di luar rentang', () => {
    expect(() => parseDecimalString('1000000000000.00')).toThrow(MoneyError);
    expect(() => multiplyMoney(10, -1)).toThrow(MoneyError);
    expect(() => multiplyMoney(10, 1.5)).toThrow(MoneyError);
  });
});
