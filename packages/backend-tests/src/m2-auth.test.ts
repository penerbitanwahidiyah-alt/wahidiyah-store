import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';

const SA = '00000000-0000-4000-8000-000000000001';
const ADM_A = '00000000-0000-4000-8000-0000000000a1'; // akses BTWP (manage)
const ADM_B = '00000000-0000-4000-8000-0000000000b1'; // akses BUWP (view)
const ADM_X = '00000000-0000-4000-8000-0000000000c1'; // tanpa akses
const ADM_OFF = '00000000-0000-4000-8000-0000000000d1'; // nonaktif
const NO_PROFILE = '00000000-0000-4000-8000-0000000000e1';

type Ctx = {
  profile: { role: string };
  memberships: Array<{ code: string; access_level: string; permissions: string[] }>;
} | null;
type Result = {
  user_id: string;
  organization_id: string;
  access_level: string | null;
  permissions: string[];
};

let db: PGlite;
let btwp: string;
let buwp: string;

async function one<T = Record<string, unknown>>(
  tx: { query: PGlite['query'] },
  sql: string,
  params: unknown[] = [],
): Promise<T> {
  const res = await tx.query<T>(sql, params);
  return res.rows[0] as T;
}

beforeAll(async () => {
  db = await createDb();
  const users: Array<[string, string, string, string, boolean]> = [
    [SA, 'sa@example.test', 'Super Admin Uji', 'super_admin', true],
    [ADM_A, 'a@example.test', 'Admin A', 'admin', true],
    [ADM_B, 'b@example.test', 'Admin B', 'admin', true],
    [ADM_X, 'x@example.test', 'Admin X', 'admin', true],
    [ADM_OFF, 'off@example.test', 'Admin Off', 'admin', false],
  ];
  for (const [id, email, name, role, active] of users) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
    await db.query(
      'insert into public.profiles (id, email, full_name, role, is_active) values ($1,$2,$3,$4,$5)',
      [id, email, name, role, active],
    );
  }
  await db.query('insert into auth.users (id, email) values ($1, $2)', [
    NO_PROFILE,
    'np@example.test',
  ]);
  btwp = (await one<{ id: string }>(db, `select id from public.organizations where code='BTWP'`))
    .id;
  buwp = (await one<{ id: string }>(db, `select id from public.organizations where code='BUWP'`))
    .id;
  await db.query(
    `insert into public.organization_members (user_id, organization_id, access_level, permissions)
     values ($1,$2,'manage','{pos.sell,finance.view,finance.record}'),
            ($3,$4,'view','{finance.view,report.view}'),
            ($5,$2,'manage','{pos.sell}')`,
    [ADM_A, btwp, ADM_B, buwp, ADM_OFF],
  );
});

describe('seed dan constraint', () => {
  it('memiliki organisasi BTWP dan BUWP', async () => {
    const res = await db.query<{ code: string }>(
      'select code from public.organizations order by code',
    );
    expect(res.rows.map((r) => r.code)).toEqual(['BTWP', 'BUWP']);
  });

  it('menolak kode organisasi huruf kecil', async () => {
    const msg = await expectDbError(
      db.query(`insert into public.organizations (code, name) values ('abc', 'x')`),
    );
    expect(msg).toMatch(/organizations_code_upper/);
  });

  it('menolak izin tidak sah langsung di tabel (constraint)', async () => {
    const msg = await expectDbError(
      db.query(
        `insert into public.organization_members (user_id, organization_id, access_level, permissions)
         values ($1, $2, 'manage', '{hack.all}')`,
        [ADM_X, btwp],
      ),
    );
    expect(msg).toMatch(/permissions_valid/);
  });

  it('menolak email profil ganda tanpa memandang huruf besar', async () => {
    await db.query('insert into auth.users (id, email) values (gen_random_uuid(), $1)', [
      'dup@example.test',
    ]);
    const id = (
      await one<{ id: string }>(db, `select id from auth.users where email='dup@example.test'`)
    ).id;
    const msg = await expectDbError(
      db.query(
        `insert into public.profiles (id, email, full_name) values ($1, 'A@Example.test', 'Dup')`,
        [id],
      ),
    );
    expect(msg).toMatch(/profiles_email_lower_key/);
  });
});

