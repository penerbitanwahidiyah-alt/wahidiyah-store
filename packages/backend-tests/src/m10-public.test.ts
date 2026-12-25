import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';
import { buildWorld, call } from './fixtures-sales';
import type { World } from './fixtures-sales';

let w: World;
let db: PGlite;
let teh: string;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let key = 0;
const uid = () => `00000000-0000-4000-9400-${String(++key).padStart(12, '0')}`;
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

/** Panggilan sebagai peran anon: tanpa login, tanpa JWT (seperti aplikasi mobile publik). */
const pub = async (fn: string, ...args: unknown[]): Promise<Json> => {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(',');
  const rows = await as(
    db,
    { role: 'anon' },
    async (tx) =>
      (await tx.query<{ r: Json }>(`select public.${fn}(${placeholders}) as r`, args)).rows,
  );
  return rows[0]!.r;
};
const setVis = (sub: string, k: string, v: boolean) =>
  call(db, sub, 'select public.set_visibility($1,$2)', [k, v]);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const { btwp, buwp, users } = w;
  const mk = async (org: string, name: string, price: number, active = true) =>
    (
      await db.query<{ id: string }>(
        `insert into public.products (organization_id, name, price, is_active, created_by) values ($1,$2,$3,$4,$5) returning id`,
        [org, name, price, active, users.SA],
      )
    ).rows[0]!.id;
  const kopi = await mk(btwp, 'Kopi', 7500.5);
  teh = await mk(btwp, 'Teh', 5000);
  const mati = await mk(btwp, 'Produk Mati', 1000, false);
  const kopiB = await mk(buwp, 'Kopi BUWP', 5000);
  for (const p of [kopi, teh, kopiB, mati])
    await call(db, users.SA, `select public.adjust_stock($1,'stock_in',50,'Stok awal')`, [p]);
  await call(db, users.SA, 'select public.open_cash_session($1)', [btwp]);
  await call(db, users.SA, 'select public.open_sales_session($1)', [btwp]);
  await call(db, users.SA, 'select public.open_cash_session($1)', [buwp]);
  await call(db, users.SA, 'select public.open_sales_session($1)', [buwp]);
  const sell = (org: string, sub: string, items: unknown, received: number) =>
    call<{ r: { transaction_id: string } }>(
      db,
      sub,
      "select public.create_sale($1,$2,$3::jsonb,$4,null, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid) as r",
      [org, uid(), JSON.stringify(items), received],
    ).then((x) => x[0]!.r);
  await sell(
    btwp,
    users.KAS,
    [
      { product_id: kopi, quantity: 2 },
      { product_id: teh, quantity: 1 },
    ],
    50_000,
  ); // 20.001
  const v = await sell(btwp, users.KAS, [{ product_id: teh, quantity: 2 }], 10_000); // batal
  await call(db, users.REP_A, `select public.void_sale($1,'Batal uji')`, [v.transaction_id]);
  await sell(buwp, users.REP_B, [{ product_id: kopiB, quantity: 3 }], 15_000); // 15.000
  await db.query('update public.products set stock_qty = -3 where id=$1', [teh]); // stok negatif (oversell)
  await db.query('update public.products set stock_qty = 2, low_stock_threshold = 5 where id=$1', [
    kopi,
  ]); // menipis
});

describe('seed dan pengaturan visibilitas', () => {
  it('enam kategori, semua tampil sesuai D-003', async () => {
    const r = await db.query<{ key: string; is_public: boolean }>(
      'select key, is_public from public.visibility_settings order by key',
    );
    expect(r.rows).toHaveLength(6);
    expect(r.rows.every((x) => x.is_public)).toBe(true);
  });

  it('hanya Super Admin yang dapat mengubah dan membaca; kunci tidak sah ditolak; diaudit', async () => {
    expect(await expectDbError(setVis(w.users.REP_A, 'stock_info', false))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(setVis(w.users.SA, 'kunci_liar', false))).toMatch(
      /VALIDATION_ERROR/,
    );
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query(`select public.set_visibility('stock_info', false)`),
        ),
      ),
    ).toMatch(/permission denied/i);
    expect(await call(db, w.users.REP_A, 'select 1 from public.visibility_settings')).toEqual([]);
    await setVis(w.users.SA, 'stock_info', false);
    await setVis(w.users.SA, 'stock_info', true);
    const a = await db.query<{
      old_values: { is_public: boolean };
      new_values: { is_public: boolean };
    }>(
      `select old_values, new_values from public.audit_logs where action='visibility.update' order by id`,
    );
    expect(a.rows[0]).toMatchObject({
      old_values: { is_public: true },
      new_values: { is_public: false },
    });
  });
});

