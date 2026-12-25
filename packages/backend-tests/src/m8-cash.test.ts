import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';

const SA = '00000000-0000-4000-8000-000000000001';
const CNT = '00000000-0000-4000-8000-0000000000a1'; // BTWP: cash.count
const FIN = '00000000-0000-4000-8000-0000000000a2'; // BTWP: finance.record + finance.view
const KAS = '00000000-0000-4000-8000-0000000000a3'; // BTWP: pos.sell
const VIEW = '00000000-0000-4000-8000-0000000000a4'; // BTWP view: finance.view
const KAS_B = '00000000-0000-4000-8000-0000000000b1'; // BUWP: pos.sell
const ADM_X = '00000000-0000-4000-8000-0000000000c1'; // tanpa akses

let db: PGlite;
let btwp: string;
let buwp: string;
let kopi: string;
let teh: string;
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

const auth = (sub: string) => ({ role: 'authenticated' as const, sub });
const q = <T>(sub: string, sql: string, params: unknown[] = []) =>
  as(db, auth(sub), async (tx) => (await tx.query<T>(sql, params)).rows);
const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0]!;
let keySeq = 0;
const key = () => `00000000-0000-4000-9200-${String(++keySeq).padStart(12, '0')}`;

const sessionOf = async (org: string, status = 'open') =>
  (
    await one<{ id: string }>(
      `select id from public.cash_sessions where organization_id=$1 and status=$2 order by opened_at desc limit 1`,
      [org, status],
    )
  ).id;
const open = (org: string) => q(SA, 'select public.open_cash_session($1)', [org]);
const count = async (sub: string, session: string, amount: number | null) =>
  (
    await q<{ r: { system_balance: number; difference_preview: number; counted_cash: number } }>(
      sub,
      'select public.submit_cash_count($1,$2) as r',
      [session, amount],
    )
  )[0]!.r;
const close = async (sub: string, session: string, note: string | null = null) =>
  (
    await q<{
      r: {
        system_balance: number;
        counted_cash: number;
        difference: number;
        adjustment_cash_transaction_id: string | null;
      };
    }>(sub, 'select public.close_cash_session($1,$2) as r', [session, note])
  )[0]!.r;
const sell = async (sub: string, org: string, items: unknown, received: number) => {
  // Sesi penjualan dibuka hanya selama menjual, karena kas tidak bisa ditutup selagi ia terbuka.
  const s = (
    await q<{ r: { session_id: string } }>(SA, 'select public.open_sales_session($1) as r', [org])
  )[0]!.r.session_id;
  try {
    return (
      await q<{ r: { transaction_id: string } }>(
        sub,
        'select public.create_sale($1,$2,$3::jsonb,$4,null,p_sales_session_id => $5) as r',
        [org, key(), JSON.stringify(items), received, s],
      )
    )[0]!.r;
  } finally {
    await q(SA, 'select public.close_sales_session($1)', [s]);
  }
};
const flow = async (sub: string, org: string, session: string | null = null) =>
  (
    await q<{
      r: Record<string, any> /* eslint-disable-line @typescript-eslint/no-explicit-any */ | null;
    }>(sub, 'select public.cash_flow_summary($1,$2) as r', [org, session])
  )[0]!.r;
const fund = async (org: 'BTWP' | 'BUWP', type: string) =>
  (
    await one<{ id: string }>(
      `select f.id from public.fund_sources f join public.organizations o on o.id=f.organization_id where o.code=$1 and f.source_type=$2`,
      [org, type],
    )
  ).id;
const bal = async (f: string) =>
  Number((await one<{ b: string }>('select public._fund_balance($1)::text as b', [f])).b);

