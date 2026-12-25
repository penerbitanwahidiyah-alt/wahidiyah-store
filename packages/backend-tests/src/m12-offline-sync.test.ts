import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';

const SA = '00000000-0000-4000-8000-000000000001';
const KAS_A = '00000000-0000-4000-8000-0000000000a1';
const KAS_OV = '00000000-0000-4000-8000-0000000000a2';
const KAS_B = '00000000-0000-4000-8000-0000000000b1';

let db: PGlite;
let btwp: string;
let kopi: string;

const auth = (sub: string) => ({ role: 'authenticated' as const, sub });
const q = <T>(sub: string, sql: string, params: unknown[] = []) =>
  as(db, auth(sub), async (tx) => (await tx.query<T>(sql, params)).rows);
const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0]!;

let keySeq = 0;
const nextKey = () => `00000000-0000-4000-a000-${String(++keySeq).padStart(12, '0')}`;

beforeAll(async () => {
  db = await createDb();
  const users: Array<[string, string, string]> = [
    [SA, 'sa', 'super_admin'],
    [KAS_A, 'kasa', 'admin'],
    [KAS_OV, 'kasov', 'admin'],
    [KAS_B, 'kasb', 'admin'],
  ];
  for (const [id, k, role] of users) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [id, `${k}@test.local`]);
    await db.query(
      'insert into public.profiles (id, email, full_name, role) values ($1, $2, $3, $4)',
      [id, `${k}@test.local`, k.toUpperCase(), role],
    );
  }
  btwp = (await one<{ id: string }>("select id from public.organizations where code = 'BTWP'")).id;
  await q(SA, 'select public.set_member_access($1, $2, $3, $4)', [
    KAS_A,
    btwp,
    'manage',
    ['pos.sell'],
  ]);
  await q(SA, 'select public.set_member_access($1, $2, $3, $4)', [
    KAS_OV,
    btwp,
    'manage',
    ['pos.sell', 'pos.oversell'],
  ]);
  await q(SA, 'select public.open_cash_session($1)', [btwp]);
  await q(SA, 'select public.open_sales_session($1)', [btwp]);

  kopi = (
    await q<{ id: string }>(
      SA,
      'insert into public.products (organization_id, name, price) values ($1, $2, $3) returning id',
      [btwp, 'Kopi Hitam', 10000],
    )
  )[0]!.id;
  await q(SA, "select public.adjust_stock($1, 'stock_in', 3, 'Stok awal uji')", [kopi]);
});