describe('peran anon tidak punya akses', () => {
  it.each(['profiles', 'organizations', 'organization_members'])(
    'anon ditolak membaca %s',
    async (t) => {
      const msg = await expectDbError(
        as(db, { role: 'anon' }, (tx) => tx.query(`select * from public.${t}`)),
      );
      expect(msg).toMatch(/permission denied/i);
    },
  );

  it('anon tidak dapat memanggil fungsi bantu maupun RPC', async () => {
    for (const sql of [
      'select public.is_super_admin()',
      'select public.get_my_context()',
      `select public.set_member_access('${ADM_A}', '${btwp}', 'view', '{}')`,
    ]) {
      const msg = await expectDbError(as(db, { role: 'anon' }, (tx) => tx.query(sql)));
      expect(msg).toMatch(/permission denied/i);
    }
  });
});

describe('RLS profiles', () => {
  it('Admin hanya melihat profil sendiri', async () => {
    const rows = await as(
      db,
      { role: 'authenticated', sub: ADM_A },
      async (tx) => (await tx.query<{ id: string }>('select id from public.profiles')).rows,
    );
    expect(rows.map((r) => r.id)).toEqual([ADM_A]);
  });

  it('Super Admin melihat semua profil', async () => {
    const res = await as(db, { role: 'authenticated', sub: SA }, (tx) =>
      tx.query('select id from public.profiles'),
    );
    expect(res.rows.length).toBe(5);
  });

  it('Admin tidak dapat mengubah profil (tanpa hak UPDATE)', async () => {
    const msg = await expectDbError(
      as(db, { role: 'authenticated', sub: ADM_A }, (tx) =>
        tx.query(`update public.profiles set role = 'super_admin' where id = $1`, [ADM_A]),
      ),
    );
    expect(msg).toMatch(/permission denied/i);
  });

  it('pengguna terautentikasi tanpa profil tidak melihat apa pun', async () => {
    const res = await as(db, { role: 'authenticated', sub: NO_PROFILE }, (tx) =>
      tx.query('select * from public.profiles'),
    );
    expect(res.rows).toEqual([]);
  });
});

describe('RLS organizations (isolasi organisasi, D-001)', () => {
  const orgCodes = (sub: string) =>
    as(db, { role: 'authenticated', sub }, async (tx) =>
      (
        await tx.query<{ code: string }>('select code from public.organizations order by code')
      ).rows.map((r) => r.code),
    );

  it('Admin BTWP hanya melihat BTWP', async () => expect(await orgCodes(ADM_A)).toEqual(['BTWP']));
  it('Admin dengan akses view BUWP hanya melihat BUWP', async () =>
    expect(await orgCodes(ADM_B)).toEqual(['BUWP']));
  it('Admin tanpa akses tidak melihat organisasi apa pun', async () =>
    expect(await orgCodes(ADM_X)).toEqual([]));
  it('Admin nonaktif tidak melihat organisasi apa pun', async () =>
    expect(await orgCodes(ADM_OFF)).toEqual([]));
  it('Super Admin melihat keduanya', async () =>
    expect(await orgCodes(SA)).toEqual(['BTWP', 'BUWP']));

  it('Admin tidak dapat mengubah nama organisasi (RLS menyaring baris)', async () => {
    const res = await as(db, { role: 'authenticated', sub: ADM_A }, (tx) =>
      tx.query(`update public.organizations set name = 'Diretas' where code = 'BTWP'`),
    );
    expect(res.affectedRows).toBe(0);
    const row = await one<{ name: string }>(
      db,
      `select name from public.organizations where code='BTWP'`,
    );
    expect(row.name).toBe('BTWP');
  });

  it('tidak ada yang dapat mengubah kolom code (tanpa hak kolom)', async () => {
    const msg = await expectDbError(
      as(db, { role: 'authenticated', sub: SA }, (tx) =>
        tx.query(`update public.organizations set code = 'ZZZ' where code = 'BTWP'`),
      ),
    );
    expect(msg).toMatch(/permission denied/i);
  });

  it('Super Admin dapat mengganti nama organisasi', async () => {
    const res = await as(db, { role: 'authenticated', sub: SA }, (tx) =>
      tx.query(`update public.organizations set name = 'BTWP Event' where code = 'BTWP'`),
    );
    expect(res.affectedRows).toBe(1);
    await db.query(`update public.organizations set name = 'BTWP' where code = 'BTWP'`);
  });
});

