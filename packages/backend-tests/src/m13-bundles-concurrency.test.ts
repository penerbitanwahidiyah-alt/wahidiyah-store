import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, settleAll, startRealPg } from './pg-harness';
import type { RealPg } from './pg-harness';

// Postgres sungguhan: penjualan paket serentak tidak boleh menjual melebihi stok komponen.
const SA = '00000000-0000-4000-8000-000000000001';
const KAS = '00000000-0000-4000-8000-0000000000a1'; // pos.sell, tanpa oversell

let real: RealPg;
let btwp: string;
let nasi: string;
let teh: string;
const bundles: string[] = [];

const stock = async (id: string) =>
  (await real.admin.query('select stock_qty from public.products where id=$1', [id])).rows[0]
    .stock_qty as number;

beforeAll(async () => {
  real = await startRealPg();
  await real.admin.query(`insert into auth.users (id, email) values ('${SA}','sa@example.test')`);
  await real.admin.query(
    `insert into public.profiles (id, email, full_name, role) values ('${SA}','sa@example.test','SA','super_admin')`,
  );
  btwp = (await real.admin.query(`select id from public.organizations where code='BTWP'`)).rows[0]
    .id;
  await real.admin.query(`insert into auth.users (id, email) values ('${KAS}','kas@example.test')`);
  await real.admin.query(
    `insert into public.profiles (id, email, full_name, role) values ('${KAS}','kas@example.test','Kasir','admin')`,
  );
  await real.admin.query(
    `insert into public.organization_members (user_id, organization_id, access_level, permissions)
     values ($1,$2,'manage','{pos.sell}')`,
    [KAS, btwp],
  );
  await asUser(real.pool, SA, async (c) => {
    await c.query('select public.open_cash_session($1)', [btwp]);
    await c.query('select public.open_sales_session($1)', [btwp]);
    const mk = async (name: string) =>
      (
        await c.query(
          'insert into public.products (organization_id, name, price) values ($1,$2,5000) returning id',
          [btwp, name],
        )
      ).rows[0].id as string;
    nasi = await mk('Nasi');
    teh = await mk('Teh');
    await c.query(`select public.adjust_stock($1,'stock_in',20,'Stok awal uji')`, [nasi]);
    await c.query(`select public.adjust_stock($1,'stock_in',8,'Stok awal uji')`, [teh]);
    for (const [name, order] of [
      ['Paket 1', [nasi, teh]],
      ['Paket 2', [teh, nasi]],
    ] as const) {
      const r = await c.query(
        'select public.save_bundle($1,null,$2,null,8000,$3::jsonb,true) as r',
        [btwp, name, JSON.stringify(order.map((product_id) => ({ product_id, quantity: 1 })))],
      );
      bundles.push(r.rows[0].r.bundle_id);
    }
  });
});

afterAll(async () => {
  await real?.stop();
});

describe('konkurensi nyata: paket', () => {
  it('20 penjualan serentak pada stok komponen 8: tepat 8 berhasil, tanpa deadlock', async () => {
    let seq = 0;
    const results = await settleAll(
      Array.from({ length: 20 }, (_, i) => () => {
        const key = `00000000-0000-4000-c000-${String(++seq).padStart(12, '0')}`;
        const items = [{ bundle_id: bundles[i % 2], quantity: 1 }];
        return asUser(real.pool, KAS, (c) =>
          c.query(
            "select public.create_sale($1,$2,$3::jsonb,100000,null, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)",
            [btwp, key, JSON.stringify(items)],
          ),
        );
      }),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(8);
    for (const r of results) if (!r.ok) expect(r.message).toContain('INSUFFICIENT_STOCK');
    expect([await stock(nasi), await stock(teh)]).toEqual([12, 0]);
  });
});
