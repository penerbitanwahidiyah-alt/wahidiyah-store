import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';
import { buildWorld, call } from './fixtures-sales';
import type { World } from './fixtures-sales';

let w: World;
let db: PGlite;
let kopi: string;
let teh: string;
let kategoriId: string;
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const FROM = '2000-01-01T00:00:00Z';
const TO = '2000-06-01T00:00:00Z'; // rentang valid tetapi kosong
const NOW_FROM = new Date(Date.now() - 2 * 86400e3).toISOString();
const NOW_TO = new Date(Date.now() + 2 * 86400e3).toISOString();
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let key = 0;
const uid = () => `00000000-0000-4000-9300-${String(++key).padStart(12, '0')}`;

const sales = async (sub: string, org: string | null, from = NOW_FROM, to = NOW_TO) =>
  (
    await call<{ r: Json }>(db, sub, 'select public.report_sales($1,$2,$3) as r', [org, from, to])
  )[0]!.r;
const fin = async (sub: string, org: string | null, from = today, to = today) =>
  (
    await call<{ r: Json }>(db, sub, 'select public.report_finance($1,$2::date,$3::date) as r', [
      org,
      from,
      to,
    ])
  )[0]!.r;
const inv = async (sub: string, org: string | null, from = NOW_FROM, to = NOW_TO) =>
  (
    await call<{ r: Json }>(db, sub, 'select public.report_inventory($1,$2,$3) as r', [
      org,
      from,
      to,
    ])
  )[0]!.r;
const sell = (org: string, sub: string, items: unknown, received: number) =>
  call<{ r: { transaction_id: string } }>(
    db,
    sub,
    "select public.create_sale($1,$2,$3::jsonb,$4,null, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid) as r",
    [org, uid(), JSON.stringify(items), received],
  ).then((x) => x[0]!.r);

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const { btwp, buwp, users } = w;
  kategoriId = (
    await db.query<{ id: string }>(
      `insert into public.categories (organization_id, name, created_by) values ($1,'Minuman',$2) returning id`,
      [btwp, users.SA],
    )
  ).rows[0]!.id;
  const mk = async (org: string, name: string, price: number, cat: string | null) =>
    (
      await db.query<{ id: string }>(
        `insert into public.products (organization_id, name, price, category_id, created_by) values ($1,$2,$3,$4,$5) returning id`,
        [org, name, price, cat, users.SA],
      )
    ).rows[0]!.id;
  kopi = await mk(btwp, 'Kopi', 7500.5, kategoriId);
  teh = await mk(btwp, 'Teh', 5000, null);
  const kopiB = await mk(buwp, 'Kopi BUWP', 5000, null);
  for (const p of [kopi, teh, kopiB])
    await call(db, users.SA, `select public.adjust_stock($1,'stock_in',50,'Stok awal')`, [p]);
  await call(db, users.SA, 'select public.open_cash_session($1)', [btwp]);
  await call(db, users.SA, 'select public.open_sales_session($1)', [btwp]);
  await call(db, users.SA, 'select public.open_cash_session($1)', [buwp]);
  await call(db, users.SA, 'select public.open_sales_session($1)', [buwp]);
  // BTWP: dua penjualan selesai + satu dibatalkan
  await sell(
    btwp,
    users.KAS,
    [
      { product_id: kopi, quantity: 2 },
      { product_id: teh, quantity: 1 },
    ],
    50_000,
  ); // 20.001
  await sell(btwp, users.KAS, [{ product_id: teh, quantity: 3 }], 20_000); // 15.000
  const v = await sell(btwp, users.KAS, [{ product_id: kopi, quantity: 1 }], 10_000); // 7.500,50 -> batal
  await call(db, users.REP_A, `select public.void_sale($1,'Pembeli batal')`, [v.transaction_id]);
  await sell(buwp, users.REP_B, [{ product_id: kopiB, quantity: 2 }], 10_000); // 10.000 (BUWP)
  // keuangan BTWP
  const fund = async (code: string, type: string) =>
    (
      await db.query<{ id: string }>(
        `select f.id from public.fund_sources f join public.organizations o on o.id=f.organization_id where o.code=$1 and f.source_type=$2`,
        [code, type],
      )
    ).rows[0]!.id;
  const capital = await fund('BTWP', 'initial_capital');
  await call(db, users.REP_A, `select public.record_income($1,$2,1000000,$3::date,'Modal awal')`, [
    btwp,
    capital,
    today,
  ]);
  const cat = (
    await db.query<{ id: string }>(
      `select id from public.expense_categories where name='Transportasi'`,
    )
  ).rows[0]!.id;
  const e1 = (
    await call<{ r: { cash_transaction_id: string } }>(
      db,
      users.REP_A,
      `select public.record_expense($1,$2::date,$3,'Ongkos A',50000,$4::jsonb,null) as r`,
      [btwp, today, cat, JSON.stringify([{ fund_source_id: capital, amount: 50_000 }])],
    )
  )[0]!.r;
  await call(
    db,
    users.REP_A,
    `select public.record_expense($1,$2::date,$3,'Ongkos B',30000,$4::jsonb,null)`,
    [btwp, today, cat, JSON.stringify([{ fund_source_id: capital, amount: 30_000 }])],
  );
  await call(db, users.REP_A, `select public.reverse_cash_transaction($1,'Salah nominal')`, [
    e1.cash_transaction_id,
  ]); // Ongkos A dibalik
});

