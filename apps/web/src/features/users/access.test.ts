import { describe, expect, it } from 'vitest';
import { buildAccessCalls, changeLevel, togglePermission } from './access';
import type { OrgEdit } from './access';

describe('access editor', () => {
  it('turun ke view membuang izin tulis dan mempertahankan izin baca', () => {
    const edit: OrgEdit = {
      level: 'manage',
      permissions: ['pos.sell', 'finance.view', 'report.view'],
    };
    expect(changeLevel(edit, 'view')).toEqual({
      level: 'view',
      permissions: ['finance.view', 'report.view'],
    });
  });

  it('none mengosongkan izin', () => {
    expect(changeLevel({ level: 'manage', permissions: ['pos.sell'] }, 'none')).toEqual({
      level: 'none',
      permissions: [],
    });
  });

  it('izin tulis tidak dapat dicentang pada akses view', () => {
    const edit: OrgEdit = { level: 'view', permissions: [] };
    expect(togglePermission(edit, 'pos.sell')).toBe(edit);
    expect(togglePermission(edit, 'report.view').permissions).toEqual(['report.view']);
  });

  it('toggle menjaga urutan baku dan dapat mencabut', () => {
    let edit: OrgEdit = { level: 'manage', permissions: [] };
    edit = togglePermission(edit, 'report.view');
    edit = togglePermission(edit, 'pos.sell');
    expect(edit.permissions).toEqual(['pos.sell', 'report.view']);
    edit = togglePermission(edit, 'pos.sell');
    expect(edit.permissions).toEqual(['report.view']);
  });

  it('buildAccessCalls hanya memuat perubahan dan mengubah none menjadi pencabutan', () => {
    const original = {
      a: { level: 'manage', permissions: ['pos.sell'] } as OrgEdit,
      b: { level: 'view', permissions: ['report.view'] } as OrgEdit,
    };
    const edits = {
      a: { level: 'none', permissions: [] } as OrgEdit,
      b: { level: 'view', permissions: ['report.view'] } as OrgEdit,
    };
    const res = buildAccessCalls(edits, original);
    expect(res).toEqual({
      ok: true,
      calls: [{ organizationId: 'a', accessLevel: null, permissions: [] }],
    });
  });

  it('buildAccessCalls menolak kombinasi tidak sah', () => {
    const res = buildAccessCalls(
      { a: { level: 'view', permissions: ['pos.sell'] } },
      { a: { level: 'none', permissions: [] } },
    );
    expect(res.ok).toBe(false);
  });
});
