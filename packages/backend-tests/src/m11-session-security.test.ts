import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';

const SA = '00000000-0000-4000-8000-000000000001';
const ADM = '00000000-0000-4000-8000-0000000000a1';

let db: PGlite;

const setting = (tx: { query: PGlite['query'] }, key: string, value: unknown) =>
  tx.query('select public.set_app_setting($1, $2::jsonb)', [key, JSON.stringify(value)]);

beforeAll(async () => {
  db = await createDb();
  for (const [id, email, role] of [
    [SA, 'sa@example.test', 'super_admin'],
    [ADM, 'a@example.test', 'admin'],
  ]) {
    await db.query('insert into auth.users (id, email) values ($1,$2)', [id, email]);
    await db.query(
      'insert into public.profiles (id, email, full_name, role) values ($1,$2,$3,$4)',
      [id, email, `Nama ${role}`, role],
    );
  }
});

describe('Sesi dan Keamanan (M11)', () => {
  it('kebijakan bawaan: MFA tidak wajib, batas tidak aktif 0', async () => {
    const r = await as(db, { role: 'authenticated', sub: ADM }, (tx) =>
      tx.query<{ p: Record<string, unknown> }>('select public.get_security_policy() as p'),
    );
    expect(r.rows[0]!.p).toEqual({ require_mfa_super_admin: false, idle_timeout_minutes: 0 });
  });

  it('anon tidak dapat membaca kebijakan', async () => {
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) => tx.query('select public.get_security_policy()')),
      ),
    ).toMatch(/permission denied/i);
  });

  it('idle_timeout_minutes: menerima 0 dan 5..1440, menolak selain itu; Admin ditolak', async () => {
    await as(db, { role: 'authenticated', sub: SA }, async (tx) => {
      await setting(tx, 'idle_timeout_minutes', 30);
      await setting(tx, 'idle_timeout_minutes', 0);
    });
    for (const bad of [4, 1441, -1, 10.5, '30', null]) {
      expect(
        await expectDbError(
          as(db, { role: 'authenticated', sub: SA }, (tx) =>
            setting(tx, 'idle_timeout_minutes', bad),
          ),
        ),
      ).toMatch(/VALIDATION_ERROR/);
    }
    expect(
      await expectDbError(
        as(db, { role: 'authenticated', sub: ADM }, (tx) =>
          setting(tx, 'idle_timeout_minutes', 30),
        ),
      ),
    ).toMatch(/FORBIDDEN/);
  });

  it('wajib MFA: tidak dapat diaktifkan dari sesi AAL1 (anti-kunci-diri)', async () => {
    expect(
      await expectDbError(
        as(db, { role: 'authenticated', sub: SA, aal: 'aal1' }, (tx) =>
          setting(tx, 'require_mfa_super_admin', true),
        ),
      ),
    ).toMatch(/MFA_REQUIRED/);
    expect(
      await expectDbError(
        as(db, { role: 'authenticated', sub: SA }, (tx) =>
          setting(tx, 'require_mfa_super_admin', 'ya'),
        ),
      ),
    ).toMatch(/VALIDATION_ERROR/);
  });

  it('setelah diaktifkan dari AAL2: AAL1 kehilangan hak Super Admin, AAL2 tetap', async () => {
    await as(db, { role: 'authenticated', sub: SA, aal: 'aal2' }, (tx) =>
      setting(tx, 'require_mfa_super_admin', true),
    );

    const aal1 = await as(db, { role: 'authenticated', sub: SA, aal: 'aal1' }, (tx) =>
      tx.query<{ ok: boolean }>('select public.is_super_admin() as ok'),
    );
    expect(aal1.rows[0]!.ok).toBe(false);
    expect(
      await expectDbError(
        as(db, { role: 'authenticated', sub: SA, aal: 'aal1' }, (tx) =>
          setting(tx, 'idle_timeout_minutes', 15),
        ),
      ),
    ).toMatch(/FORBIDDEN/);
    const aal1Audit = await as(db, { role: 'authenticated', sub: SA, aal: 'aal1' }, (tx) =>
      tx.query('select * from public.audit_logs'),
    );
    expect(aal1Audit.rows).toHaveLength(0); // RLS audit_logs ikut tertutup

    const aal2 = await as(db, { role: 'authenticated', sub: SA, aal: 'aal2' }, (tx) =>
      tx.query<{ ok: boolean }>('select public.is_super_admin() as ok'),
    );
    expect(aal2.rows[0]!.ok).toBe(true);

    // Admin biasa tidak terpengaruh dan tetap melihat kebijakan.
    const adm = await as(db, { role: 'authenticated', sub: ADM, aal: 'aal1' }, (tx) =>
      tx.query<{ p: Record<string, unknown> }>('select public.get_security_policy() as p'),
    );
    expect(adm.rows[0]!.p.require_mfa_super_admin).toBe(true);
  });

  it('perubahan pengaturan tercatat di audit dengan nilai sebelum dan sesudah', async () => {
    const rows = (
      await db.query<{ entity_id: string; old_values: unknown; new_values: unknown }>(
        `select entity_id, old_values, new_values from public.audit_logs
          where action = 'setting.update' and entity_id = 'require_mfa_super_admin'`,
      )
    ).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.new_values).toEqual({ value: true });
  });

  it('Super Admin AAL2 dapat mematikan kembali wajib MFA', async () => {
    await as(db, { role: 'authenticated', sub: SA, aal: 'aal2' }, (tx) =>
      setting(tx, 'require_mfa_super_admin', false),
    );
    const r = await as(db, { role: 'authenticated', sub: SA, aal: 'aal1' }, (tx) =>
      tx.query<{ ok: boolean }>('select public.is_super_admin() as ok'),
    );
    expect(r.rows[0]!.ok).toBe(true);
  });
});