describe('RLS organization_members', () => {
  it('Admin hanya melihat baris keanggotaan sendiri', async () => {
    const rows = await as(
      db,
      { role: 'authenticated', sub: ADM_A },
      async (tx) =>
        (await tx.query<{ user_id: string }>('select user_id from public.organization_members'))
          .rows,
    );
    expect(rows.map((r) => r.user_id)).toEqual([ADM_A]);
  });

  it('Admin tidak dapat menambah akses untuk dirinya (tanpa hak INSERT)', async () => {
    const msg = await expectDbError(
      as(db, { role: 'authenticated', sub: ADM_X }, (tx) =>
        tx.query(
          `insert into public.organization_members (user_id, organization_id, access_level, permissions)
           values ($1, $2, 'manage', '{pos.sell}')`,
          [ADM_X, btwp],
        ),
      ),
    );
    expect(msg).toMatch(/permission denied/i);
  });
});

describe('fungsi bantu otorisasi', () => {
  const q = <T>(sub: string, sql: string, params: unknown[] = []) =>
    as(db, { role: 'authenticated', sub }, async (tx) => (await one<T>(tx, sql, params)) as T);

  it('org_level mengikuti keanggotaan', async () => {
    expect((await q<{ l: string }>(ADM_A, 'select public.org_level($1) as l', [btwp])).l).toBe(
      'manage',
    );
    expect(
      (await q<{ l: string }>(ADM_A, 'select public.org_level($1) as l', [buwp])).l,
    ).toBeNull();
    expect((await q<{ l: string }>(ADM_B, 'select public.org_level($1) as l', [buwp])).l).toBe(
      'view',
    );
    expect((await q<{ l: string }>(SA, 'select public.org_level($1) as l', [buwp])).l).toBe(
      'manage',
    );
  });

  it('admin nonaktif tidak punya akses organisasi', async () => {
    expect(
      (await q<{ ok: boolean }>(ADM_OFF, 'select public.can_view_org($1) as ok', [btwp])).ok,
    ).toBe(false);
    expect((await q<{ ok: boolean }>(ADM_OFF, 'select public.is_active_user() as ok')).ok).toBe(
      false,
    );
  });

  it('has_perm: izin eksplisit pada organisasi yang benar', async () => {
    expect(
      (await q<{ ok: boolean }>(ADM_A, `select public.has_perm($1, 'pos.sell') as ok`, [btwp])).ok,
    ).toBe(true);
    expect(
      (await q<{ ok: boolean }>(ADM_A, `select public.has_perm($1, 'pos.void') as ok`, [btwp])).ok,
    ).toBe(false);
    expect(
      (await q<{ ok: boolean }>(ADM_A, `select public.has_perm($1, 'pos.sell') as ok`, [buwp])).ok,
    ).toBe(false);
  });

  it('has_perm: izin baca berlaku pada akses view, izin tulis tidak (pertahanan berlapis)', async () => {
    expect(
      (await q<{ ok: boolean }>(ADM_B, `select public.has_perm($1, 'finance.view') as ok`, [buwp]))
        .ok,
    ).toBe(true);
    // sisipkan paksa izin tulis pada akses view lewat superuser, lalu pastikan fungsi tetap menolak
    await db.query(
      `update public.organization_members set permissions = '{finance.view,pos.sell}' where user_id=$1 and organization_id=$2`,
      [ADM_B, buwp],
    );
    expect(
      (await q<{ ok: boolean }>(ADM_B, `select public.has_perm($1, 'pos.sell') as ok`, [buwp])).ok,
    ).toBe(false);
    await db.query(
      `update public.organization_members set permissions = '{finance.view,report.view}' where user_id=$1 and organization_id=$2`,
      [ADM_B, buwp],
    );
  });

  it('has_perm: Super Admin selalu true; admin nonaktif selalu false', async () => {
    expect(
      (await q<{ ok: boolean }>(SA, `select public.has_perm($1, 'cash.count') as ok`, [buwp])).ok,
    ).toBe(true);
    expect(
      (await q<{ ok: boolean }>(ADM_OFF, `select public.has_perm($1, 'pos.sell') as ok`, [btwp]))
        .ok,
    ).toBe(false);
  });
});

