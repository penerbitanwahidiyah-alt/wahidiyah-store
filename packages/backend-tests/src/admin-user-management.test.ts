import { describe, expect, it } from 'vitest';
import {
  DEV_ORIGIN,
  FunctionError,
  assertManageableTarget,
  banDuration,
  buildAuditEntry,
  buildAuthDiagnostic,
  corsHeaders,
  isUniqueViolation,
  parseAllowedOrigins,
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

  it('create: gender opsional, hanya male atau female', () => {
    const base = {
      action: 'create',
      email: 'a@b.test',
      full_name: 'A',
      password: 'kata-sandi-aman',
    };
    for (const gender of ['male', 'female']) {
      expect(parseRequest({ ...base, gender })).toMatchObject({ gender });
    }
    expect(parseRequest({ ...base, gender: null })).not.toHaveProperty('gender');
    for (const gender of ['', 'lainnya', 'Male', 1]) {
      expect(() => parseRequest({ ...base, gender })).toThrow(FunctionError);
    }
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

describe('parseAllowedOrigins', () => {
  it('selalu menyertakan http://localhost:5173 walau environment kosong atau tidak diset', () => {
    expect([...parseAllowedOrigins(undefined)]).toEqual([DEV_ORIGIN]);
    expect([...parseAllowedOrigins('')]).toEqual([DEV_ORIGIN]);
    expect(DEV_ORIGIN).toBe('http://localhost:5173');
  });
  it('membaca daftar dipisah koma; spasi, entri kosong, dan garis miring akhir dibuang; tanpa duplikat', () => {
    const set = parseAllowedOrigins(
      ' https://app.example.test/ , ,https://admin.example.test,http://localhost:5173 ',
    );
    expect([...set].sort()).toEqual([
      'http://localhost:5173',
      'https://admin.example.test',
      'https://app.example.test',
    ]);
  });
  it('satu origin tunggal (kompatibel dengan konfigurasi lama)', () => {
    expect(
      parseAllowedOrigins('https://store.example.test').has('https://store.example.test'),
    ).toBe(true);
  });
});

describe('corsHeaders', () => {
  const allowed = parseAllowedOrigins('https://app.example.test');
  it('origin diizinkan: Allow-Origin dipantulkan, x-client-info diizinkan, Vary: Origin', () => {
    for (const origin of ['http://localhost:5173', 'https://app.example.test']) {
      const h = corsHeaders(origin, allowed);
      expect(h['Access-Control-Allow-Origin']).toBe(origin);
      expect(h['Access-Control-Allow-Headers']).toContain('x-client-info');
      expect(h['Access-Control-Allow-Headers']).toContain('authorization');
      expect(h.Vary).toBe('Origin');
    }
  });
  it('origin tidak diizinkan, kosong, atau tidak ada: header Allow-Origin TIDAK dikirim (bukan string kosong)', () => {
    for (const origin of [
      'https://evil.example.test',
      'http://localhost:5174',
      'https://app.example.test.evil.test',
      '',
      null,
      undefined,
    ]) {
      const h = corsHeaders(origin, allowed);
      expect('Access-Control-Allow-Origin' in h).toBe(false);
      expect(h.Vary).toBe('Origin'); // cache tetap bervariasi menurut origin
    }
  });
  it('tidak pernah memakai wildcard', () => {
    expect(JSON.stringify(corsHeaders('https://app.example.test', allowed))).not.toContain('"*"');
  });
});

describe('isUniqueViolation', () => {
  it('hanya 23505 yang merupakan konflik', () => {
    expect(isUniqueViolation('23505')).toBe(true);
    for (const code of ['23503', '23502', '42501', '42P01', '57014', '', null, undefined]) {
      expect(isUniqueViolation(code)).toBe(false);
    }
  });
});

describe('buildAuthDiagnostic', () => {
  it('tanpa profil, bukan Super Admin, dan tidak aktif dibedakan', () => {
    expect(buildAuthDiagnostic(ID, null)).toEqual({
      caller_id: ID,
      profile_found: false,
      role: null,
      is_active: null,
      reason: 'no_profile',
    });
    expect(buildAuthDiagnostic(ID, { role: 'admin', is_active: true }).reason).toBe(
      'not_super_admin',
    );
    expect(buildAuthDiagnostic(ID, { role: 'super_admin', is_active: false }).reason).toBe(
      'inactive',
    );
  });
  it('aman untuk log: hanya kolom yang diizinkan (tanpa email, token, atau kata sandi)', () => {
    const d = buildAuthDiagnostic(ID, {
      role: 'admin',
      is_active: true,
      email: 'rahasia@x.test',
      password: 'x',
    } as never);
    expect(Object.keys(d).sort()).toEqual([
      'caller_id',
      'is_active',
      'profile_found',
      'reason',
      'role',
    ]);
    expect(JSON.stringify(d)).not.toMatch(/rahasia|password|token/i);
  });
});