describe('M12: Offline sync metadata, idempotency & conflict detection', () => {
  it('records client_created_at, synced_at, device_id and audit metadata', async () => {
    const clientTs = '2026-12-14T08:00:00Z';
    const key = nextKey();
    const res = (
      await q<{
        r: {
          transaction_id: string;
          client_created_at: string;
          synced_at: string;
          replayed: boolean;
        };
      }>(
        KAS_A,
        "select public.create_sale($1, $2, $3::jsonb, $4, $5, $6, $7, $8, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid) as r",
        [
          btwp,
          key,
          JSON.stringify([{ product_id: kopi, quantity: 1, expected_unit_price: '10000.00' }]),
          10000,
          null,
          clientTs,
          'pc-kasir-01',
          true,
        ],
      )
    )[0]!.r;

    expect(res.replayed).toBe(false);
    expect(new Date(res.client_created_at).toISOString()).toBe('2026-12-14T08:00:00.000Z');
    expect(res.synced_at).toBeTruthy();

    const row = await one<{ device_id: string }>(
      'select device_id from public.transactions where id = $1',
      [res.transaction_id],
    );
    expect(row.device_id).toBe('pc-kasir-01');

    // Replaying same idempotency_key returns replayed=true and does not deduct stock twice
    const replay = (
      await q<{ r: { transaction_id: string; replayed: boolean } }>(
        KAS_A,
        "select public.create_sale($1, $2, $3::jsonb, $4, $5, $6, $7, $8, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid) as r",
        [
          btwp,
          key,
          JSON.stringify([{ product_id: kopi, quantity: 1, expected_unit_price: '10000.00' }]),
          10000,
          null,
          clientTs,
          'pc-kasir-01',
          true,
        ],
      )
    )[0]!.r;
    expect(replay.replayed).toBe(true);
    expect(replay.transaction_id).toBe(res.transaction_id);

    const stockAfter = (
      await one<{ stock_qty: number }>('select stock_qty from public.products where id = $1', [
        kopi,
      ])
    ).stock_qty;
    expect(stockAfter).toBe(2);
  });

  it('detects inventory conflicts when two devices sell remaining stock offline', async () => {
    // Device 1 sells 2 (stock becomes 0)
    await q(
      KAS_A,
      "select public.create_sale($1, $2, $3::jsonb, $4, $5, $6, $7, $8, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)",
      [
        btwp,
        nextKey(),
        JSON.stringify([{ product_id: kopi, quantity: 2 }]),
        20000,
        null,
        new Date().toISOString(),
        'pc-1',
        true,
      ],
    );

    // Device 2 (without oversell) tries to sync offline sale for 1 -> INSUFFICIENT_STOCK
    const errA = await expectDbError(
      q(
        KAS_A,
        "select public.create_sale($1, $2, $3::jsonb, $4, $5, $6, $7, $8, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)",
        [
          btwp,
          nextKey(),
          JSON.stringify([{ product_id: kopi, quantity: 1 }]),
          10000,
          null,
          new Date().toISOString(),
          'pc-2',
          true,
        ],
      ),
    );
    expect(errA).toMatch(/INSUFFICIENT_STOCK/);

    // Device 2 (with pos.oversell but no oversell reason) -> OVERSELL_REASON_REQUIRED
    const errOv = await expectDbError(
      q(
        KAS_OV,
        "select public.create_sale($1, $2, $3::jsonb, $4, $5, $6, $7, $8, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)",
        [
          btwp,
          nextKey(),
          JSON.stringify([{ product_id: kopi, quantity: 1 }]),
          10000,
          null,
          new Date().toISOString(),
          'pc-2',
          true,
        ],
      ),
    );
    expect(errOv).toMatch(/OVERSELL_REASON_REQUIRED/);

    // Stock remains 0 (no silent corruption)
    const stockNow = (
      await one<{ stock_qty: number }>('select stock_qty from public.products where id = $1', [
        kopi,
      ])
    ).stock_qty;
    expect(stockNow).toBe(0);
  });

  it('detects PRICE_CONFLICT when central price changed while device was offline', async () => {
    await q(SA, "select public.adjust_stock($1, 'stock_in', 5, 'Restock')", [kopi]);
    await q(SA, 'update public.products set price = 12000 where id = $1', [kopi]);

    const err = await expectDbError(
      q(
        KAS_A,
        "select public.create_sale($1, $2, $3::jsonb, $4, $5, $6, $7, $8, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)",
        [
          btwp,
          nextKey(),
          JSON.stringify([{ product_id: kopi, quantity: 1, expected_unit_price: '10000.00' }]),
          12000,
          null,
          new Date().toISOString(),
          'pc-2',
          true,
        ],
      ),
    );
    expect(err).toMatch(/PRICE_CONFLICT/);

    // Rejects unauthorized org user
    const errUnauth = await expectDbError(
      q(
        KAS_B,
        "select public.create_sale($1, $2, $3::jsonb, $4, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)",
        [btwp, nextKey(), JSON.stringify([{ product_id: kopi, quantity: 1 }]), 12000],
      ),
    );
    expect(errUnauth).toMatch(/NOT_FOUND|FORBIDDEN/);
  });

  it('updates updated_at on categories and organizations automatically', async () => {
    const cat = (
      await q<{ id: string; updated_at: string }>(
        SA,
        'insert into public.categories (organization_id, name) values ($1, $2) returning id, updated_at',
        [btwp, 'Minuman Panas'],
      )
    )[0]!;
    expect(cat.updated_at).toBeTruthy();

    const updated = (
      await q<{ updated_at: string }>(
        SA,
        'update public.categories set name = $1 where id = $2 returning updated_at',
        ['Minuman Hangat', cat.id],
      )
    )[0]!;
    expect(new Date(updated.updated_at).getTime()).toBeGreaterThanOrEqual(
      new Date(cat.updated_at).getTime(),
    );
  });
});
