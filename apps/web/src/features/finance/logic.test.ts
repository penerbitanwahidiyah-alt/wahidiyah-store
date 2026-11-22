import { describe, expect, it } from 'vitest';
import type { FundBalance } from '../../services/finance';
import { allocationState, autoSplit, fundBalanceMinor, spendableFunds } from './logic';

const fund = (
  id: string,
  type: FundBalance['source_type'],
  balance: number | null,
  active = true,
  org: string | null = 'o',
): FundBalance => ({
  fund_source_id: id,
  organization_id: org,
  source_type: type,
  name: id,
  is_active: active,
  balance,
});
const funds = [
  fund('modal', 'initial_capital', 1_000_000),
  fund('jual', 'sales_proceeds', 300_000),
  fund('bersama', 'initial_capital', 500_000, true, null),
  fund('selisih', 'cash_variance', 0),
  fund('mati', 'other_income', 9_999, false),
];
const rp = (n: number) => n * 100; // rupiah -> sen

describe('spendableFunds', () => {
  it('membuang selisih kas dan sumber dana nonaktif', () => {
    expect(spendableFunds(funds).map((f) => f.fund_source_id)).toEqual([
      'modal',
      'jual',
      'bersama',
    ]);
  });
});

describe('fundBalanceMinor', () => {
  it('null (tidak berhak) dihitung nol; angka JSON diubah ke sen', () => {
    expect(fundBalanceMinor({ balance: null })).toBe(0);
    expect(fundBalanceMinor({ balance: 7500.5 })).toBe(750_050);
  });
});

describe('allocationState', () => {
  it('skenario PRD: Rp150.000 = Rp50.000 modal + Rp100.000 hasil penjualan -> bisa disimpan', () => {
    const s = allocationState(
      rp(150_000),
      [
        { fundId: 'modal', amount: rp(50_000) },
        { fundId: 'jual', amount: rp(100_000) },
      ],
      funds,
    );
    expect(s).toMatchObject({ allocated: rp(150_000), remaining: 0, canSubmit: true });
    expect(s.rowErrors).toEqual([undefined, undefined]);
  });

  it('sisa belum teralokasi positif atau negatif menonaktifkan simpan', () => {
    expect(
      allocationState(rp(150_000), [{ fundId: 'modal', amount: rp(50_000) }], funds),
    ).toMatchObject({ remaining: rp(100_000), canSubmit: false });
    expect(
      allocationState(rp(10_000), [{ fundId: 'modal', amount: rp(20_000) }], funds),
    ).toMatchObject({ remaining: -rp(10_000), canSubmit: false });
  });

  it('melebihi saldo, ganda, kosong, nol ditandai per baris', () => {
    const s = allocationState(
      rp(400_000),
      [
        { fundId: 'jual', amount: rp(400_000) }, // saldo 300rb
        { fundId: '', amount: 0 },
        { fundId: 'jual', amount: 0 }, // ganda
      ],
      funds,
    );
    expect(s.rowErrors).toEqual([
      'Melebihi saldo.',
      'Pilih sumber dana.',
      'Sumber dana dipakai dua kali.',
    ]);
    expect(s.canSubmit).toBe(false);
  });

  it('tepat sebesar saldo diizinkan', () => {
    expect(
      allocationState(rp(300_000), [{ fundId: 'jual', amount: rp(300_000) }], funds).canSubmit,
    ).toBe(true);
  });

  it('total nol atau tanpa baris tidak dapat disimpan', () => {
    expect(allocationState(0, [], funds).canSubmit).toBe(false);
    expect(allocationState(rp(1000), [], funds).canSubmit).toBe(false);
  });
});

describe('autoSplit', () => {
  it('mengisi berurutan sesuai saldo sampai terpenuhi', () => {
    expect(autoSplit(rp(1_200_000), spendableFunds(funds))).toEqual([
      { fundId: 'modal', amount: rp(1_000_000) },
      { fundId: 'jual', amount: rp(200_000) },
    ]);
  });
  it('satu sumber cukup: satu baris', () => {
    expect(autoSplit(rp(50_000), spendableFunds(funds))).toEqual([
      { fundId: 'modal', amount: rp(50_000) },
    ]);
  });
  it('total saldo tidak cukup: null', () => {
    expect(autoSplit(rp(5_000_000), spendableFunds(funds))).toBeNull();
  });
  it('melewati batas baris: null; total nol: kosong', () => {
    const many = Array.from({ length: 12 }, (_, i) => fund(`f${i}`, 'initial_capital', 1000));
    expect(autoSplit(rp(12_000), many, 10)).toBeNull();
    expect(autoSplit(0, funds)).toEqual([]);
  });
  it('hasil bagi otomatis selalu lolos allocationState', () => {
    const rows = autoSplit(rp(1_300_000), spendableFunds(funds))!;
    expect(allocationState(rp(1_300_000), rows, funds).canSubmit).toBe(true);
  });
});
