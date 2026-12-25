import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';

const SA = '00000000-0000-4000-8000-000000000001';
const KAS = '00000000-0000-4000-8000-0000000000a1'; // BTWP: pos.sell (tanpa finance.view)
const KAS_OV = '00000000-0000-4000-8000-0000000000a2'; // BTWP: pos.sell + pos.oversell
const MGR = '00000000-0000-4000-8000-0000000000a3'; // BTWP: product.manage + pos.void
const KAS_B = '00000000-0000-4000-8000-0000000000b1'; // BUWP: pos.sell + product.manage

let db: PGlite;
let btwp: string;
let buwp: string;
let nasi: string; // 15000
let esteh: string; // 8000
let kerupuk: string; // 2000
let mati: string; // nonaktif
let kopiB: string; // BUWP
let paket: string;

const q = <T>(sub: string, sql: string, params: unknown[] = []) =>
  as(db, { role: 'authenticated', sub }, async (tx) => (await tx.query<T>(sql, params)).rows);
const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0]!;
const count = async (table: string) =>
  Number((await one<{ n: string }>(`select count(*)::text as n from public.${table}`)).n);
const stock = async (p: string) =>
  (await one<{ s: number }>('select stock_qty as s from public.products where id=$1', [p])).s;
const setStock = async (p: string, target: number) => {
  const delta = target - (await stock(p));
  if (delta !== 0)
    await q(SA, `select public.adjust_stock($1,'adjustment',$2,'Penyesuaian uji')`, [p, delta]);
};

let keySeq = 0;
const nextKey = () => `00000000-0000-4000-b000-${String(++keySeq).padStart(12, '0')}`;

type Sale = {
  transaction_id: string;
  total_amount: number;
  change_amount: number;
  has_oversell: boolean;
  replayed: boolean;
  items: Array<{ product_id: string; quantity: number }>;
  bundles: Array<{
    bundle_name: string;
    unit_price: number;
    quantity: number;
    subtotal: number;
    components: Array<{ product_name: string; total_quantity: number }>;
  }>;
};

const sell = async (
  items: unknown[],
  opts: {
    sub?: string;
    received?: number;
    key?: string;
    reason?: string;
    validate?: boolean;
  } = {},
) =>
  (
    await q<{ r: Sale }>(
      opts.sub ?? KAS,
      "select public.create_sale($1,$2,$3::jsonb,$4,$5,null,null,$6, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid) as r",
      [
        btwp,
        opts.key ?? nextKey(),
        JSON.stringify(items),
        opts.received ?? 1_000_000,
        opts.reason ?? null,
        opts.validate ?? false,
      ],
    )
  )[0]!.r;

const save = async (
  components: Array<[string, number]>,
  opts: {
    sub?: string;
    org?: string;
    id?: string | null;
    name?: string;
    sku?: string | null;
    price?: number;
    active?: boolean;
  } = {},
) =>
  (
    await q<{ r: { bundle_id: string } }>(
      opts.sub ?? MGR,
      'select public.save_bundle($1,$2,$3,$4,$5,$6::jsonb,$7) as r',
      [
        opts.org ?? btwp,
        opts.id ?? null,
        opts.name ?? 'Paket Hemat A',
        opts.sku ?? null,
        opts.price ?? 20000,
        JSON.stringify(components.map(([product_id, quantity]) => ({ product_id, quantity }))),
        opts.active ?? true,
      ],
    )
  )[0]!.r.bundle_id;

const standard = (): Array<[string, number]> => [
  [nasi, 1],
  [esteh, 1],
];
const snapshotOf = (components: Array<[string, number]>) =>
  components.map(([product_id, quantity]) => ({ product_id, quantity }));

const state = async () => ({
  tx: await count('transactions'),
  items: await count('transaction_items'),
  bundleItems: await count('transaction_bundle_items'),
  bundleComps: await count('transaction_bundle_components'),
  mv: await count('stock_movements'),
  ct: await count('cash_transactions'),
  stock: [await stock(nasi), await stock(esteh), await stock(kerupuk)],
});