describe('fungsi publik dipanggil sebagai anon (tanpa login)', () => {
  it('public_overview: kartu per organisasi dan gabungan; status kas hanya bila ringkasan keuangan tampil', async () => {
    const r = await pub('public_overview', 'all');
    expect(r.available).toBe(true);
    const by = Object.fromEntries(r.orgs.map((o: Json) => [o.code, o]));
    expect(by.BTWP).toMatchObject({
      total_sales: 20_001,
      tx_count: 1,
      items_sold: 3,
      session_status: 'open',
    });
    expect(by.BUWP).toMatchObject({ total_sales: 15_000, tx_count: 1, items_sold: 3 });
    expect(r.combined).toMatchObject({ total_sales: 35_001, tx_count: 2, items_sold: 6 });
    await setVis(w.users.SA, 'finance_summary', false);
    expect((await pub('public_overview', 'all')).orgs[0].session_status).toBeNull();
    await setVis(w.users.SA, 'finance_summary', true);
  });

  it('public_sales_summary: pembatalan dikecualikan; kode organisasi tidak peka huruf besar; gabungan = jumlah', async () => {
    const b = await pub('public_sales_summary', 'btwp', 'all');
    expect(b).toMatchObject({ available: true, total_sales: 20_001, tx_count: 1, items_sold: 3 });
    expect(b.avg_per_tx).toBe(20_001);
    const all = await pub('public_sales_summary', null, 'all');
    expect(all.total_sales).toBe(35_001);
    expect((await pub('public_sales_summary', null, 'today')).total_sales).toBe(35_001);
  });

  it('public_sales_chart: per jam untuk hari ini, per hari untuk 7d; total titik = total penjualan', async () => {
    const t = await pub('public_sales_chart', null, 'today');
    expect(t.granularity).toBe('hour');
    expect(t.points.reduce((s: number, p: Json) => s + p.total, 0)).toBe(35_001);
    expect(t.points[0].t).toMatch(/^\d{2}:00$/);
    const d = await pub('public_sales_chart', 'BTWP', '7d');
    expect(d.granularity).toBe('day');
    expect(d.points.map((p: Json) => p.t)).toContain(today);
  });

  it('public_best_sellers: urut jumlah terjual; tanpa harga modal atau ID', async () => {
    const r = await pub('public_best_sellers', null, 'all');
    expect(r.items[0]).toMatchObject({ rank: 1, product_name: 'Kopi BUWP', qty_sold: 3 });
    expect(Object.keys(r.items[0]).sort()).toEqual(['product_name', 'qty_sold', 'rank']);
  });

  it('public_stock_status: hanya status (stok negatif = habis), tanpa angka; produk nonaktif tidak tampil', async () => {
    const r = await pub('public_stock_status', 'BTWP');
    const by = Object.fromEntries(r.items.map((i: Json) => [i.product_name, i.status]));
    expect(by).toEqual({ Kopi: 'low', Teh: 'out' });
    expect(JSON.stringify(r.items)).not.toMatch(/stock_qty|[0-9]/); // tanpa angka stok sama sekali
    expect(Object.keys(r.items[0]).sort()).toEqual(['category', 'product_name', 'status']);
  });

  it('public_finance_summary: hanya tiga angka agregat', async () => {
    const r = await pub('public_finance_summary', 'BTWP', 'all');
    expect(Object.keys(r).sort()).toEqual([
      'available',
      'cash_balance',
      'expense_total',
      'sales_total',
      'updated_at',
    ]);
    expect(r.sales_total).toBe(20_001);
    expect(r.expense_total).toBe(0);
    expect(r.cash_balance).toBe(20_001 - 0); // penjualan tunai masuk kas; sale_void sudah menetralkan transaksi batal
  });

  it('public_info: organisasi dan kebijakan data', async () => {
    const r = await pub('public_info');
    expect(r.orgs.map((o: Json) => o.code)).toEqual(['BTWP', 'BUWP']);
    expect(r.policy).toMatch(/agregat/);
  });
});

