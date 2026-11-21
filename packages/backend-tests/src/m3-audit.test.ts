import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';

const SA = '00000000-0000-4000-8000-000000000001';
const ADM = '00000000-0000-4000-8000-0000000000a1';

type AuditRow = {
  id: number;
  actor_id: string | null;
  organization_id: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
};

let db: PGlite;
let btwp: string;

const audit = async (action?: string) =>
  (
    await db.query<AuditRow>(
      `select * from public.audit_logs ${action ? `where action = '${action}'` : ''} order by id`,
    )
  ).rows;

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
  btwp = (await db.query<{ id: string }>(`select id from public.organizations where code='BTWP'`))
    .rows[0]!.id;
});

describe('audit_logs append-only (AUD-2)', () => {
  it('UPDATE dan DELETE ditolak bahkan untuk pemilik tabel', async () => {
    await db.query(`insert into public.audit_logs (action) values ('uji.manual')`);
    expect(await expectDbError(db.query(`update public.audit_logs set action = 'diubah'`))).toMatch(
      /AUDIT_IMMUTABLE/,
    );
    expect(await expectDbError(db.query(`delete from public.audit_logs`))).toMatch(
      /AUDIT_IMMUTABLE/,
    );
    expect(await expectDbError(db.query(`truncate public.audit_logs`))).toMatch(/AUDIT_IMMUTABLE/);
  });

  it('pengguna aplikasi tidak dapat menulis, mengubah, atau menghapus langsung', async () => {
    for (const sql of [
      `insert into public.audit_logs (action) values ('palsu')`,
      `update public.audit_logs set action = 'x'`,
      `delete from public.audit_logs`,
    ]) {
      for (const sub of [SA, ADM]) {
        const msg = await expectDbError(
          as(db, { role: 'authenticated', sub }, (tx) => tx.query(sql)),
        );
        expect(msg).toMatch(/permission denied/i);
      }
    }
  });

  it('hanya Super Admin yang dapat membaca; Admin tidak melihat baris apa pun; anon ditolak', async () => {
    const sa = await as(db, { role: 'authenticated', sub: SA }, (tx) =>
      tx.query('select id from public.audit_logs'),
    );
    expect(sa.rows.length).toBeGreaterThan(0);
    const adm = await as(db, { role: 'authenticated', sub: ADM }, (tx) =>
      tx.query('select id from public.audit_logs'),
    );
    expect(adm.rows).toEqual([]);
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) => tx.query('select 1 from public.audit_logs')),
      ),
    ).toMatch(/permission denied/i);
  });

  it('write_audit tidak dapat dipanggil klien', async () => {
    for (const who of [{ role: 'anon' as const }, { role: 'authenticated' as const, sub: SA }]) {
      const msg = await expectDbError(
        as(db, who, (tx) => tx.query(`select public.write_audit('x', null, 'e', '1', null, null)`)),
      );
      expect(msg).toMatch(/permission denied/i);
    }
  });
});

describe('audit set_member_access', () => {
  const call = (level: string | null, perms: string[]) =>
    as(db, { role: 'authenticated', sub: SA }, (tx) =>
      tx.query('select public.set_member_access($1,$2,$3,$4)', [ADM, btwp, level, perms]),
    );

  it('mencatat pemberian akses baru (old null, new terisi) dengan pelaku dan organisasi', async () => {
    await call('manage', ['pos.sell']);
    const [row] = await audit('member.access_update');
    expect(row).toMatchObject({
      actor_id: SA,
      organization_id: btwp,
      entity_type: 'organization_member',
      entity_id: ADM,
      old_values: null,
    });
    expect(row?.new_values).toEqual({ access_level: 'manage', permissions: ['pos.sell'] });
  });

  it('mencatat perubahan dengan nilai sebelum dan sesudah', async () => {
    await call('view', ['report.view']);
    const rows = await audit('member.access_update');
    const last = rows[rows.length - 1]!;
    expect(last.old_values).toEqual({ access_level: 'manage', permissions: ['pos.sell'] });
    expect(last.new_values).toEqual({ access_level: 'view', permissions: ['report.view'] });
  });

  it('mencatat pencabutan akses; mencabut yang tidak ada tidak mencatat apa pun', async () => {
    await call(null, []);
    const revoked = await audit('member.access_revoke');
    expect(revoked).toHaveLength(1);
    expect(revoked[0]?.old_values).toEqual({ access_level: 'view', permissions: ['report.view'] });
    expect(revoked[0]?.new_values).toBeNull();
    await call(null, []);
    expect(await audit('member.access_revoke')).toHaveLength(1);
  });

  it('operasi yang ditolak tidak meninggalkan jejak audit', async () => {
    const before = (await audit()).length;
    await expectDbError(
      as(db, { role: 'authenticated', sub: ADM }, (tx) =>
        tx.query('select public.set_member_access($1,$2,$3,$4)', [
          ADM,
          btwp,
          'manage',
          ['pos.sell'],
        ]),
      ),
    );
    await expectDbError(call('view', ['pos.sell']));
    expect((await audit()).length).toBe(before);
  });
});