beforeAll(async () => {
  db = await createDb();
  for (const [id, k, role] of [
    [SA, 'sa', 'super_admin'],
    [KAS, 'kas', 'admin'],
    [KAS_OV, 'ov', 'admin'],
    [MGR, 'mgr', 'admin'],
    [KAS_B, 'kb', 'admin'],
  ]) {
    await db.query('insert into auth.users (id, email) values ($1,$2)', [id, `${k}@example.test`]);
    await db.query(
      'insert into public.profiles (id, email, full_name, role) values ($1,$2,$3,$4)',
      [id, `${k}@example.test`, `Nama ${k}`, role],
    );
  }
  btwp = (await one<{ id: string }>(`select id from public.organizations where code='BTWP'`)).id;
  buwp = (await one<{ id: string }>(`select id from public.organizations where code='BUWP'`)).id;
  await db.query(
    `insert into public.organization_members (user_id, organization_id, access_level, permissions) values
       ($1,$2,'manage','{pos.sell}'), ($3,$2,'manage','{pos.sell,pos.oversell}'),
       ($4,$2,'manage','{product.manage,pos.void}'), ($5,$6,'manage','{pos.sell,product.manage}')`,
    [KAS, btwp, KAS_OV, MGR, KAS_B, buwp],
  );
  const mk = async (org: string, name: string, price: number, active = true) =>
    (
      await one<{ id: string }>(
        `insert into public.products (organization_id, name, price, is_active, created_by) values ($1,$2,$3,$4,$5) returning id`,
        [org, name, price, active, SA],
      )
    ).id;
  nasi = await mk(btwp, 'Nasi Ayam', 15000);
  esteh = await mk(btwp, 'Es Teh', 8000);
  kerupuk = await mk(btwp, 'Kerupuk', 2000);
  mati = await mk(btwp, 'Menu Lama', 5000, false);
  kopiB = await mk(buwp, 'Kopi BUWP', 5000);
  await q(SA, 'select public.open_cash_session($1)', [btwp]);
  await q(SA, 'select public.open_sales_session($1)', [btwp]);
  await setStock(nasi, 20);
  await setStock(esteh, 8);
  await setStock(kerupuk, 50);
});

describe('definisi paket', () => {
  it('membuat paket dan mencatat audit', async () => {
    paket = await save(standard(), { sku: 'PKT-A' });
    expect(await count('bundle_components')).toBe(2);
    const audit = await one<{ n: string }>(
      `select count(*)::text as n from public.audit_logs where action='bundle.create'`,
    );
    expect(audit.n).toBe('1');
  });

  it.each([
    ['satu komponen', () => [[nasi, 1]]],
    [
      'produk ganda',
      () => [
        [nasi, 1],
        [nasi, 2],
      ],
    ],
    [
      'kuantitas nol',
      () => [
        [nasi, 0],
        [esteh, 1],
      ],
    ],
    [
      'kuantitas pecahan',
      () => [
        [nasi, 1.5],
        [esteh, 1],
      ],
    ],
    [
      'produk organisasi lain',
      () => [
        [nasi, 1],
        [kopiB, 1],
      ],
    ],
  ])('menolak %s', async (_label, comps) => {
    const msg = await expectDbError(save(comps() as Array<[string, number]>, { name: 'Salah' }));
    expect(msg).toContain('VALIDATION_ERROR');
  });

  it('menolak komponen nonaktif pada paket aktif, harga nol, nama dan SKU ganda', async () => {
    expect(
      await expectDbError(
        save(
          [
            [nasi, 1],
            [mati, 1],
          ],
          { name: 'Lama' },
        ),
      ),
    ).toContain('PRODUCT_INACTIVE');
    expect(await expectDbError(save(standard(), { name: 'Gratis', price: 0 }))).toContain(
      'VALIDATION_ERROR',
    );
    expect(await expectDbError(save(standard(), { name: 'paket hemat a' }))).toContain('CONFLICT');
    expect(await expectDbError(save(standard(), { name: 'Lain', sku: 'pkt-a' }))).toContain(
      'CONFLICT',
    );
  });

  it('menolak tanpa izin product.manage, lintas organisasi, dan tulis langsung', async () => {
    expect(await expectDbError(save(standard(), { sub: KAS, name: 'X' }))).toContain('FORBIDDEN');
    expect(await expectDbError(save(standard(), { sub: KAS_B, name: 'X' }))).toContain('NOT_FOUND');
    expect(
      await expectDbError(q(KAS_B, 'select public.set_bundle_active($1,false)', [paket])),
    ).toContain('NOT_FOUND');
    expect(await q(KAS_B, 'select id from public.bundles')).toHaveLength(0);
    expect(await expectDbError(q(MGR, 'update public.bundles set price = 1'))).toContain(
      'permission denied',
    );
    expect(await expectDbError(q(MGR, 'delete from public.bundle_components'))).toContain(
      'permission denied',
    );
  });
});