describe('RPC get_my_context', () => {
  const ctx = (sub: string) =>
    as(
      db,
      { role: 'authenticated', sub },
      async (tx) => (await one<{ c: Ctx }>(tx, 'select public.get_my_context() as c')).c,
    );

  it('Admin mendapat profil dan keanggotaannya saja', async () => {
    const c = (await ctx(ADM_A))!;
    expect(c.profile.role).toBe('admin');
    expect(c.memberships).toHaveLength(1);
    expect(c.memberships[0]).toMatchObject({ code: 'BTWP', access_level: 'manage' });
    expect(c.memberships[0]?.permissions).toEqual(['pos.sell', 'finance.view', 'finance.record']);
  });

  it('Super Admin mendapat semua organisasi dengan semua izin', async () => {
    const c = (await ctx(SA))!;
    expect(c.memberships.map((m) => m.code)).toEqual(['BTWP', 'BUWP']);
    expect(c.memberships[0]?.permissions).toHaveLength(9);
  });

  it('akun nonaktif ditolak ACCOUNT_INACTIVE', async () => {
    const msg = await expectDbError(ctx(ADM_OFF));
    expect(msg).toMatch(/ACCOUNT_INACTIVE/);
  });

  it('tanpa profil mengembalikan null', async () => {
    expect(await ctx(NO_PROFILE)).toBeNull();
  });
});

describe('RPC set_member_access', () => {
  const call = (sub: string, user: string, org: string, level: string | null, perms: string[]) =>
    as(
      db,
      { role: 'authenticated', sub },
      async (tx) =>
        (
          await one<{ r: Result }>(tx, 'select public.set_member_access($1,$2,$3,$4) as r', [
            user,
            org,
            level,
            perms,
          ])
        ).r,
    );

  it('Admin ditolak FORBIDDEN', async () => {
    expect(await expectDbError(call(ADM_A, ADM_X, btwp, 'manage', ['pos.sell']))).toMatch(
      /FORBIDDEN/,
    );
  });

  it('Super Admin memberi akses dan izin; izin dinormalisasi tanpa duplikat', async () => {
    const r = await call(SA, ADM_X, btwp, 'manage', ['pos.void', 'pos.sell', 'pos.sell']);
    expect(r).toMatchObject({ access_level: 'manage', permissions: ['pos.sell', 'pos.void'] });
    const row = await one<{ updated_by: string }>(
      db,
      'select updated_by from public.organization_members where user_id=$1 and organization_id=$2',
      [ADM_X, btwp],
    );
    expect(row.updated_by).toBe(SA);
  });

  it('perubahan berlaku nyata: Admin X kini dapat menjual di BTWP', async () => {
    const ok = await as(
      db,
      { role: 'authenticated', sub: ADM_X },
      async (tx) =>
        (await one<{ ok: boolean }>(tx, `select public.has_perm($1, 'pos.sell') as ok`, [btwp])).ok,
    );
    expect(ok).toBe(true);
  });

  it('akses view tidak boleh memuat izin tulis', async () => {
    expect(await expectDbError(call(SA, ADM_X, buwp, 'view', ['pos.sell']))).toMatch(
      /VALIDATION_ERROR/,
    );
  });

  it('akses view dengan izin baca diterima', async () => {
    const r = await call(SA, ADM_X, buwp, 'view', ['report.view']);
    expect(r.access_level).toBe('view');
  });

  it('izin tidak dikenal dan level tidak sah ditolak', async () => {
    expect(await expectDbError(call(SA, ADM_X, btwp, 'manage', ['hack.all']))).toMatch(
      /VALIDATION_ERROR/,
    );
    expect(await expectDbError(call(SA, ADM_X, btwp, 'owner', []))).toMatch(/VALIDATION_ERROR/);
  });

  it('target bukan admin aktif atau organisasi tidak ada: NOT_FOUND', async () => {
    expect(await expectDbError(call(SA, SA, btwp, 'manage', []))).toMatch(/NOT_FOUND/);
    expect(await expectDbError(call(SA, ADM_OFF, btwp, 'manage', []))).toMatch(/NOT_FOUND/);
    expect(
      await expectDbError(call(SA, ADM_X, '00000000-0000-4000-8000-00000000ffff', 'manage', [])),
    ).toMatch(/NOT_FOUND/);
  });

  it('akses null mencabut keanggotaan', async () => {
    await call(SA, ADM_X, btwp, null, []);
    const res = await db.query(
      'select 1 from public.organization_members where user_id=$1 and organization_id=$2',
      [ADM_X, btwp],
    );
    expect(res.rows).toHaveLength(0);
    const orgs = await as(db, { role: 'authenticated', sub: ADM_X }, async (tx) =>
      (
        await tx.query<{ code: string }>('select code from public.organizations order by code')
      ).rows.map((r) => r.code),
    );
    expect(orgs).toEqual(['BUWP']); // akses view BUWP dari tes sebelumnya tetap ada
  });
});
