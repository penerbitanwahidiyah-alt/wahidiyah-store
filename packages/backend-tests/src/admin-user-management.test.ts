import { describe, expect, it } from 'vitest';
import {
  FunctionError,
  assertManageableTarget,
  banDuration,
  buildAuditEntry,
  parseRequest,
} from '../../../supabase/functions/admin-user-management/logic';

const ID = '11111111-1111-4111-8111-111111111111';

describe('parseRequest', () => {
  it('create: menormalkan email dan memangkas nama', () => {
    expect(
      parseRequest({
        action: 'create',
        email: ' Budi@Example.TEST ',
        full_name: ' Budi ',
        password: 'kata-sandi-aman',
      }),
    ).toEqual({
      action: 'create',
      email: 'budi@example.test',
      full_name: 'Budi',
      password: 'kata-sandi-aman',
    });
  });

  it.each([
    [{ action: 'create', email: 'bukan-email', full_name: 'A', password: 'kata-sandi-aman' }],
    [{ action: 'create', email: 'a@b.test', full_name: '  ', password: 'kata-sandi-aman' }],
    [{ action: 'create', email: 'a@b.test', full_name: 'A', password: 'pendek' }],
    [{ action: 'create', email: 'a@b.test', full_name: 'A', password: 'x'.repeat(73) }],
    [{ action: 'set_active', user_id: 'bukan-uuid', is_active: true }],
    [{ action: 'set_active', user_id: ID, is_active: 'ya' }],
    [{ action: 'reset_password', user_id: ID }],
    [{ action: 'hapus', user_id: ID }],
    [null],
    ['teks'],
  ])('menolak masukan tidak valid: %j', (body) => {
    expect(() => parseRequest(body)).toThrow(FunctionError);
  });

  it('set_active dan reset_password valid', () => {
    expect(parseRequest({ action: 'set_active', user_id: ID, is_active: false })).toEqual({
      action: 'set_active',
      user_id: ID,
      is_active: false,
    });
    expect(
      parseRequest({ action: 'reset_password', user_id: ID, password: 'sandi-sementara-1' }).action,
    ).toBe('reset_password');
  });
});

describe('assertManageableTarget', () => {
  const caller = { id: 'caller' };
  it('menolak target tidak ada, diri sendiri, dan Super Admin', () => {
    expect(() => assertManageableTarget(caller, null)).toThrow(/NOT_FOUND/);
    expect(() => assertManageableTarget(caller, { id: 'caller', role: 'admin' })).toThrow(
      /FORBIDDEN/,
    );
    expect(() => assertManageableTarget(caller, { id: 'x', role: 'super_admin' })).toThrow(
      /FORBIDDEN/,
    );
  });
  it('menerima akun Admin lain', () => {
    expect(() => assertManageableTarget(caller, { id: 'x', role: 'admin' })).not.toThrow();
  });
});

describe('banDuration', () => {
  it('nonaktif = ban panjang, aktif = none', () => {
    expect(banDuration(false)).toBe('876000h');
    expect(banDuration(true)).toBe('none');
  });
});

describe('buildAuditEntry', () => {
  it('create: mencatat email, nama, peran tetapi tidak pernah kata sandi', () => {
    const req = parseRequest({
      action: 'create',
      email: 'a@b.test',
      full_name: 'A',
      password: 'rahasia-banget-1',
    });
    const entry = buildAuditEntry(req, 'caller', ID);
    expect(entry).toMatchObject({
      action: 'user.create',
      actor_id: 'caller',
      entity_id: ID,
      old_values: null,
    });
    expect(JSON.stringify(entry)).not.toContain('rahasia-banget-1');
  });

  it('set_active: nilai sebelum dan sesudah', () => {
    const entry = buildAuditEntry({ action: 'set_active', user_id: ID, is_active: false }, 'c', ID);
    expect(entry.old_values).toEqual({ is_active: true });
    expect(entry.new_values).toEqual({ is_active: false });
  });

  it('reset_password: hanya penanda, tanpa kata sandi', () => {
    const entry = buildAuditEntry(
      { action: 'reset_password', user_id: ID, password: 'sandi-sementara-1' },
      'c',
      ID,
    );
    expect(entry.new_values).toEqual({ password_reset: true });
    expect(JSON.stringify(entry)).not.toContain('sandi-sementara-1');
  });
});