describe('create_sale dengan paket', () => {
  it('menjual satu lalu tiga paket: stok komponen turun, harga dari database (kasir tanpa finance.view)', async () => {
    const one_ = await sell([{ bundle_id: paket, quantity: 1, price: 1, unit_price: 1 }]);
    expect(one_.total_amount).toBe(20000);
    expect([await stock(nasi), await stock(esteh)]).toEqual([19, 7]);
    await setStock(nasi, 20);
    await setStock(esteh, 8);

    const sale = await sell([{ bundle_id: paket, quantity: 3 }], { received: 100_000 });
    expect(sale).toMatchObject({ total_amount: 60000, change_amount: 40000, items: [] });
    expect(sale.bundles).toHaveLength(1);
    expect(sale.bundles[0]).toMatchObject({
      bundle_name: 'Paket Hemat A',
      quantity: 3,
      subtotal: 60000,
    });
    expect(sale.bundles[0]!.components.map((c) => [c.product_name, c.total_quantity])).toEqual([
      ['Es Teh', 3],
      ['Nasi Ayam', 3],
    ]);
    expect([await stock(nasi), await stock(esteh)]).toEqual([17, 5]);
    const view = await q<{ item_count: number }>(
      KAS,
      'select item_count from public.v_transactions where id=$1',
      [sale.transaction_id],
    );
    expect(view[0]!.item_count).toBe(3);
  });

  it('produk satuan dan paket yang berbagi stok: total benar, satu pergerakan per produk', async () => {
    const sale = await sell([
      { product_id: nasi, quantity: 2 },
      { bundle_id: paket, quantity: 1 },
    ]);
    expect(sale.total_amount).toBe(50000);
    const moves = (
      await db.query<{ product_id: string; quantity_delta: number }>(
        'select product_id, quantity_delta from public.stock_movements where transaction_id=$1',
        [sale.transaction_id],
      )
    ).rows;
    expect(moves).toHaveLength(2);
    expect(moves.find((m) => m.product_id === nasi)!.quantity_delta).toBe(-3);
  });

  it('stok salah satu komponen kurang: seluruh transaksi batal tanpa sisa', async () => {
    await setStock(nasi, 20);
    await setStock(esteh, 2);
    const before = await state();
    const msg = await expectDbError(
      sell([
        { product_id: kerupuk, quantity: 1 },
        { bundle_id: paket, quantity: 3 },
      ]),
    );
    expect(msg).toContain('INSUFFICIENT_STOCK');
    expect(await state()).toEqual(before);
  });

  it('kebutuhan gabungan satuan + paket diperiksa sebagai satu jumlah', async () => {
    await setStock(esteh, 3);
    expect(
      await expectDbError(
        sell([
          { product_id: esteh, quantity: 2 },
          { bundle_id: paket, quantity: 2 },
        ]),
      ),
    ).toContain('INSUFFICIENT_STOCK');
  });

  it('oversell hanya dengan izin dan alasan', async () => {
    await setStock(esteh, 0);
    expect(
      await expectDbError(sell([{ bundle_id: paket, quantity: 1 }], { sub: KAS_OV })),
    ).toContain('OVERSELL_REASON_REQUIRED');
    const sale = await sell([{ bundle_id: paket, quantity: 1 }], {
      sub: KAS_OV,
      reason: 'Stok fisik tersedia',
    });
    expect(sale.has_oversell).toBe(true);
    expect(await stock(esteh)).toBe(-1);
    await setStock(esteh, 30);
  });

  it('idempotency: pengulangan tidak mengurangi stok lagi', async () => {
    const key = nextKey();
    const first = await sell([{ bundle_id: paket, quantity: 1 }], { key });
    const after = await state();
    const again = await sell([{ bundle_id: paket, quantity: 1 }], { key });
    expect(again).toMatchObject({ transaction_id: first.transaction_id, replayed: true });
    expect(await state()).toEqual(after);
  });

  it('konflik harga dan komposisi ditolak; tidak ada yang tersimpan', async () => {
    const before = await state();
    const line = {
      bundle_id: paket,
      quantity: 1,
      expected_unit_price: '19000.00',
      expected_components: snapshotOf(standard()),
    };
    expect(await expectDbError(sell([line], { validate: true }))).toContain('PRICE_CONFLICT');
    const stale = {
      bundle_id: paket,
      quantity: 1,
      expected_components: snapshotOf([
        [nasi, 2],
        [esteh, 1],
      ]),
    };
    expect(await expectDbError(sell([stale]))).toContain('BUNDLE_CHANGED');
    expect(await state()).toEqual(before);
    const fresh = await sell([{ ...line, expected_unit_price: '20000.00' }], { validate: true });
    expect(fresh.total_amount).toBe(20000);
  });

  it('paket nonaktif, paket organisasi lain, dan komponen nonaktif ditolak', async () => {
    await q(MGR, 'select public.set_bundle_active($1,false)', [paket]);
    expect(await expectDbError(sell([{ bundle_id: paket, quantity: 1 }]))).toContain(
      'BUNDLE_INACTIVE',
    );
    await q(MGR, 'select public.set_bundle_active($1,true)', [paket]);
    const asing = await save(
      [
        [kopiB, 1],
        [await mkB(), 1],
      ],
      {
        sub: KAS_B,
        org: buwp,
        name: 'Paket BUWP',
      },
    );
    expect(await expectDbError(sell([{ bundle_id: asing, quantity: 1 }]))).toContain(
      'BUNDLE_INACTIVE',
    );
    await db.query('update public.products set is_active=false where id=$1', [esteh]);
    expect(await expectDbError(sell([{ bundle_id: paket, quantity: 1 }]))).toContain(
      'PRODUCT_INACTIVE',
    );
    await db.query('update public.products set is_active=true where id=$1', [esteh]);
  });
});

