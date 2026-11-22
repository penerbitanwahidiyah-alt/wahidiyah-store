import { describe, expect, it } from 'vitest';
import { MAX_RECEIPT_BYTES, validateReceiptFile } from './receipt';

describe('validateReceiptFile', () => {
  it('menerima gambar dan PDF dalam batas ukuran', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) {
      expect(validateReceiptFile({ type, size: 1000 })).toBeNull();
    }
    expect(validateReceiptFile({ type: 'application/pdf', size: MAX_RECEIPT_BYTES })).toBeNull();
  });
  it('menolak tipe lain, kosong, dan terlalu besar', () => {
    expect(validateReceiptFile({ type: 'image/gif', size: 10 })).toMatch(/PDF/);
    expect(validateReceiptFile({ type: 'text/html', size: 10 })).not.toBeNull();
    expect(validateReceiptFile({ type: 'image/png', size: 0 })).toMatch(/kosong/);
    expect(validateReceiptFile({ type: 'image/png', size: MAX_RECEIPT_BYTES + 1 })).toMatch(/5 MB/);
  });
});
