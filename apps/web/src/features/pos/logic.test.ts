import { describe, expect, it } from 'vitest';
import {
  addToCart,
  allocateReceived,
  cartSignature,
  cartTotal,
  changeFor,
  groupByOrg,
  nextKey,
  quickAmounts,
  receiptText,
  setQty,
  shortfallLines,
} from './logic';
import type { CartLine } from './logic';

const kopi = {
  productId: 'k',
  orgId: 'org-a',
  orgCode: 'BTWP',
  name: 'Kopi',
  price: 750_050,
  stock: 10,
};
const teh = {
  productId: 't',
  orgId: 'org-a',
  orgCode: 'BTWP',
  name: 'Teh',
  price: 500_000,
  stock: 1,
};
const kopiB = {
  productId: 'kb',
  orgId: 'org-b',
  orgCode: 'BUWP',
  name: 'Kopi BUWP',
  price: 500_000,
  stock: 5,
};

describe('keranjang', () => {
  it('menambah produk baru dan menaikkan kuantitas produk yang sama', () => {
    let c: CartLine[] = addToCart([], kopi);
    c = addToCart(c, kopi);
    c = addToCart(c, teh);
    expect(c.map((l) => [l.productId, l.qty])).toEqual([
      ['k', 2],
      ['t', 1],
    ]);
  });
  it('total dalam sen tanpa galat floating point', () => {
    const c = setQty(addToCart(addToCart([], kopi), teh), 'k', 2);
    expect(cartTotal(c)).toBe(2 * 750_050 + 500_000);
  });
  it('kuantitas nol atau negatif menghapus baris; batas 9999; pecahan dibulatkan ke bawah', () => {
    const c = addToCart(addToCart([], kopi), teh);
    expect(setQty(c, 'k', 0).map((l) => l.productId)).toEqual(['t']);
    expect(setQty(c, 'k', -3).map((l) => l.productId)).toEqual(['t']);
    expect(setQty(c, 'k', 50_000)[0]?.qty).toBe(9999);
    expect(setQty(c, 'k', 2.9)[0]?.qty).toBe(2);
    expect(setQty(c, 'k', Number.NaN).map((l) => l.productId)).toEqual(['t']);
  });
  it('baris melebihi stok terdeteksi', () => {
    const c = setQty(addToCart(addToCart([], kopi), teh), 't', 2);
    expect(shortfallLines(c).map((l) => l.productId)).toEqual(['t']);
  });
});

describe('pembayaran', () => {
  it('kembalian dan tombol cepat (uang pas dahulu, tanpa duplikat, maksimal empat)', () => {
    expect(changeFor(2_000_100, 5_000_000)).toBe(2_999_900);
    expect(quickAmounts(2_000_100)).toEqual([2_000_100, 2_500_000, 3_000_000, 4_000_000]);
    expect(quickAmounts(500_000)).toEqual([500_000, 1_000_000, 2_000_000, 5_000_000]);
    expect(quickAmounts(5_000_000)[0]).toBe(5_000_000);
    expect(quickAmounts(0)).toEqual([]);
    expect(new Set(quickAmounts(1_000_000)).size).toBe(quickAmounts(1_000_000).length);
  });
});

describe('kunci idempotency per isi keranjang', () => {
  let n = 0;
  const gen = () => `key-${++n}`;
  it('isi sama: kunci dipertahankan (coba ulang aman); isi berubah: kunci baru', () => {
    const c1 = addToCart([], kopi);
    const s1 = cartSignature(c1, '');
    const a = nextKey(null, s1, gen);
    expect(nextKey(a, s1, gen)).toBe(a);
    const s2 = cartSignature(addToCart(c1, kopi), '');
    expect(nextKey(a, s2, gen).key).not.toBe(a.key);
  });
  it('tanda tangan tidak bergantung urutan baris dan memasukkan alasan oversell', () => {
    const ab = addToCart(addToCart([], kopi), teh);
    const ba = addToCart(addToCart([], teh), kopi);
    expect(cartSignature(ab, '')).toBe(cartSignature(ba, ''));
    expect(cartSignature(ab, 'alasan')).not.toBe(cartSignature(ab, ''));
  });
});

describe('receiptText', () => {
  it('memuat nomor, item, total, tunai, kembali; penanda dibatalkan', () => {
    const text = receiptText({
      orgName: 'BTWP',
      receiptNo: 'BTWP-00001',
      createdAt: '20 Nov 2026 15.30',
      cashier: 'Budi',
      items: [{ name: 'Kopi', qty: 2, unitPrice: 750_050, subtotal: 1_500_100 }],
      total: 1_500_100,
      received: 2_000_000,
      change: 499_900,
      voided: true,
    });
    expect(text).toContain('BTWP-00001');
    expect(text).toContain('Kopi  2 x Rp7.500,50 = Rp15.001');
    expect(text).toContain('Kembali: Rp4.999');
    expect(text).toContain('DIBATALKAN');
  });
});

describe('keranjang lintas organisasi (mode Gabungan)', () => {
  it('dikelompokkan per organisasi, urut kode, dengan subtotal masing-masing', () => {
    let c: CartLine[] = addToCart([], kopiB);
    c = addToCart(c, kopi);
    c = addToCart(c, kopi);
    c = addToCart(c, teh);
    const g = groupByOrg(c);
    expect(g.map((x) => x.orgCode)).toEqual(['BTWP', 'BUWP']);
    expect(g[0]!.lines.map((l) => l.productId)).toEqual(['k', 't']);
    expect(g[0]!.total).toBe(2 * 750_050 + 500_000);
    expect(g[1]!.total).toBe(500_000);
    expect(g.reduce((s, x) => s + x.total, 0)).toBe(cartTotal(c));
  });
  it('satu organisasi menghasilkan satu kelompok; keranjang kosong tanpa kelompok', () => {
    expect(groupByOrg(addToCart([], kopi))).toHaveLength(1);
    expect(groupByOrg([])).toEqual([]);
  });
});

describe('allocateReceived', () => {
  it('tiap organisasi menerima subtotalnya; sisa (kembalian) pada organisasi terakhir; jumlah = uang diterima', () => {
    expect(allocateReceived([1_500_100, 500_000], 5_000_000)).toEqual([1_500_100, 3_499_900]);
    const r = allocateReceived([300, 200, 100], 1000)!;
    expect(r).toEqual([300, 200, 500]);
    expect(r.reduce((s, x) => s + x, 0)).toBe(1000);
  });
  it('uang pas dan satu organisasi', () => {
    expect(allocateReceived([500_000, 700_000], 1_200_000)).toEqual([500_000, 700_000]);
    expect(allocateReceived([750_050], 1_000_000)).toEqual([1_000_000]);
  });
  it('uang kurang, bukan bilangan bulat, atau tanpa organisasi: null', () => {
    expect(allocateReceived([500_000, 700_000], 1_199_999)).toBeNull();
    expect(allocateReceived([500_000], 500_000.5)).toBeNull();
    expect(allocateReceived([], 1000)).toBeNull();
  });
});
