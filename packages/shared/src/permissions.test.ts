import { describe, expect, it } from 'vitest';
import { PERMISSIONS, validateMemberPermissions } from './permissions';

describe('permissions', () => {
  it('memiliki sembilan izin sesuai PRD', () => {
    expect(PERMISSIONS).toHaveLength(9);
  });

  it('menolak izin tidak dikenal', () => {
    const res = validateMemberPermissions('manage', ['pos.sell', 'hack.all']);
    expect(res.ok).toBe(false);
  });

  it('menolak izin tulis pada akses view', () => {
    expect(validateMemberPermissions('view', ['pos.sell']).ok).toBe(false);
    expect(validateMemberPermissions('view', ['finance.record']).ok).toBe(false);
  });

  it('mengizinkan izin baca pada akses view', () => {
    expect(validateMemberPermissions('view', ['finance.view', 'report.view']).ok).toBe(true);
  });

  it('mengizinkan izin tulis pada akses manage', () => {
    expect(validateMemberPermissions('manage', ['pos.sell', 'pos.void']).ok).toBe(true);
  });
});
