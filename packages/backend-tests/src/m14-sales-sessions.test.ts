import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, call } from './fixtures-sales';
import type { World } from './fixtures-sales';
import { as, createDb, expectDbError } from './harness';

let db: PGlite;
let w: World;
let kopi: string;
let cashId: string;
let salesId: string;
let seq = 0;
const key = () => `00000000-0000-4000-b000-${String(++seq).padStart(12, '0')}`;
const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0]!;

type Sale = { transaction_id: string; sales_session_id: string; cash_session_id: string };
const sell = async (sub: string, session: string | null, org = w.btwp, idem = key(), qty = 1) =>
  (
    await call<{ r: Sale }>(
      db,
      sub,
      'select public.create_sale($1,$2,$3::jsonb,100000,null,p_sales_session_id => $4) as r',
      [org, idem, JSON.stringify([{ product_id: kopi, quantity: qty }]), session],
    )
  )[0]!.r;
const openSales = async (sub = w.users.SA, org = w.btwp) =>
  (
    await call<{ r: { session_id: string } }>(
      db,
      sub,
      'select public.open_sales_session($1) as r',
      [org],
    )
  )[0]!.r.session_id;
const closeSales = (id: string, sub = w.users.SA) =>
  call(db, sub, 'select public.close_sales_session($1)', [id]);
const report = async (sub: string, id: string) =>
  (
    await call<{
      r: {
        session: Record<string, unknown>;
        summary: Record<string, number>;
        transactions: Array<{ id: string; status: string }>;
        cashiers: Array<{ cashier_name: string; tx_count: number; total: number }>;
      };
    }>(db, sub, 'select public.report_sales_session($1) as r', [id])
  )[0]!.r;

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  kopi = (
    await call<{ id: string }>(
      db,
      w.users.SA,
      `insert into public.products (organization_id, name, price) values ($1,'Kopi',10000) returning id`,
      [w.btwp],
    )
  )[0]!.id;
  await call(db, w.users.SA, `select public.adjust_stock($1,'stock_in',100,'Stok awal')`, [kopi]);
});

describe('siklus sesi penjualan', () => {
  it('tidak dapat dibuka tanpa sesi kas terbuka', async () => {
    expect(await expectDbError(openSales())).toMatch(/^SESSION_CLOSED/);
  });

  it('hanya Super Admin yang membuka; dibuka setelah kas terbuka', async () => {
    await call(db, w.users.SA, 'select public.open_cash_session($1)', [w.btwp]);
    cashId = (
      await one<{ id: string }>(
        `select id from public.cash_sessions where organization_id=$1 and status='open'`,
        [w.btwp],
      )
    ).id;
    expect(await expectDbError(sell(w.users.KAS, null))).toMatch(/SALES_SESSION_CLOSED/);
    for (const sub of [w.users.KAS, w.users.REP_A]) {
      expect(await expectDbError(openSales(sub))).toMatch(/FORBIDDEN/);
    }
    salesId = await openSales();
  });

  it('hanya satu sesi terbuka per organisasi', async () => {
    expect(await expectDbError(openSales())).toMatch(/SALES_SESSION_ALREADY_OPEN/);
  });

  it('semua kasir melihat sesi yang sama dan penjualan menyimpan kedua id', async () => {
    for (const sub of [w.users.KAS, w.users.REP_A]) {
      const st = (
        await call<{ r: { sales_session_id: string; sales_status: string } }>(
          db,
          sub,
          'select public.current_session_status($1) as r',
          [w.btwp],
        )
      )[0]!.r;
      expect(st.sales_session_id).toBe(salesId);
      const sale = await sell(sub, salesId);
      expect(sale.sales_session_id).toBe(salesId);
      expect(sale.cash_session_id).toBe(cashId);
    }
  });

  it('tanpa id sesi atau dengan id organisasi lain ditolak', async () => {
    expect(await expectDbError(sell(w.users.KAS, null))).toMatch(/SALES_SESSION_REQUIRED/);
    await call(db, w.users.SA, 'select public.open_cash_session($1)', [w.buwp]);
    const other = await openSales(w.users.SA, w.buwp);
    expect(await expectDbError(sell(w.users.KAS, other))).toMatch(/SALES_SESSION_REQUIRED/);
  });

  it('kas tidak dapat ditutup selama sesi penjualan terbuka', async () => {
    await call(db, w.users.SA, 'select public.submit_cash_count($1,0)', [cashId]);
    expect(
      await expectDbError(
        call(db, w.users.SA, 'select public.close_cash_session($1,null)', [cashId]),
      ),
    ).toMatch(/SALES_SESSION_OPEN/);
    const c = await one<{ status: string }>('select status from public.cash_sessions where id=$1', [
      cashId,
    ]);
    expect(c.status).toBe('open');
  });
});