describe('audit perubahan organisasi', () => {
  it('Super Admin mengganti nama: tercatat dengan nilai lama dan baru', async () => {
    await as(db, { role: 'authenticated', sub: SA }, (tx) =>
      tx.query(`update public.organizations set name = 'BTWP Event' where code = 'BTWP'`),
    );
    const rows = await audit('organization.update');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_id: SA, organization_id: btwp, entity_id: btwp });
    expect(rows[0]?.old_values).toMatchObject({ name: 'BTWP' });
    expect(rows[0]?.new_values).toMatchObject({ name: 'BTWP Event' });
  });

  it('percobaan Admin yang disaring RLS tidak menghasilkan audit', async () => {
    await as(db, { role: 'authenticated', sub: ADM }, (tx) =>
      tx.query(`update public.organizations set name = 'Diretas' where code = 'BTWP'`),
    );
    expect(await audit('organization.update')).toHaveLength(1);
  });

  it('update tanpa perubahan nilai tidak dicatat', async () => {
    await as(db, { role: 'authenticated', sub: SA }, (tx) =>
      tx.query(`update public.organizations set name = 'BTWP Event' where code = 'BTWP'`),
    );
    expect(await audit('organization.update')).toHaveLength(1);
  });
});

describe('app_settings dan set_app_setting', () => {
  const set = (sub: string, key: string, value: unknown) =>
    as(
      db,
      { role: 'authenticated', sub },
      async (tx) =>
        (
          await tx.query<{ r: { key: string; value: unknown } }>(
            'select public.set_app_setting($1,$2::jsonb) as r',
            [key, JSON.stringify(value)],
          )
        ).rows[0]!.r,
    );

  it('Admin ditolak FORBIDDEN dan anon ditolak', async () => {
    expect(await expectDbError(set(ADM, 'low_stock_threshold_default', 5))).toMatch(/FORBIDDEN/);
    const msg = await expectDbError(
      as(db, { role: 'anon' }, (tx) =>
        tx.query(`select public.set_app_setting('low_stock_threshold_default','5')`),
      ),
    );
    expect(msg).toMatch(/permission denied/i);
  });

  it('Super Admin menyimpan nilai sah dan audit mencatat sebelum/sesudah', async () => {
    expect(await set(SA, 'low_stock_threshold_default', 5)).toEqual({
      key: 'low_stock_threshold_default',
      value: 5,
    });
    await set(SA, 'low_stock_threshold_default', 10);
    const rows = await audit('setting.update');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      organization_id: null,
      entity_type: 'app_setting',
      old_values: null,
    });
    expect(rows[1]?.old_values).toEqual({ value: 5 });
    expect(rows[1]?.new_values).toEqual({ value: 10 });
  });

  it.each([-1, 1.5, '5', null, 1_000_001])('menolak nilai tidak sah: %j', async (bad) => {
    expect(await expectDbError(set(SA, 'low_stock_threshold_default', bad))).toMatch(
      /VALIDATION_ERROR/,
    );
  });

  it('menolak kunci tidak dikenal', async () => {
    expect(await expectDbError(set(SA, 'kunci_liar', 1))).toMatch(/VALIDATION_ERROR/);
  });

  it('hanya Super Admin yang dapat membaca app_settings', async () => {
    const sa = await as(db, { role: 'authenticated', sub: SA }, (tx) =>
      tx.query('select key from public.app_settings'),
    );
    expect(sa.rows).toHaveLength(1);
    const adm = await as(db, { role: 'authenticated', sub: ADM }, (tx) =>
      tx.query('select key from public.app_settings'),
    );
    expect(adm.rows).toEqual([]);
  });

  it('tidak ada yang dapat menulis app_settings langsung', async () => {
    const msg = await expectDbError(
      as(db, { role: 'authenticated', sub: SA }, (tx) =>
        tx.query(`update public.app_settings set value = '99'`),
      ),
    );
    expect(msg).toMatch(/permission denied/i);
  });
});
