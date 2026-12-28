import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, call } from './fixtures-sales';
import type { World } from './fixtures-sales';
import { createDb, expectDbError } from './harness';

let db: PGlite;
let w: World;

const setGender = (sub: string, target: string, gender: string | null) =>
  call(db, sub, 'select public.set_user_gender($1,$2)', [target, gender]);
const genderOf = async (id: string) =>
  (
    await db.query<{ gender: string | null }>('select gender from public.profiles where id=$1', [
      id,
    ])
  ).rows[0]!.gender;

/** Penjualan satu barang; mengembalikan id transaksi. */
let seq = 0;
const products: Record<string, string> = {};
const sell = async (sub: string, org: string) =>
  (
    await call<{ r: { transaction_id: string } }>(
      db,
      sub,
      `select public.create_sale($1,$2,$3::jsonb,100000,null,
         p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid) as r`,
      [
        org,
        `00000000-0000-4000-d000-${String(++seq).padStart(12, '0')}`,
        JSON.stringify([{ product_id: products[org], quantity: 1 }]),
      ],
    )
  )[0]!.r.transaction_id;

/** Kueri yang dipakai layar Transaksi: RLS berlaku atas nama pemanggil. */
const list = async (sub: string, where: string, params: unknown[] = []) =>
  (
    await call<{ id: string }>(
      db,
      sub,
      `select id from public.v_transactions where ${where} order by created_at desc, id`,
      params,
    )
  )
    .map((r) => r.id)
    .sort();

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  for (const org of [w.btwp, w.buwp]) {
    products[org] = (
      await call<{ id: string }>(
        db,
        w.users.SA,
        `insert into public.products (organization_id, name, price) values ($1,'Kopi',10000) returning id`,
        [org],
      )
    )[0]!.id;
    await call(db, w.users.SA, `select public.adjust_stock($1,'stock_in',50,'Stok awal')`, [
      products[org],
    ]);
    await call(db, w.users.SA, 'select public.open_cash_session($1)', [org]);
    await call(db, w.users.SA, 'select public.open_sales_session($1)', [org]);
  }
});

describe('gender pengguna', () => {
  it('profil lama bernilai NULL', async () => {
    expect(await genderOf(w.users.KAS)).toBeNull();
  });

  it('hanya Super Admin yang mengubah, termasuk dirinya; tercatat di audit', async () => {
    await setGender(w.users.SA, w.users.KAS, 'female');
    expect(await genderOf(w.users.KAS)).toBe('female');
    await setGender(w.users.SA, w.users.KAS, 'male');
    await setGender(w.users.SA, w.users.SA, 'female');
    expect(await genderOf(w.users.SA)).toBe('female');
    const audit = await db.query(
      `select 1 from public.audit_logs where action='user.gender' and entity_id=$1`,
      [w.users.KAS],
    );
    expect(audit.rows).toHaveLength(2);
  });

  it('non-Super Admin ditolak lewat RPC maupun UPDATE langsung', async () => {
    for (const target of [w.users.KAS, w.users.REP_A]) {
      expect(await expectDbError(setGender(w.users.KAS, target, 'female'))).toMatch(/FORBIDDEN/);
    }
    expect(
      await expectDbError(
        call(db, w.users.KAS, `update public.profiles set gender='female' where id=$1`, [
          w.users.KAS,
        ]),
      ),
    ).toMatch(/permission denied/);
    expect(await genderOf(w.users.KAS)).toBe('male');
  });

  it('nilai lain ditolak RPC dan constraint database', async () => {
    expect(await expectDbError(setGender(w.users.SA, w.users.KAS, 'other'))).toMatch(
      /VALIDATION_ERROR/,
    );
    expect(
      await expectDbError(
        db.query(`update public.profiles set gender='other' where id=$1`, [w.users.KAS]),
      ),
    ).toMatch(/profiles_gender_valid/);
    await setGender(w.users.SA, w.users.REP_A, null);
    expect(await genderOf(w.users.REP_A)).toBeNull();
  });
});

describe('filter gender transaksi', () => {
  let male: string;
  let female: string;
  let unset: string;

  beforeAll(async () => {
    male = await sell(w.users.KAS, w.btwp);
    female = await sell(w.users.SA, w.buwp);
    unset = await sell(w.users.REP_A, w.btwp);
  });

  it('Super Admin: semua, laki-laki, perempuan, belum diisi, tanpa duplikat', async () => {
    const sa = w.users.SA;
    expect(await list(sa, 'true')).toEqual([male, female, unset].sort());
    expect(await list(sa, `created_by_gender = 'male'`)).toEqual([male]);
    expect(await list(sa, `created_by_gender = 'female'`)).toEqual([female]);
    expect(await list(sa, 'created_by_gender is null')).toEqual([unset]);
  });

  it('dikombinasikan dengan organisasi, status, tanggal, dan nomor struk', async () => {
    const where = `organization_id = $1 and created_by_gender = 'male' and status = 'completed'
      and created_at >= now() - interval '1 day' and receipt_no ilike 'BTWP%'`;
    expect(await list(w.users.SA, where, [w.btwp])).toEqual([male]);
    expect(await list(w.users.SA, where, [w.buwp])).toEqual([]);
  });

  it('mengikuti gender profil saat ini', async () => {
    await setGender(w.users.SA, w.users.KAS, 'female');
    expect(await list(w.users.SA, `created_by_gender = 'female'`)).toEqual([male, female].sort());
  });

  it('non-Super Admin tetap melihat transaksinya, tanpa gender orang lain', async () => {
    const rows = await call<{ id: string; created_by_gender: string | null }>(
      db,
      w.users.KAS,
      'select id, created_by_gender from public.v_transactions',
    );
    expect(rows.map((r) => r.id).sort()).toEqual([male, unset].sort());
    expect(rows.find((r) => r.id === unset)!.created_by_gender).toBeNull();
    expect(rows.find((r) => r.id === male)!.created_by_gender).toBe('female');
  });
});