describe('penutupan, offline, dan integritas', () => {
  let oldSales: string;
  let replayKey: string;
  let firstTxn: string;

  it('menutup sesi penjualan membiarkan kas terbuka; penjualan terblokir', async () => {
    replayKey = key();
    firstTxn = (await sell(w.users.KAS, salesId, w.btwp, replayKey)).transaction_id;
    expect(await expectDbError(closeSales(salesId, w.users.KAS))).toMatch(/FORBIDDEN/);
    await closeSales(salesId);
    oldSales = salesId;
    const c = await one<{ status: string }>('select status from public.cash_sessions where id=$1', [
      cashId,
    ]);
    expect(c.status).toBe('open');
    expect(await expectDbError(sell(w.users.KAS, oldSales))).toMatch(/SALES_SESSION_CLOSED/);
  });

  it('sinkronisasi ulang penjualan yang sudah diterima tetap aman setelah sesi ditutup', async () => {
    expect((await sell(w.users.KAS, oldSales, w.btwp, replayKey)).transaction_id).toBe(firstTxn);
  });

  it('penjualan offline dari sesi lama tidak dipindahkan ke sesi baru', async () => {
    salesId = await openSales();
    const before = await one<{ n: number }>('select count(*)::int n from public.transactions');
    expect(await expectDbError(sell(w.users.KAS, oldSales))).toMatch(/SALES_SESSION_CLOSED/);
    const after = await one<{ n: number }>('select count(*)::int n from public.transactions');
    expect(after.n).toBe(before.n);
  });

  it('sesi tertutup tidak dapat dibuka lagi, diubah, atau dihapus', async () => {
    expect(await expectDbError(closeSales(oldSales))).toMatch(/SALES_SESSION_CLOSED/);
    expect(
      await expectDbError(
        db.query(
          `update public.sales_sessions set status='open', closed_by=null, closed_at=null where id=$1`,
          [oldSales],
        ),
      ),
    ).toMatch(/LEDGER_IMMUTABLE/);
    expect(
      await expectDbError(db.query('delete from public.sales_sessions where id=$1', [oldSales])),
    ).toMatch(/LEDGER_IMMUTABLE/);
    expect(
      await expectDbError(
        as(db, { role: 'authenticated', sub: w.users.SA }, (tx) =>
          tx.query('delete from public.sales_sessions where id=$1', [oldSales]),
        ),
      ),
    ).toMatch(/permission denied/);
  });

  it('referensi sesi transaksi tidak dapat diubah dan tetap ada setelah void', async () => {
    expect(
      await expectDbError(
        db.query('update public.transactions set sales_session_id=$1 where id=$2', [
          salesId,
          firstTxn,
        ]),
      ),
    ).toMatch(/LEDGER_IMMUTABLE/);
    await call(db, w.users.SA, `select public.void_sale($1,'Salah input')`, [firstTxn]);
    const t = await one<{ sales_session_id: string; status: string }>(
      'select sales_session_id, status from public.transactions where id=$1',
      [firstTxn],
    );
    expect(t.sales_session_id).toBe(oldSales);
    expect(t.status).toBe('voided');
  });

  it('transaksi historis tanpa sesi penjualan tetap ada dan dapat dibatalkan', async () => {
    const sale = await sell(w.users.KAS, salesId);
    // Tiru baris sebelum migrasi: matikan penjaga sebentar lalu kosongkan kolomnya.
    await db.exec('alter table public.transactions disable trigger transactions_guard_update');
    await db.query('update public.transactions set sales_session_id=null where id=$1', [
      sale.transaction_id,
    ]);
    await db.exec('alter table public.transactions enable trigger transactions_guard_update');
    await call(db, w.users.SA, `select public.void_sale($1,'Data lama')`, [sale.transaction_id]);
    const t = await one<{ sales_session_id: string | null; status: string }>(
      'select sales_session_id, status from public.transactions where id=$1',
      [sale.transaction_id],
    );
    expect(t.sales_session_id).toBeNull();
    expect(t.status).toBe('voided');
  });

  it('kas dapat ditutup setelah sesi penjualan ditutup', async () => {
    await closeSales(salesId);
    await call(db, w.users.SA, 'select public.submit_cash_count($1,0)', [cashId]);
    await call(db, w.users.SA, 'select public.close_cash_session($1,null)', [cashId]);
    const c = await one<{ status: string }>('select status from public.cash_sessions where id=$1', [
      cashId,
    ]);
    expect(c.status).toBe('closed');
  });
});

describe('laporan dan isolasi', () => {
  let a: string;
  let b: string;
  let voided: string;

  beforeAll(async () => {
    await call(db, w.users.SA, 'select public.open_cash_session($1)', [w.btwp]);
    a = await openSales();
    await sell(w.users.KAS, a, w.btwp, key(), 2);
    await sell(w.users.REP_A, a);
    voided = (await sell(w.users.KAS, a, w.btwp, key(), 5)).transaction_id;
    await call(db, w.users.SA, `select public.void_sale($1,'Batal uji')`, [voided]);
    await closeSales(a);
    b = await openSales();
    await sell(w.users.KAS, b, w.btwp, key(), 7);
  });

  it('dihitung dari sesi penjualan yang tepat, bukan dari sesi kas', async () => {
    const r = await report(w.users.REP_A, a);
    expect(r.summary).toEqual({
      net_sales: 30000,
      tx_count: 2,
      items_sold: 3,
      voided_count: 1,
      voided_total: 50000,
    });
    expect(r.transactions).toHaveLength(3);
    expect(r.cashiers).toEqual([
      { cashier_id: w.users.KAS, cashier_name: 'Nama KAS', tx_count: 1, total: 20000 },
      { cashier_id: w.users.REP_A, cashier_name: 'Nama REP_A', tx_count: 1, total: 10000 },
    ]);
    expect(r.session.status).toBe('closed');
    expect(r.session.closed_by_name).toBe('Nama SA');
    expect((await report(w.users.SA, b)).summary.net_sales).toBe(70000);
  });

  it('butuh report.view dan tidak bocor ke organisasi lain', async () => {
    expect(await expectDbError(report(w.users.KAS, a))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(report(w.users.REP_B, a))).toMatch(/NOT_FOUND/);
    const rows = await call(
      db,
      w.users.REP_B,
      'select id from public.v_sales_sessions where id=$1',
      [a],
    );
    expect(rows).toHaveLength(0);
    expect(
      await call(db, w.users.KAS, 'select id from public.v_sales_sessions where id=$1', [a]),
    ).toHaveLength(0);
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query('select public.open_sales_session($1)', [w.btwp]),
        ),
      ),
    ).toMatch(/permission denied/);
  });
});