async function mkB() {
  return (
    await one<{ id: string }>(
      `insert into public.products (organization_id, name, price, created_by) values ($1,'Roti BUWP',3000,$2) returning id`,
      [buwp, SA],
    )
  ).id;
}

describe('void_sale dan snapshot', () => {
  it('pembatalan setelah komposisi diubah dan paket dinonaktifkan memulihkan jumlah asli, sekali saja', async () => {
    await setStock(nasi, 20);
    await setStock(esteh, 20);
    await setStock(kerupuk, 50);
    const sale = await sell([{ bundle_id: paket, quantity: 2 }]);

    await save(
      [
        [nasi, 3],
        [kerupuk, 5],
      ],
      { id: paket, price: 30000, active: false, name: 'Paket Baru' },
    );
    await q(MGR, `select public.void_sale($1,'Salah input kasir')`, [sale.transaction_id]);
    expect([await stock(nasi), await stock(esteh), await stock(kerupuk)]).toEqual([20, 20, 50]);
    expect(
      await expectDbError(
        q(MGR, `select public.void_sale($1,'Salah input kasir')`, [sale.transaction_id]),
      ),
    ).toContain('ALREADY_REVERSED');
    expect([await stock(nasi), await stock(esteh)]).toEqual([20, 20]);

    const snap = await one<{ bundle_name: string; subtotal: string }>(
      'select bundle_name, subtotal::text from public.transaction_bundle_items where transaction_id=$1',
      [sale.transaction_id],
    );
    expect(snap).toEqual({ bundle_name: 'Paket Hemat A', subtotal: '40000.00' });
  });

  it('snapshot tidak dapat diubah atau dihapus', async () => {
    expect(
      await expectDbError(db.query('update public.transaction_bundle_items set quantity = 9')),
    ).toContain('LEDGER_IMMUTABLE');
    expect(
      await expectDbError(db.query('delete from public.transaction_bundle_components')),
    ).toContain('LEDGER_IMMUTABLE');
  });
});

describe('laporan', () => {
  it('pendapatan paket dihitung sekali; komponen tidak muncul sebagai penjualan produk', async () => {
    await save(standard(), { id: paket, name: 'Paket Hemat A', price: 20000 });
    const r = (
      await q<{
        r: {
          summary: { total: number; items_sold: number };
          best_sellers: Array<{ product_name: string; revenue: number }>;
          by_category: Array<{ category: string; revenue: number }>;
        };
      }>(
        SA,
        `select public.report_sales($1, now() - interval '1 day', now() + interval '1 day') as r`,
        [btwp],
      )
    )[0]!.r;
    const sum = (rows: Array<{ revenue: number }>) => rows.reduce((s, x) => s + x.revenue, 0);
    expect(sum(r.best_sellers)).toBe(r.summary.total);
    expect(sum(r.by_category)).toBe(r.summary.total);
    expect(r.by_category.map((c) => c.category)).toContain('Paket Bundling');
    const cash = await one<{ n: string }>(
      `select sum(case when direction='in' then amount else -amount end)::text as n
         from public.cash_transactions where kind in ('sale','sale_void') and organization_id=$1`,
      [btwp],
    );
    expect(Number(cash.n)).toBe(r.summary.total);
    const d = (
      await q<{ r: { sales: { total: number; items_sold: number } } }>(
        SA,
        `select public.dashboard_summary($1, now() - interval '1 day', now() + interval '1 day') as r`,
        [btwp],
      )
    )[0]!.r;
    expect(d.sales).toMatchObject({ total: r.summary.total, items_sold: r.summary.items_sold });
  });
});
