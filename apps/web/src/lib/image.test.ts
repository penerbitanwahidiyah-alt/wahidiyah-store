import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_BYTES, imageExtension, validateImageFile } from './image';

describe('validateImageFile', () => {
  it('menerima jpeg, png, webp dalam batas ukuran', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      expect(validateImageFile({ type, size: 1000 })).toBeNull();
    }
    expect(validateImageFile({ type: 'image/png', size: MAX_IMAGE_BYTES })).toBeNull();
  });
  it('menolak tipe lain, terlalu besar, dan kosong', () => {
    expect(validateImageFile({ type: 'image/gif', size: 1000 })).toMatch(/JPG, PNG, atau WebP/);
    expect(validateImageFile({ type: 'application/pdf', size: 1000 })).not.toBeNull();
    expect(validateImageFile({ type: 'image/png', size: MAX_IMAGE_BYTES + 1 })).toMatch(/2 MB/);
    expect(validateImageFile({ type: 'image/png', size: 0 })).toMatch(/kosong/);
  });
  it('ekstensi mengikuti tipe', () => {
    expect(imageExtension('image/jpeg')).toBe('jpg');
    expect(imageExtension('text/plain')).toBeNull();
  });
});
