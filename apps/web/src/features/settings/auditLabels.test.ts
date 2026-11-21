import { describe, expect, it } from 'vitest';
import { auditActionLabel, summarizeChange } from './auditLabels';

describe('auditLabels', () => {
  it('label dikenal dan fallback ke kode mentah', () => {
    expect(auditActionLabel('organization.update')).toBe('Organisasi diubah');
    expect(auditActionLabel('aksi.baru')).toBe('aksi.baru');
  });

  it('meringkas hanya kunci yang berubah', () => {
    expect(
      summarizeChange({ name: 'BTWP', is_active: true }, { name: 'BTWP Event', is_active: true }),
    ).toBe('name: BTWP → BTWP Event');
  });

  it('old null: menampilkan nilai baru; array digabung', () => {
    expect(
      summarizeChange(null, { access_level: 'manage', permissions: ['pos.sell', 'pos.void'] }),
    ).toBe('access_level: manage; permissions: pos.sell, pos.void');
  });

  it('pencabutan: new null menampilkan panah ke tanda hubung', () => {
    expect(summarizeChange({ access_level: 'view' }, null)).toBe('access_level: view → —');
  });

  it('memotong teks panjang', () => {
    const long = summarizeChange(null, { x: 'a'.repeat(300) }, 50);
    expect(long.length).toBe(50);
    expect(long.endsWith('…')).toBe(true);
  });
});