describe('report_sales (RPT-1)', () => {
  it('ringkasan, per hari, terlaris, per kategori, dan transaksi dibatalkan benar', async () => {
    const r = await sales(w.users.REP_A, w.btwp);
    expect(r.summary).toMatchObject({
      total: 35_001,
      tx_count: 2,
      items_sold: 6,
      voided_count: 1,
      voided_total: 7500.5,
    });
    expect(r.summary.avg_per_tx).toBeCloseTo(17_500.5, 2);
    expect(r.daily.map((d: { day: string }) => d.day)).toContain(today);
    expect(r.best_sellers[0]).toMatchObject({ product_name: 'Teh', qty: 4, revenue: 20_000 }); // Teh 1+3 > Kopi 2
    const cats = Object.fromEntries(
      r.by_category.map((c: { category: string; revenue: number }) => [c.category, c.revenue]),
    );
    expect(cats).toEqual({ Minuman: 15_001, 'Tanpa kategori': 20_000 });
    expect(r.voided).toHaveLength(1);
    expect(r.voided[0]).toMatchObject({ void_reason: 'Pembeli batal' });
  });

  it('rentang kosong menghasilkan nol; rentang tidak valid ditolak (dari>=sampai, >366 hari, sama)', async () => {
    const empty = await sales(w.users.REP_A, w.btwp, FROM, TO);
    expect(empty.summary).toMatchObject({ total: 0, tx_count: 0 });
    expect(empty.daily).toEqual([]);
    for (const [from, to] of [
      [NOW_TO, NOW_FROM],
      [FROM, '2002-01-01T00:00:00Z'],
      [NOW_FROM, NOW_FROM],
    ]) {
      expect(await expectDbError(sales(w.users.REP_A, w.btwp, from, to))).toMatch(
        /VALIDATION_ERROR/,
      );
    }
  });

  it('otorisasi: tanpa report.view FORBIDDEN; non-anggota dan organisasi lain NOT_FOUND; gabungan hanya Super Admin; anon ditolak', async () => {
    expect(await expectDbError(sales(w.users.KAS, w.btwp))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(sales(w.users.X, w.btwp))).toMatch(/NOT_FOUND/);
    expect(await expectDbError(sales(w.users.REP_B, w.btwp))).toMatch(/NOT_FOUND/);
    expect(await expectDbError(sales(w.users.REP_A, null))).toMatch(/FORBIDDEN/);
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query('select public.report_sales($1,$2,$3)', [w.btwp, NOW_FROM, NOW_TO]),
        ),
      ),
    ).toMatch(/permission denied/i);
  });

  it('gabungan = jumlah organisasi (tanpa penghitungan ganda); BUWP terisolasi', async () => {
    const all = await sales(w.users.SA, null);
    const a = await sales(w.users.REP_A, w.btwp);
    const b = await sales(w.users.REP_B, w.buwp);
    expect(b.summary).toMatchObject({ total: 10_000, tx_count: 1 });
    expect(all.summary.total).toBe(a.summary.total + b.summary.total);
    expect(all.summary.tx_count).toBe(a.summary.tx_count + b.summary.tx_count);
    expect(b.best_sellers.map((x: { product_name: string }) => x.product_name)).toEqual([
      'Kopi BUWP',
    ]);
  });
});