describe('sakelar visibilitas berlaku langsung tanpa rilis ulang (PUB-7)', () => {
  it.each([
    ['sales_summary', 'public_sales_summary', ['BTWP', 'all']],
    ['sales_chart', 'public_sales_chart', ['BTWP', 'all']],
    ['best_sellers', 'public_best_sellers', ['BTWP', 'all']],
    ['stock_info', 'public_stock_status', ['BTWP']],
    ['finance_summary', 'public_finance_summary', ['BTWP', 'all']],
    ['org_summary', 'public_overview', ['all']],
  ])(
    '%s dimatikan: %s mengembalikan available=false tanpa data; dinyalakan kembali: tampil',
    async (k, fn, args) => {
      await setVis(w.users.SA, k, false);
      expect(await pub(fn, ...args)).toEqual({ available: false });
      await setVis(w.users.SA, k, true);
      expect((await pub(fn, ...args)).available).toBe(true);
    },
  );
});

describe('batas keamanan fungsi publik', () => {
  it('kode organisasi dan rentang tidak sah ditolak tanpa membocorkan apa pun', async () => {
    for (const [fn, args] of [
      ['public_sales_summary', ['NOPE', 'today']],
      ['public_sales_summary', ['BTWP', '999d']],
      ['public_best_sellers', [null, "'; drop table x; --"]],
      ['public_stock_status', ["BTWP' or '1'='1"]],
    ] as const) {
      expect(await expectDbError(pub(fn, ...args))).toMatch(/VALIDATION_ERROR/);
    }
  });

  it('keluaran tidak pernah memuat UUID, nama petugas, nomor struk, atau alasan pembatalan', async () => {
    const outputs = [
      await pub('public_overview', 'all'),
      await pub('public_sales_summary', null, 'all'),
      await pub('public_sales_chart', null, '7d'),
      await pub('public_best_sellers', null, 'all'),
      await pub('public_stock_status', null),
      await pub('public_finance_summary', null, 'all'),
      await pub('public_info'),
    ];
    for (const o of outputs) {
      const s = JSON.stringify(o);
      expect(s).not.toMatch(UUID);
      expect(s).not.toMatch(/created_by|Nama |BTWP-0|Batal uji|receipt|void_reason/);
    }
  });

  it('anon tanpa hak tabel; fungsi internal dan tulis tidak dapat dipanggil; anon tidak dapat membaca data langsung', async () => {
    for (const t of [
      'transactions',
      'transaction_items',
      'products',
      'cash_transactions',
      'fund_sources',
      'visibility_settings',
      'audit_logs',
      'profiles',
    ]) {
      expect(
        await expectDbError(
          as(db, { role: 'anon' }, (tx) => tx.query(`select 1 from public.${t}`)),
        ),
      ).toMatch(/permission denied/i);
    }
    for (const fn of [
      "public._public_enabled('stock_info')",
      "public._public_org('BTWP')",
      "public.fund_balance('00000000-0000-4000-8000-000000000001')",
      'public.report_sales(null, now(), now())',
      'public.dashboard_summary(null, now(), now())',
    ]) {
      expect(
        await expectDbError(as(db, { role: 'anon' }, (tx) => tx.query(`select ${fn}`))),
      ).toMatch(/permission denied/i);
    }
  });

  it('organisasi tidak aktif tidak dapat diminta; data BUWP tidak bocor ke permintaan BTWP', async () => {
    const b = await pub('public_stock_status', 'BTWP');
    expect(b.items.map((i: Json) => i.product_name)).not.toContain('Kopi BUWP');
    await db.query(`update public.organizations set is_active = false where code='BUWP'`);
    expect(await expectDbError(pub('public_sales_summary', 'BUWP', 'today'))).toMatch(
      /VALIDATION_ERROR/,
    );
    expect((await pub('public_overview', 'all')).orgs.map((o: Json) => o.code)).toEqual(['BTWP']);
    await db.query(`update public.organizations set is_active = true where code='BUWP'`);
  });
});