beforeAll(async () => {
  db = await createDb();
  const users: Array<[string, string, string]> = [
    [SA, 'sa', 'super_admin'],
    [CNT, 'cnt', 'admin'],
    [FIN, 'fin', 'admin'],
    [KAS, 'kas', 'admin'],
    [VIEW, 'view', 'admin'],
    [KAS_B, 'kb', 'admin'],
    [ADM_X, 'x', 'admin'],
  ];
  for (const [id, k, role] of users) {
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
       ($1,$2,'manage','{cash.count}'), ($3,$2,'manage','{finance.record,finance.view}'), ($4,$2,'manage','{pos.sell}'),
       ($5,$2,'view','{finance.view}'), ($6,$7,'manage','{pos.sell}')`,
    [CNT, btwp, FIN, KAS, VIEW, KAS_B, buwp],
  );
  const mk = async (name: string, price: number) =>
    (
      await one<{ id: string }>(
        `insert into public.products (organization_id, name, price, created_by) values ($1,$2,$3,$4) returning id`,
        [btwp, name, price, SA],
      )
    ).id;
  kopi = await mk('Kopi', 7500.5);
  teh = await mk('Teh', 5000);
  for (const p of [kopi, teh])
    await q(SA, `select public.adjust_stock($1,'stock_in',100,'Stok awal uji')`, [p]);
  await open(btwp);
});

describe('submit_cash_count (CASH-5, A-1)', () => {
  it('petugas cash.count dan Super Admin dapat mengirim; kasir dan pencatat tanpa izin FORBIDDEN; non-anggota NOT_FOUND; anon ditolak', async () => {
    const s = await sessionOf(btwp);
    expect((await count(CNT, s, 100)).counted_cash).toBe(100);
    expect((await count(SA, s, 200)).counted_cash).toBe(200);
    for (const sub of [KAS, FIN, VIEW])
      expect(await expectDbError(count(sub, s, 1))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(count(ADM_X, s, 1))).toMatch(/NOT_FOUND/);
    expect(await expectDbError(count(CNT, '00000000-0000-4000-8000-00000000ffff', 1))).toMatch(
      /NOT_FOUND/,
    );
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) => tx.query('select public.submit_cash_count($1,1)', [s])),
      ),
    ).toMatch(/permission denied/i);
  });

  it.each([
    ['negatif', -1],
    ['3 desimal', 10.005],
    ['melebihi batas', 1_000_000_000_000],
    ['null', null],
  ])('nominal %s ditolak', async (_l, amount) => {
    expect(await expectDbError(count(CNT, await sessionOf(btwp), amount as number))).toMatch(
      /VALIDATION_ERROR/,
    );
  });

  it('dapat diulang (nilai terakhir dipakai), pratinjau selisih benar, tiap pengiriman diaudit', async () => {
    const s = await sessionOf(btwp);
    const r = await count(CNT, s, 50);
    expect(r).toMatchObject({ system_balance: 0, difference_preview: 50, counted_cash: 50 });
    await count(CNT, s, 0);
    const c = await one<{ counted_cash: string; counted_by: string }>(
      'select counted_cash::text, counted_by from public.cash_sessions where id=$1',
      [s],
    );
    expect(c).toEqual({ counted_cash: '0.00', counted_by: CNT });
    expect(
      Number(
        (
          await one<{ n: string }>(
            `select count(*)::text n from public.audit_logs where action='cash.count'`,
          )
        ).n,
      ),
    ).toBeGreaterThanOrEqual(4);
  });
});

describe('siklus kas penuh: buka, jual, belanja, hitung, tutup (CASH-1..CASH-8)', () => {
  let s1: string;

  it('arus kas sebelum tutup: rumus saldo akhir; modal tidak masuk hasil operasional (CASH-10)', async () => {
    s1 = await sessionOf(btwp);
    const capital = await fund('BTWP', 'initial_capital');
    await q(FIN, `select public.record_income($1,$2,1000000,$3::date,'Modal awal event')`, [
      btwp,
      capital,
      today,
    ]);
    await sell(KAS, btwp, [{ product_id: kopi, quantity: 2 }], 20_000); // 15.001
    const cat = (await one<{ id: string }>(`select id from public.expense_categories limit 1`)).id;
    await q(
      FIN,
      `select public.record_expense($1,$3::date,$2,'Belanja uji',50000,$4::jsonb,null)`,
      [btwp, cat, today, JSON.stringify([{ fund_source_id: capital, amount: 50000 }])],
    );
    const f = (await flow(FIN, btwp))!;
    expect(f.session).toMatchObject({ id: s1, status: 'open', opening_balance: 0 });
    expect(f.inflow).toMatchObject({ sales: 15001, income: 1_000_000, total: 1_015_001 });
    expect(f.outflow).toMatchObject({ expense: 50_000, total: 50_000 });
    expect(f.ending_balance).toBe(965_001); // opening + masuk - keluar
    expect(f.net_sales).toBe(15001);
    expect(f.net_expenses).toBe(50_000);
    expect(f.net_other_income).toBe(1_000_000);
    expect(f.operating_result).toBe(-34_999); // modal tidak dihitung sebagai pendapatan
  });

  it('tutup kas: hanya Super Admin; tanpa hitungan fisik COUNT_REQUIRED', async () => {
    for (const sub of [CNT, FIN, KAS])
      expect(await expectDbError(close(sub, s1))).toMatch(/FORBIDDEN/);
    await db.query(
      'update public.cash_sessions set counted_cash=null, counted_by=null, counted_at=null where id=$1',
      [s1],
    );
    expect(await expectDbError(close(SA, s1))).toMatch(/COUNT_REQUIRED/);
    expect(await expectDbError(close(SA, '00000000-0000-4000-8000-00000000ffff'))).toMatch(
      /NOT_FOUND/,
    );
    expect(
      await expectDbError(q(SA, 'select public.close_cash_session($1,$2)', [s1, 'x'.repeat(501)])),
    ).toMatch(/VALIDATION_ERROR|COUNT_REQUIRED/);
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query('select public.close_cash_session($1,null)', [s1]),
        ),
      ),
    ).toMatch(/permission denied/i);
  });

  it('uang fisik kurang Rp1.001: selisih dicatat ke selisih kas; transaksi asli tidak berubah; sesi terkunci', async () => {
    await count(CNT, s1, 964_000);
    const before = Number(
      (await one<{ n: string }>('select count(*)::text n from public.cash_transactions')).n,
    );
    const varianceFund = await fund('BTWP', 'cash_variance');
    const r = await close(SA, s1, 'Uang pecahan kurang');
    expect(r).toMatchObject({ system_balance: 965_001, counted_cash: 964_000, difference: -1001 });
    expect(r.adjustment_cash_transaction_id).toBeTruthy();
    expect(
      Number((await one<{ n: string }>('select count(*)::text n from public.cash_transactions')).n),
    ).toBe(before + 1);
    const adj = await one<{
      kind: string;
      direction: string;
      amount: string;
      cash_session_id: string;
    }>(
      'select kind::text, direction::text, amount::text, cash_session_id from public.cash_transactions where id=$1',
      [r.adjustment_cash_transaction_id],
    );
    expect(adj).toEqual({
      kind: 'count_adjustment',
      direction: 'out',
      amount: '1001.00',
      cash_session_id: s1,
    });
    expect(await bal(varianceFund)).toBe(-1001); // selisih kas boleh negatif; dana lain tidak tersentuh
    const sess = await one<{
      status: string;
      system_balance_at_close: string;
      difference: string;
      closed_by: string;
      close_note: string;
    }>(
      'select status::text, system_balance_at_close::text, difference::text, closed_by, close_note from public.cash_sessions where id=$1',
      [s1],
    );
    expect(sess).toEqual({
      status: 'closed',
      system_balance_at_close: '965001.00',
      difference: '-1001.00',
      closed_by: SA,
      close_note: 'Uang pecahan kurang',
    });
    expect(await bal(await fund('BTWP', 'initial_capital'))).toBe(950_000); // modal tidak berubah oleh selisih
    const a = await one<{ new_values: { difference: number } }>(
      `select new_values from public.audit_logs where action='cash.close' and entity_id=$1`,
      [s1],
    );
    expect(a.new_values.difference).toBe(-1001);
  });

  it('setelah tutup: penjualan, pencatatan, dan hitungan baru ditolak; menutup lagi SESSION_CLOSED', async () => {
    expect(await expectDbError(sell(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000))).toMatch(
      /SESSION_CLOSED/,
    );
    expect(
      await expectDbError(
        q(FIN, `select public.record_income($1,$2,1000,$3::date,'Setelah tutup')`, [
          btwp,
          await fund('BTWP', 'initial_capital'),
          today,
        ]),
      ),
    ).toMatch(/SESSION_CLOSED/);
    expect(await expectDbError(count(CNT, s1, 5))).toMatch(/SESSION_CLOSED/);
    expect(await expectDbError(close(SA, s1))).toMatch(/SESSION_CLOSED/);
  });

  it('ringkasan arus kas sesi tertutup menyertakan selisih; saldo awal sesi berikutnya = uang fisik', async () => {
    const f = (await flow(FIN, btwp, s1))!;
    expect(f.session).toMatchObject({
      status: 'closed',
      counted_cash: 964_000,
      system_balance_at_close: 965_001,
      difference: -1001,
    });
    expect(f.outflow.count_adjustment).toBe(1001);
    expect(f.ending_balance).toBe(964_000); // setelah penyesuaian = uang fisik
    expect(f.operating_result).toBe(-34_999); // selisih kas tidak memengaruhi hasil operasional
    const r = (await open(btwp))[0] as { open_cash_session: { opening_balance: number } };
    expect(r.open_cash_session.opening_balance).toBe(964_000);
  });

  it('uang fisik pas: tanpa adjustment; uang fisik lebih: adjustment masuk', async () => {
    const s2 = await sessionOf(btwp);
    await sell(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000);
    await count(CNT, s2, 964_000 + 5000);
    const r = await close(SA, s2);
    expect(r).toMatchObject({ difference: 0, adjustment_cash_transaction_id: null });
    const s3 = (
      (await open(btwp))[0] as {
        open_cash_session: { session_id: string; opening_balance: number };
      }
    ).open_cash_session;
    expect(s3.opening_balance).toBe(969_000);
    await count(CNT, s3.session_id, 969_000 + 700);
    const r3 = await close(SA, s3.session_id);
    expect(r3.difference).toBe(700);
    const adj = await one<{ direction: string }>(
      'select direction::text from public.cash_transactions where id=$1',
      [r3.adjustment_cash_transaction_id],
    );
    expect(adj.direction).toBe('in');
    expect(await bal(await fund('BTWP', 'cash_variance'))).toBe(-1001 + 700);
    await open(btwp);
  });

  it('invarian setiap sesi tertutup: saldo sistem = awal + mutasi non-penyesuaian; saldo akhir = uang fisik', async () => {
    const rows = (
      await db.query<{
        id: string;
        opening_balance: string;
        system_balance_at_close: string;
        counted_cash: string;
      }>(
        `select id, opening_balance::text, system_balance_at_close::text, counted_cash::text from public.cash_sessions where status='closed'`,
      )
    ).rows;
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const r of rows) {
      const m = await one<{ sys: string; all: string }>(
        `select coalesce(sum(case when kind <> 'count_adjustment' then case when direction='in' then amount else -amount end end),0)::text as sys,
                coalesce(sum(case when direction='in' then amount else -amount end),0)::text as all
           from public.cash_transactions where cash_session_id=$1`,
        [r.id],
      );
      expect(Number(r.opening_balance) + Number(m.sys)).toBe(Number(r.system_balance_at_close));
      expect(Number(r.opening_balance) + Number(m.all)).toBe(Number(r.counted_cash));
    }
  });

  it('organisasi lain tidak terpengaruh oleh tutup kas BTWP', async () => {
    await open(buwp);
    expect(
      (
        await one<{ n: string }>(
          `select count(*)::text n from public.cash_sessions where organization_id=$1 and status='closed'`,
          [buwp],
        )
      ).n,
    ).toBe('0');
  });
});

describe('cash_flow_summary: otorisasi', () => {
  it('kasir FORBIDDEN, non-anggota NOT_FOUND, pemegang finance.view dan pencatat dapat membaca; sesi tidak dikenal null', async () => {
    expect(await expectDbError(flow(KAS, btwp))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(flow(ADM_X, btwp))).toMatch(/NOT_FOUND/);
    expect(await expectDbError(flow(FIN, buwp))).toMatch(/NOT_FOUND/);
    expect(await flow(VIEW, btwp)).not.toBeNull();
    expect(await flow(FIN, btwp, '00000000-0000-4000-8000-00000000ffff')).toBeNull();
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query('select public.cash_flow_summary($1,null)', [btwp]),
        ),
      ),
    ).toMatch(/permission denied/i);
  });

  it('v_cash_sessions: pelaku bernama; kasir tidak melihat sesi', async () => {
    const rows = await q<{ closed_by_name: string | null; counted_by_name: string | null }>(
      FIN,
      `select closed_by_name, counted_by_name from public.v_cash_sessions where status='closed' limit 1`,
    );
    expect(rows[0]).toEqual({ closed_by_name: 'Nama sa', counted_by_name: expect.any(String) });
    expect(await q(KAS, 'select 1 from public.v_cash_sessions')).toEqual([]);
  });
});

describe('dashboard_summary (DASH-1..DASH-7)', () => {
  const dash = async (
    sub: string,
    org: string | null,
    from = '2000-01-01T00:00:00Z',
    to = '2100-01-01T00:00:00Z',
  ) =>
    (
      await q<{
        r: Record<string, any>; /* eslint-disable-line @typescript-eslint/no-explicit-any */
      }>(sub, 'select public.dashboard_summary($1,$2,$3) as r', [org, from, to])
    )[0]!.r;

  it('penjualan: total, jumlah transaksi, barang terjual, pembatalan dikecualikan; terlaris terurut; harian dalam WIB; terbaru', async () => {
    const t = await sell(KAS, btwp, [{ product_id: teh, quantity: 4 }], 20_000);
    await q(SA, `select public.void_sale($1,'Batal uji dashboard')`, [t.transaction_id]);
    const d = await dash(KAS, btwp);
    const completed = await one<{ total: string; n: string; items: string }>(
      `select coalesce(sum(total_amount),0)::text total, count(*)::text n, coalesce((select sum(quantity) from public.transaction_items i join public.transactions t2 on t2.id=i.transaction_id where t2.status='completed' and t2.organization_id=$1),0)::text items from public.transactions where status='completed' and organization_id=$1`,
      [btwp],
    );
    expect(d.sales).toMatchObject({
      total: Number(completed.total),
      tx_count: Number(completed.n),
      items_sold: Number(completed.items),
      voided_count: 1,
    });
    expect(d.best_sellers[0].qty).toBeGreaterThanOrEqual(
      d.best_sellers[d.best_sellers.length - 1].qty,
    );
    expect(d.daily.map((x: { day: string }) => x.day)).toContain(today);
    expect(d.recent.length).toBeGreaterThan(0);
    expect(d.recent[0].created_at >= d.recent[d.recent.length - 1].created_at).toBe(true);
  });

  it('rentang waktu menyaring penjualan', async () => {
    const d = await dash(KAS, btwp, '2000-01-01T00:00:00Z', '2000-01-02T00:00:00Z');
    expect(d.sales).toMatchObject({ total: 0, tx_count: 0, items_sold: 0 });
    expect(d.daily).toEqual([]);
  });

  it('keuangan hanya untuk yang berhak: kasir null; pencatat dan Super Admin melihat pengeluaran bersih dan saldo kas', async () => {
    const k = await dash(KAS, btwp);
    expect(k).toMatchObject({ finance_visible: false, expenses_net: null, cash_balance: null });
    const f = await dash(FIN, btwp);
    expect(f.finance_visible).toBe(true);
    expect(f.expenses_net).toBe(50_000);
    const raw = await one<{ b: string }>(
      `select coalesce(sum(case when direction='in' then amount else -amount end),0)::text b from public.cash_transactions where organization_id=$1`,
      [btwp],
    );
    expect(f.cash_balance).toBe(Number(raw.b));
  });

  it('gabungan hanya Super Admin; non-anggota NOT_FOUND; organisasi lain terisolasi; anon ditolak', async () => {
    expect(await expectDbError(dash(FIN, null))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(dash(ADM_X, btwp))).toMatch(/NOT_FOUND/);
    expect(await expectDbError(dash(KAS, buwp))).toMatch(/NOT_FOUND/);
    const b = await dash(KAS_B, buwp);
    expect(b.sales).toMatchObject({ total: 0, tx_count: 0 });
    const all = await dash(SA, null);
    const one_ = await dash(SA, btwp);
    expect(all.sales.total).toBe(one_.sales.total);
    expect(all.finance_visible).toBe(true);
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query('select public.dashboard_summary($1,now(),now())', [btwp]),
        ),
      ),
    ).toMatch(/permission denied/i);
  });
});