describe('report_finance (RPT-2..RPT-4)', () => {
  it('modal TERPISAH dari pendapatan; hasil operasional = penjualan bersih - pengeluaran bersih; pembalikan menetralkan', async () => {
    const r = await fin(w.users.REP_A, w.btwp);
    expect(r.sales_net).toBe(35_001);
    expect(r.expenses_net).toBe(30_000); // 50.000 dibalik, tersisa 30.000
    expect(r.operating_result).toBe(5_001);
    expect(r.cash_variance).toBe(0);
    const income = Object.fromEntries(
      r.income_by_type.map((i: { source_type: string; net: number }) => [i.source_type, i.net]),
    );
    expect(income).toEqual({ initial_capital: 1_000_000 }); // modal tidak masuk hasil operasional
    const cats = Object.fromEntries(
      r.expenses_by_category.map((c: { category: string; net: number }) => [c.category, c.net]),
    );
    expect(cats).toEqual({ Transportasi: 30_000 }); // pembalikan dikaitkan ke kategori asal
  });

  it('daftar pengeluaran menandai yang dibalik; sumber dana dan sesi kas tercantum; dana bersama muncul sekali', async () => {
    const r = await fin(w.users.REP_A, w.btwp);
    const byDesc = Object.fromEntries(
      r.expenses.map((e: { description: string; reversed: boolean }) => [
        e.description,
        e.reversed,
      ]),
    );
    expect(byDesc).toEqual({ 'Ongkos A': true, 'Ongkos B': false });
    expect(r.expenses_by_fund[0]).toMatchObject({ fund: 'Modal Awal BTWP', net: 30_000 });
    expect(r.sessions).toHaveLength(1);
    expect(r.fund_balances.filter((f: { shared: boolean }) => f.shared)).toHaveLength(3);
    const capital = r.fund_balances.find((f: { name: string }) => f.name === 'Modal Awal BTWP');
    expect(capital.balance).toBe(970_000);
    expect(r.expenses[0].created_by_name).toBe('Nama REP_A');
  });

  it('otorisasi: report.view saja tidak cukup untuk keuangan; Super Admin gabungan menjumlahkan', async () => {
    expect(await expectDbError(fin(w.users.REP_NOFIN, w.btwp))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(fin(w.users.KAS, w.btwp))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(fin(w.users.X, w.btwp))).toMatch(/NOT_FOUND/);
    expect(await expectDbError(fin(w.users.REP_A, null))).toMatch(/FORBIDDEN/);
    const all = await fin(w.users.SA, null);
    expect(all.sales_net).toBe(45_001);
    expect(await expectDbError(fin(w.users.REP_A, w.btwp, '2025-01-01', today))).toMatch(
      /VALIDATION_ERROR/,
    ); // > 366 hari
  });
});

describe('report_inventory (RPT-5)', () => {
  it('stok, status, total pergerakan, dan daftar selisih stok (oversell)', async () => {
    await db.query('update public.products set stock_qty = -2 where id=$1', [teh]);
    const r = await inv(w.users.REP_A, w.btwp);
    const teh_ = r.items.find((i: { product_name: string }) => i.product_name === 'Teh');
    expect(teh_).toMatchObject({ stock_qty: -2, status: 'out', organization: 'BTWP' });
    expect(r.deficits).toEqual([{ product_name: 'Teh', stock_qty: -2 }]);
    const moves = Object.fromEntries(
      r.movement_totals.map((m: { movement_type: string; qty: number }) => [
        m.movement_type,
        m.qty,
      ]),
    );
    expect(moves.sale).toBeLessThan(0);
    expect(moves.void_return).toBeGreaterThan(0);
    expect(moves.stock_in).toBeGreaterThan(0);
    expect(await expectDbError(inv(w.users.KAS, w.btwp))).toMatch(/FORBIDDEN/);
    const all = await inv(w.users.SA, null);
    expect(all.items.map((i: { organization: string }) => i.organization)).toEqual(
      expect.arrayContaining(['BTWP', 'BUWP']),
    );
  });
});

describe('batas tanggal WIB pada daftar sesi kas (deterministik, tidak bergantung jam)', () => {
  it('sesi dibuka 16.30 UTC masuk hari WIB yang sama; sesi 17.30 UTC masuk hari WIB berikutnya', async () => {
    const ins = (opened: string, closed: string) =>
      db.query(
        `insert into public.cash_sessions (organization_id, status, opening_balance, opened_by, opened_at, counted_cash, counted_by, counted_at, system_balance_at_close, difference, closed_by, closed_at)
         values ($1,'closed',0,$2,$3,0,$2,$4,0,0,$2,$4) returning id`,
        [w.buwp, w.users.SA, opened, closed],
      );
    const s1 = (await ins('2026-01-10T10:00:00Z', '2026-01-10T16:30:00Z')).rows[0] as {
      id: string;
    }; // 17.00-23.30 WIB, 10 Jan
    const s2 = (await ins('2026-01-10T17:30:00Z', '2026-01-10T18:00:00Z')).rows[0] as {
      id: string;
    }; // 00.30-01.00 WIB, 11 Jan
    const ids = async (day: string) =>
      ((await fin(w.users.SA, w.buwp, day, day)).sessions as Array<{ session_id: string }>).map(
        (x) => x.session_id,
      );
    const d10 = await ids('2026-01-10');
    const d11 = await ids('2026-01-11');
    expect(d10).toContain(s1.id);
    expect(d10).not.toContain(s2.id);
    expect(d11).toContain(s2.id);
    expect(d11).not.toContain(s1.id);
  });
});
