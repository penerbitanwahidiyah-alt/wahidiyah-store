import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, call } from './fixtures-sales';
import type { World } from './fixtures-sales';
import { createDb } from './harness';

/** Kueri daftar Transaksi Gabungan: RLS tetap menyaring walau klien meminta semua organisasi. */
let db: PGlite;
let w: World;

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  let n = 0;
  for (const org of [w.btwp, w.buwp]) {
    const product = (
      await call<{ id: string }>(
        db,
        w.users.SA,
        `insert into public.products (organization_id, name, price) values ($1,'Kopi',10000) returning id`,
        [org],
      )
    )[0]!.id;
    await call(db, w.users.SA, `select public.adjust_stock($1,'stock_in',10,'Stok awal')`, [
      product,
    ]);
    await call(db, w.users.SA, 'select public.open_cash_session($1)', [org]);
    const session = (
      await call<{ r: { session_id: string } }>(
        db,
        w.users.SA,
        'select public.open_sales_session($1) as r',
        [org],
      )
    )[0]!.r.session_id;
    await call(
      db,
      w.users.SA,
      'select public.create_sale($1,$2,$3::jsonb,100000,null,p_sales_session_id => $4)',
      [
        org,
        `00000000-0000-4000-c000-${String(++n).padStart(12, '0')}`,
        JSON.stringify([{ product_id: product, quantity: 1 }]),
        session,
      ],
    );
  }
});

const list = (sub: string) =>
  call<{ organization_id: string }>(
    db,
    sub,
    `select organization_id from public.v_transactions
      where organization_id in ($1,$2) order by created_at desc, id`,
    [w.btwp, w.buwp],
  );

describe('daftar transaksi lintas organisasi', () => {
  it('Super Admin melihat transaksi semua organisasi', async () => {
    const orgs = (await list(w.users.SA)).map((r) => r.organization_id).sort();
    expect(orgs).toEqual([w.btwp, w.buwp].sort());
  });

  it('pengguna satu organisasi tidak menerima baris organisasi lain', async () => {
    const orgs = (await list(w.users.KAS)).map((r) => r.organization_id);
    expect(orgs).toEqual([w.btwp]);
  });
});
