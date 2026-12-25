import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';

const SA = '00000000-0000-4000-8000-000000000001';
const FIN_A = '00000000-0000-4000-8000-0000000000a1'; // BTWP manage: finance.record + finance.view
const REC_A = '00000000-0000-4000-8000-0000000000a2'; // BTWP manage: finance.record saja
const VIEW_A = '00000000-0000-4000-8000-0000000000a3'; // BTWP view: finance.view
const KAS = '00000000-0000-4000-8000-0000000000a4'; // BTWP manage: pos.sell saja
const FIN_B = '00000000-0000-4000-8000-0000000000b1'; // BUWP manage: finance.record + finance.view
const FIN_AB = '00000000-0000-4000-8000-0000000000e1'; // BTWP + BUWP manage: finance.record
const ADM_X = '00000000-0000-4000-8000-0000000000c1'; // tanpa akses
const OFF = '00000000-0000-4000-8000-0000000000d1'; // nonaktif (finance.record BTWP)

let db: PGlite;
let btwp: string;
let buwp: string;
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

const auth = (sub: string) => ({ role: 'authenticated' as const, sub });
const q = <T>(sub: string, sql: string, params: unknown[] = []) =>
  as(db, auth(sub), async (tx) => (await tx.query<T>(sql, params)).rows);
const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0]!;

async function fund(org: 'BTWP' | 'BUWP' | null, type: string): Promise<string> {
  const r =
    org === null
      ? await one<{ id: string }>(
          `select id from public.fund_sources where organization_id is null and source_type=$1`,
          [type],
        )
      : await one<{ id: string }>(
          `select f.id from public.fund_sources f join public.organizations o on o.id=f.organization_id where o.code=$1 and f.source_type=$2`,
          [org, type],
        );
  return r.id;
}
const bal = async (fundId: string) =>
  Number((await one<{ b: string }>('select public._fund_balance($1)::text as b', [fundId])).b);
const countOf = async (table: string) =>
  Number((await one<{ n: string }>(`select count(*)::text as n from public.${table}`)).n);

type R = Record<string, unknown>;
const income = async (
  sub: string,
  org: string,
  fundId: string,
  amount: number,
  desc = 'Setoran uji',
  date = today,
) =>
  (
    await q<{ r: R }>(sub, 'select public.record_income($1,$2,$3,$4::date,$5) as r', [
      org,
      fundId,
      amount,
      date,
      desc,
    ])
  )[0]!.r;

let categoryId: string;
const expense = async (
  sub: string,
  org: string,
  amount: number,
  allocs: unknown,
  opts: { cat?: string | null; desc?: string; date?: string; receipt?: string | null } = {},
) =>
  (
    await q<{
      r: {
        cash_transaction_id: string;
        allocations: Array<{ fund_source_id: string; amount: number; fund_balance_after: number }>;
      };
    }>(sub, 'select public.record_expense($1,$2::date,$3,$4,$5,$6::jsonb,$7) as r', [
      org,
      opts.date ?? today,
      opts.cat === undefined ? categoryId : opts.cat,
      opts.desc ?? 'Belanja uji',
      amount,
      JSON.stringify(allocs),
      opts.receipt ?? null,
    ])
  )[0]!.r;
const reverse = async (sub: string, id: string, reason = 'Salah catat') =>
  (await q<{ r: R }>(sub, 'select public.reverse_cash_transaction($1,$2) as r', [id, reason]))[0]!
    .r;

async function sessionId(orgId: string): Promise<string> {
  return (
    await one<{ id: string }>(
      `select id from public.cash_sessions where organization_id=$1 and status='open'`,
      [orgId],
    )
  ).id;
}
const fixtureProducts: Record<string, string> = {};
async function fixtureProduct(orgId: string): Promise<string> {
  if (!fixtureProducts[orgId]) {
    fixtureProducts[orgId] = (
      await one<{ id: string }>(
        `insert into public.products (organization_id, name, price, created_by) values ($1,'Produk fixture',1000,$2) returning id`,
        [orgId, SA],
      )
    ).id;
  }
  return fixtureProducts[orgId]!;
}
let receiptSeq = 0;
/** Transaksi penjualan minimal yang valid (item + total) sebagai rujukan buku besar kas, lewat superuser. */
async function mkTxn(
  client: { query: PGlite['query'] },
  orgId: string,
  amount: number,
  session: string,
): Promise<string> {
  // Catatan: PGlite satu koneksi; produk fixture dan sesi disiapkan SEBELUM transaksi dibuka.
  const product = fixtureProducts[orgId]!;
  const id = (
    await client.query<{ id: string }>(
      `insert into public.transactions (organization_id, cash_session_id, sales_session_id, receipt_no, idempotency_key, total_amount, amount_received, change_amount, created_by)
       values ($1,$2,(select id from public.sales_sessions where organization_id=$1 and status='open'),$3,gen_random_uuid(),$4,$4,0,$5) returning id`,
      [orgId, session, `FIX-${++receiptSeq}`, amount, SA],
    )
  ).rows[0]!.id;
  await client.query(
    `insert into public.transaction_items (transaction_id, organization_id, product_id, product_name, unit_price, quantity, subtotal)
     values ($1,$2,$3,'Produk fixture',$4,1,$4)`,
    [id, orgId, product, amount],
  );
  return id;
}
/** Insert transaksi butuh sesi penjualan terbuka: buka sementara bila belum ada. */
async function withSalesSession<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
  await db.query(
    `insert into public.sales_sessions (organization_id, cash_session_id, opened_by)
     select c.organization_id, c.id, $2 from public.cash_sessions c
      where c.organization_id=$1 and c.status='open'
        and not exists (select 1 from public.sales_sessions s where s.organization_id=$1 and s.status='open')`,
    [orgId, SA],
  );
  try {
    return await fn();
  } finally {
    await db.query(
      `update public.sales_sessions set status='closed', closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [orgId, SA],
    );
  }
}
/** Fixture penjualan lewat superuser: hasil penjualan masuk ke sumber dana sales_proceeds. */
async function seedSale(orgId: string, orgCode: 'BTWP' | 'BUWP', amount: number): Promise<string> {
  const sales = await fund(orgCode, 'sales_proceeds');
  const session = await sessionId(orgId);
  await fixtureProduct(orgId);
  return withSalesSession(orgId, () =>
    db.transaction(async (tx) => {
      const txn = await mkTxn(tx, orgId, amount, session);
      const ct = (
        await tx.query<{ id: string }>(
          `insert into public.cash_transactions (organization_id,cash_session_id,kind,direction,amount,occurred_on,transaction_id,created_by)
       values ($1,$2,'sale','in',$3,current_date,$4,$5) returning id`,
          [orgId, session, amount, txn, SA],
        )
      ).rows[0]!.id;
      await tx.query(
        `insert into public.cash_transaction_allocations (cash_transaction_id,fund_source_id,amount) values ($1,$2,$3)`,
        [ct, sales, amount],
      );
      return ct;
    }),
  );
}
const tryCommit = async (
  fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<void>,
) => expectDbError(db.transaction(fn));

beforeAll(async () => {
  db = await createDb();
  const users: Array<[string, string, string, boolean]> = [
    [SA, 'sa', 'super_admin', true],
    [FIN_A, 'fa', 'admin', true],
    [REC_A, 'ra', 'admin', true],
    [VIEW_A, 'va', 'admin', true],
    [KAS, 'kas', 'admin', true],
    [FIN_B, 'fb', 'admin', true],
    [FIN_AB, 'fab', 'admin', true],
    [ADM_X, 'x', 'admin', true],
    [OFF, 'off', 'admin', false],
  ];
  for (const [id, key, role, active] of users) {
    await db.query('insert into auth.users (id, email) values ($1,$2)', [
      id,
      `${key}@example.test`,
    ]);
    await db.query(
      'insert into public.profiles (id, email, full_name, role, is_active) values ($1,$2,$3,$4,$5)',
      [id, `${key}@example.test`, `Nama ${key}`, role, active],
    );
  }
  btwp = (await one<{ id: string }>(`select id from public.organizations where code='BTWP'`)).id;
  buwp = (await one<{ id: string }>(`select id from public.organizations where code='BUWP'`)).id;
  await db.query(
    `insert into public.organization_members (user_id, organization_id, access_level, permissions) values
       ($1,$2,'manage','{finance.record,finance.view}'), ($3,$2,'manage','{finance.record}'),
       ($4,$2,'view','{finance.view}'), ($5,$2,'manage','{pos.sell}'),
       ($6,$7,'manage','{finance.record,finance.view}'),
       ($8,$2,'manage','{finance.record}'), ($8,$7,'manage','{finance.record}'),
       ($9,$2,'manage','{finance.record}')`,
    [FIN_A, btwp, REC_A, VIEW_A, KAS, FIN_B, buwp, FIN_AB, OFF],
  );
  categoryId = (
    await one<{ id: string }>(`select id from public.expense_categories where name='Transportasi'`)
  ).id;
});

describe('seed konfigurasi dan constraint tabel', () => {
  it('sumber dana: 5 per organisasi + 3 dana bersama; kategori pengeluaran awal sesuai brief', async () => {
    expect(await countOf('fund_sources')).toBe(13);
    const shared = await db.query<{ source_type: string }>(
      `select source_type from public.fund_sources where organization_id is null order by source_type`,
    );
    expect(shared.rows.map((r) => r.source_type).sort()).toEqual([
      'additional_funds',
      'initial_capital',
      'other_income',
    ]);
    const cats = await db.query<{ name: string }>(
      'select name from public.expense_categories order by sort_order',
    );
    expect(cats.rows.map((r) => r.name)).toEqual([
      'Makan dan minum petugas kasir',
      'Transportasi',
      'Perlengkapan operasional',
      'Pembelian produk',
      'Peralatan',
      'Lainnya',
    ]);
  });

  it('satu sumber dana per (cakupan, jenis), termasuk cakupan bersama; sales_proceeds dan cash_variance wajib per organisasi', async () => {
    expect(
      await expectDbError(
        db.query(
          `insert into public.fund_sources (organization_id, source_type, name) values (null,'initial_capital','Ganda')`,
        ),
      ),
    ).toMatch(/fund_sources_scope_type_key/);
    expect(
      await expectDbError(
        db.query(
          `insert into public.fund_sources (organization_id, source_type, name) values ($1,'initial_capital','Ganda')`,
          [btwp],
        ),
      ),
    ).toMatch(/fund_sources_scope_type_key/);
    expect(
      await expectDbError(
        db.query(
          `insert into public.fund_sources (organization_id, source_type, name) values (null,'sales_proceeds','Bersama')`,
        ),
      ),
    ).toMatch(/scope_valid/);
    expect(
      await expectDbError(
        db.query(
          `insert into public.fund_sources (organization_id, source_type, name) values (null,'cash_variance','Bersama')`,
        ),
      ),
    ).toMatch(/scope_valid/);
  });

  it('constraint sesi kas: saldo awal tidak negatif; sesi tertutup harus lengkap', async () => {
    expect(
      await expectDbError(
        db.query(
          `insert into public.cash_sessions (organization_id, opening_balance, opened_by) values ($1,-1,$2)`,
          [btwp, SA],
        ),
      ),
    ).toMatch(/opening_nonneg/);
    await db
      .query(
        `insert into public.cash_sessions (organization_id, opening_balance, opened_by, status, closed_by, closed_at) values ($1,0,$2,'closed',$2,now())`,
        [btwp, SA],
      )
      .then(
        () => {
          throw new Error('seharusnya gagal');
        },
        (e: Error) => expect(e.message).toMatch(/closed_complete/),
      );
  });
});

describe('open_cash_session (hanya Super Admin)', () => {
  it('Admin ditolak, organisasi tak dikenal NOT_FOUND, anon ditolak', async () => {
    expect(await expectDbError(q(FIN_A, 'select public.open_cash_session($1)', [btwp]))).toMatch(
      /FORBIDDEN/,
    );
    expect(
      await expectDbError(
        q(SA, 'select public.open_cash_session($1)', ['00000000-0000-4000-8000-00000000ffff']),
      ),
    ).toMatch(/NOT_FOUND/);
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) => tx.query('select public.open_cash_session($1)', [btwp])),
      ),
    ).toMatch(/permission denied/i);
  });

  it('sebelum dibuka: status tertutup dan pencatatan ditolak SESSION_CLOSED', async () => {
    const st = (
      await q<{ s: { status: string } }>(KAS, 'select public.current_session_status($1) as s', [
        btwp,
      ])
    )[0]!.s;
    expect(st).toMatchObject({ status: 'closed', session_id: null });
    expect(
      await expectDbError(income(FIN_A, btwp, await fund('BTWP', 'initial_capital'), 1000)),
    ).toMatch(/SESSION_CLOSED/);
    expect(
      await expectDbError(
        expense(FIN_A, btwp, 1000, [
          { fund_source_id: await fund('BTWP', 'initial_capital'), amount: 1000 },
        ]),
      ),
    ).toMatch(/SESSION_CLOSED/);
  });

  it('Super Admin membuka sesi: saldo awal 0, tercatat di audit; membuka lagi ditolak', async () => {
    const r = (
      await q<{ r: { session_id: string; opening_balance: number } }>(
        SA,
        'select public.open_cash_session($1) as r',
        [btwp],
      )
    )[0]!.r;
    expect(r.opening_balance).toBe(0);
    expect(await expectDbError(q(SA, 'select public.open_cash_session($1)', [btwp]))).toMatch(
      /SESSION_ALREADY_OPEN/,
    );
    const a = await one<{ actor_id: string; organization_id: string }>(
      `select actor_id, organization_id from public.audit_logs where action='cash.open'`,
    );
    expect(a).toMatchObject({ actor_id: SA, organization_id: btwp });
  });

  it('status sesi terbuka tampil untuk kasir tanpa membuka saldo; non-anggota NOT_FOUND', async () => {
    const st = (
      await q<{ s: Record<string, unknown> }>(
        KAS,
        'select public.current_session_status($1) as s',
        [btwp],
      )
    )[0]!.s;
    expect(st.status).toBe('open');
    expect(Object.keys(st).sort()).toEqual([
      'opened_at',
      'sales_opened_at',
      'sales_session_id',
      'sales_status',
      'session_id',
      'status',
    ]);
    expect(
      await expectDbError(q(ADM_X, 'select public.current_session_status($1)', [btwp])),
    ).toMatch(/NOT_FOUND/);
  });

  it('saldo awal sesi baru = uang fisik sesi tertutup sebelumnya; organisasi lain tidak terpengaruh', async () => {
    await q(SA, 'select public.open_cash_session($1)', [buwp]);
    await db.query(
      `update public.cash_sessions set status='closed', counted_cash=120000, counted_by=$2, counted_at=now(),
              system_balance_at_close=125000, difference=-5000, closed_by=$2, closed_at=now() where organization_id=$1`,
      [buwp, SA],
    );
    const r = (
      await q<{ r: { opening_balance: number } }>(SA, 'select public.open_cash_session($1) as r', [
        buwp,
      ])
    )[0]!.r;
    expect(r.opening_balance).toBe(120000);
    const b = await one<{ opening_balance: string }>(
      `select opening_balance::text from public.cash_sessions where organization_id=$1 and status='open'`,
      [btwp],
    );
    expect(b.opening_balance).toBe('0.00');
  });

  it('satu sesi terbuka per organisasi dijaga indeks parsial', async () => {
    expect(
      await expectDbError(
        db.query(
          `insert into public.cash_sessions (organization_id, opening_balance, opened_by) values ($1,0,$2)`,
          [btwp, SA],
        ),
      ),
    ).toMatch(/cash_sessions_one_open_key/);
  });
});

describe('record_income: modal dan pemasukan bukan pendapatan (BR-1)', () => {
  it('pencatat BTWP (finance.record) mencatat modal awal; saldo, header, dan sesi benar', async () => {
    const r = (await income(
      REC_A,
      btwp,
      await fund('BTWP', 'initial_capital'),
      1_000_000,
      'Modal awal event',
    )) as { cash_transaction_id: string; fund_balance_after: number };
    expect(r.fund_balance_after).toBe(1_000_000);
    const h = await one<{
      kind: string;
      direction: string;
      amount: string;
      organization_id: string;
      created_by: string;
      cash_session_id: string;
    }>(
      `select kind::text, direction::text, amount::text, organization_id, created_by, cash_session_id from public.cash_transactions where id=$1`,
      [r.cash_transaction_id],
    );
    expect(h).toMatchObject({
      kind: 'income',
      direction: 'in',
      amount: '1000000.00',
      organization_id: btwp,
      created_by: REC_A,
    });
    expect(h.cash_session_id).toBe(await sessionId(btwp));
  });

  it('modal tidak pernah menjadi penjualan: hasil penjualan tetap 0 dan tidak ada header sale', async () => {
    expect(await bal(await fund('BTWP', 'sales_proceeds'))).toBe(0);
    expect(await countOf(`cash_transactions where kind = 'sale'`)).toBe(0);
  });

  it.each([
    ['dana tambahan', 'additional_funds', 200_000],
    ['pemasukan lain', 'other_income', 50_000],
  ])('mencatat %s', async (_l, type, amount) => {
    const f = await fund('BTWP', type);
    expect(
      ((await income(FIN_A, btwp, f, amount, 'Tambahan uji')) as { fund_balance_after: number })
        .fund_balance_after,
    ).toBe(amount);
  });

  it.each([
    ['nol', 0],
    ['negatif', -5],
    ['3 desimal', 1.005],
    ['melebihi maksimum', 1_000_000_000_000],
  ])('nominal %s ditolak', async (_l, amount) => {
    const before = await countOf('cash_transactions');
    expect(
      await expectDbError(income(FIN_A, btwp, await fund('BTWP', 'initial_capital'), amount)),
    ).toMatch(/VALIDATION_ERROR/);
    expect(await countOf('cash_transactions')).toBe(before);
  });

  it('tanggal lebih dari 1 hari ke depan, deskripsi pendek, dan nominal null ditolak', async () => {
    const f = await fund('BTWP', 'initial_capital');
    const future = new Date(Date.now() + 10 * 86400e3).toISOString().slice(0, 10);
    expect(await expectDbError(income(FIN_A, btwp, f, 1000, 'Valid', future))).toMatch(
      /VALIDATION_ERROR/,
    );
    expect(await expectDbError(income(FIN_A, btwp, f, 1000, 'ab'))).toMatch(/VALIDATION_ERROR/);
    expect(
      await expectDbError(
        q(FIN_A, 'select public.record_income($1,$2,null,$3::date,$4)', [btwp, f, today, 'Valid']),
      ),
    ).toMatch(/VALIDATION_ERROR/);
  });

  it('sumber dana tidak sah: hasil penjualan, selisih kas, organisasi lain, tidak aktif, tidak dikenal', async () => {
    for (const f of [
      await fund('BTWP', 'sales_proceeds'),
      await fund('BTWP', 'cash_variance'),
      await fund('BUWP', 'initial_capital'),
      '00000000-0000-4000-8000-00000000ffff',
    ]) {
      expect(await expectDbError(income(FIN_A, btwp, f, 1000))).toMatch(/FUND_NOT_ALLOWED/);
    }
    const f = await fund('BTWP', 'other_income');
    await db.query('update public.fund_sources set is_active=false where id=$1', [f]);
    expect(await expectDbError(income(FIN_A, btwp, f, 1000))).toMatch(/FUND_NOT_ALLOWED/);
    await db.query('update public.fund_sources set is_active=true where id=$1', [f]);
  });

  it('otorisasi: kasir dan akses view FORBIDDEN; tanpa akses, nonaktif, dan organisasi lain NOT_FOUND', async () => {
    const f = await fund('BTWP', 'initial_capital');
    expect(await expectDbError(income(KAS, btwp, f, 1000))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(income(VIEW_A, btwp, f, 1000))).toMatch(/FORBIDDEN/);
    for (const sub of [ADM_X, OFF, FIN_B])
      expect(await expectDbError(income(sub, btwp, f, 1000))).toMatch(/NOT_FOUND/);
  });

  it('dana bersama (Q-1): hanya yang berizin di SEMUA organisasi atau Super Admin; header dimiliki organisasi pemegang kas (D-012)', async () => {
    const shared = await fund(null, 'initial_capital');
    expect(await expectDbError(income(REC_A, btwp, shared, 500_000))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(income(FIN_B, buwp, shared, 500_000))).toMatch(/FORBIDDEN/);
    const r = (await income(FIN_AB, btwp, shared, 500_000, 'Modal bersama patungan')) as {
      cash_transaction_id: string;
    };
    const h = await one<{ organization_id: string }>(
      'select organization_id from public.cash_transactions where id=$1',
      [r.cash_transaction_id],
    );
    expect(h.organization_id).toBe(btwp);
    expect(await bal(shared)).toBe(500_000);
    await income(SA, buwp, shared, 100_000, 'Tambahan dari BUWP');
    expect(await bal(shared)).toBe(600_000);
  });

  it('audit finance.income tercatat dengan jenis sumber dan nominal', async () => {
    const a = await one<{ new_values: { source_type: string; amount: number } }>(
      `select new_values from public.audit_logs where action='finance.income' order by id limit 1`,
    );
    expect(a.new_values).toMatchObject({ source_type: 'initial_capital', amount: 1_000_000 });
  });
});

describe('record_expense: multi sumber dana (FUND-3..FUND-6)', () => {
  let capital: string;
  let sales: string;
  let shared: string;
  let additional: string;
  let prdExpense: string;

  beforeAll(async () => {
    capital = await fund('BTWP', 'initial_capital');
    sales = await fund('BTWP', 'sales_proceeds');
    shared = await fund(null, 'initial_capital');
    additional = await fund('BTWP', 'additional_funds');
    await seedSale(btwp, 'BTWP', 300_000);
    await income(FIN_B, buwp, await fund('BUWP', 'initial_capital'), 200_000, 'Modal BUWP');
  });

  it('skenario PRD: Rp150.000 = Rp50.000 modal awal + Rp100.000 hasil penjualan', async () => {
    const before = { c: await bal(capital), s: await bal(sales) };
    const r = await expense(FIN_A, btwp, 150_000, [
      { fund_source_id: capital, amount: 50_000 },
      { fund_source_id: sales, amount: 100_000 },
    ]);
    prdExpense = r.cash_transaction_id;
    expect(await bal(capital)).toBe(before.c - 50_000);
    expect(await bal(sales)).toBe(before.s - 100_000);
    expect(r.allocations).toHaveLength(2);
    expect(r.allocations.find((a) => a.fund_source_id === capital)?.fund_balance_after).toBe(
      before.c - 50_000,
    );
    const h = await one<{
      kind: string;
      direction: string;
      amount: string;
      expense_category_id: string;
      created_by: string;
    }>(
      'select kind::text, direction::text, amount::text, expense_category_id, created_by from public.cash_transactions where id=$1',
      [prdExpense],
    );
    expect(h).toMatchObject({
      kind: 'expense',
      direction: 'out',
      amount: '150000.00',
      expense_category_id: categoryId,
      created_by: FIN_A,
    });
  });

  it('hanya modal awal; hanya hasil penjualan: sumber dana lain tidak berubah', async () => {
    const before = { c: await bal(capital), s: await bal(sales), a: await bal(additional) };
    await expense(FIN_A, btwp, 30_000, [{ fund_source_id: capital, amount: 30_000 }]);
    expect({ c: await bal(capital), s: await bal(sales), a: await bal(additional) }).toEqual({
      c: before.c - 30_000,
      s: before.s,
      a: before.a,
    });
    await expense(FIN_A, btwp, 20_000, [{ fund_source_id: sales, amount: 20_000 }]);
    expect(await bal(sales)).toBe(before.s - 20_000);
    expect(await bal(capital)).toBe(before.c - 30_000);
  });

  it('gabungan tiga sumber termasuk dana bersama oleh pengguna berizin di kedua organisasi', async () => {
    const before = { c: await bal(capital), s: await bal(sales), sh: await bal(shared) };
    await expense(
      FIN_AB,
      btwp,
      30_000,
      [
        { fund_source_id: capital, amount: 10_000 },
        { fund_source_id: sales, amount: 10_000 },
        { fund_source_id: shared, amount: 10_000 },
      ],
      { desc: 'Belanja bersama' },
    );
    expect(await bal(shared)).toBe(before.sh - 10_000);
    expect(await bal(capital)).toBe(before.c - 10_000);
    expect(await bal(sales)).toBe(before.s - 10_000);
  });

  it('dana bersama ditolak bagi pencatat yang hanya berizin di satu organisasi, tanpa efek samping', async () => {
    const before = {
      n: await countOf('cash_transactions'),
      c: await bal(capital),
      sh: await bal(shared),
    };
    expect(
      await expectDbError(
        expense(REC_A, btwp, 20_000, [
          { fund_source_id: capital, amount: 10_000 },
          { fund_source_id: shared, amount: 10_000 },
        ]),
      ),
    ).toMatch(/FORBIDDEN/);
    expect({
      n: await countOf('cash_transactions'),
      c: await bal(capital),
      sh: await bal(shared),
    }).toEqual(before);
  });

  it('total alokasi tidak sama dengan nominal: ALLOCATION_MISMATCH tanpa efek samping', async () => {
    const before = { n: await countOf('cash_transactions'), c: await bal(capital) };
    expect(
      await expectDbError(
        expense(FIN_A, btwp, 100_000, [
          { fund_source_id: capital, amount: 60_000 },
          { fund_source_id: sales, amount: 30_000 },
        ]),
      ),
    ).toMatch(/ALLOCATION_MISMATCH/);
    expect(
      await expectDbError(
        expense(FIN_A, btwp, 100_000, [{ fund_source_id: capital, amount: 100_001 }]),
      ),
    ).toMatch(/ALLOCATION_MISMATCH/);
    expect({ n: await countOf('cash_transactions'), c: await bal(capital) }).toEqual(before);
  });

  it('alokasi melebihi saldo: INSUFFICIENT_FUND dan seluruhnya dibatalkan (atomik)', async () => {
    const before = {
      c: await bal(capital),
      s: await bal(sales),
      n: await countOf('cash_transactions'),
      a: await countOf('cash_transaction_allocations'),
    };
    const tooMuch = before.s + 1;
    expect(
      await expectDbError(
        expense(FIN_A, btwp, 10_000 + tooMuch, [
          { fund_source_id: capital, amount: 10_000 },
          { fund_source_id: sales, amount: tooMuch },
        ]),
      ),
    ).toMatch(/INSUFFICIENT_FUND/);
    expect({
      c: await bal(capital),
      s: await bal(sales),
      n: await countOf('cash_transactions'),
      a: await countOf('cash_transaction_allocations'),
    }).toEqual(before);
  });

  it('pengeluaran tepat sebesar saldo diizinkan (saldo menjadi nol, tidak negatif)', async () => {
    const f = await fund('BTWP', 'other_income');
    const b = await bal(f);
    await expense(FIN_A, btwp, b, [{ fund_source_id: f, amount: b }]);
    expect(await bal(f)).toBe(0);
    expect(
      await expectDbError(expense(FIN_A, btwp, 1, [{ fund_source_id: f, amount: 1 }])),
    ).toMatch(/INSUFFICIENT_FUND/);
  });

  it.each([
    ['alokasi kosong', () => []],
    [
      '11 alokasi',
      () => Array.from({ length: 11 }, () => ({ fund_source_id: capital, amount: 1000 })),
    ],
    [
      'sumber dana ganda',
      () => [
        { fund_source_id: capital, amount: 500 },
        { fund_source_id: capital, amount: 500 },
      ],
    ],
    ['jumlah nol', () => [{ fund_source_id: capital, amount: 0 }]],
    ['jumlah negatif', () => [{ fund_source_id: capital, amount: -1000 }]],
    ['3 desimal', () => [{ fund_source_id: capital, amount: 1000.005 }]],
    ['bukan array', () => ({ fund_source_id: capital, amount: 1000 })],
    ['id bukan uuid', () => [{ fund_source_id: 'bukan-uuid', amount: 1000 }]],
    ['tanpa fund_source_id', () => [{ amount: 1000 }]],
    ['elemen bukan objek', () => ['teks']],
    ['jumlah bukan angka', () => [{ fund_source_id: capital, amount: 'seribu' }]],
  ])('alokasi tidak valid: %s -> VALIDATION_ERROR tanpa efek samping', async (_l, make) => {
    const before = await countOf('cash_transactions');
    expect(await expectDbError(expense(FIN_A, btwp, 1000, make()))).toMatch(
      /VALIDATION_ERROR|ALLOCATION_MISMATCH/,
    );
    expect(await countOf('cash_transactions')).toBe(before);
  });

  it('isian lain tidak valid: kategori, nominal, deskripsi, tanggal, path nota', async () => {
    const ok = [{ fund_source_id: capital, amount: 1000 }];
    const inactive = (
      await one<{ id: string }>(
        `insert into public.expense_categories (name, is_active) values ('Nonaktif', false) returning id`,
      )
    ).id;
    for (const [amount, opts] of [
      [1000, { cat: null }],
      [1000, { cat: inactive }],
      [1000, { cat: '00000000-0000-4000-8000-00000000ffff' }],
      [1000, { desc: 'ab' }],
      [1000, { date: new Date(Date.now() + 10 * 86400e3).toISOString().slice(0, 10) }],
      [1000, { receipt: `${buwp}/nota.png` }],
      [0, {}],
    ] as const) {
      expect(await expectDbError(expense(FIN_A, btwp, amount, ok, opts))).toMatch(
        /VALIDATION_ERROR/,
      );
    }
  });

  it('sumber dana tidak sah: selisih kas, milik organisasi lain, tidak dikenal, tidak aktif', async () => {
    for (const f of [
      await fund('BTWP', 'cash_variance'),
      await fund('BUWP', 'initial_capital'),
      '00000000-0000-4000-8000-00000000ffff',
    ]) {
      expect(
        await expectDbError(expense(FIN_A, btwp, 1000, [{ fund_source_id: f, amount: 1000 }])),
      ).toMatch(/FUND_NOT_ALLOWED/);
    }
    await db.query('update public.fund_sources set is_active=false where id=$1', [additional]);
    expect(
      await expectDbError(
        expense(FIN_A, btwp, 1000, [{ fund_source_id: additional, amount: 1000 }]),
      ),
    ).toMatch(/FUND_NOT_ALLOWED/);
    await db.query('update public.fund_sources set is_active=true where id=$1', [additional]);
  });

  it('otorisasi: kasir dan akses view FORBIDDEN; tanpa akses dan organisasi lain NOT_FOUND; anon ditolak', async () => {
    const a = [{ fund_source_id: capital, amount: 1000 }];
    expect(await expectDbError(expense(KAS, btwp, 1000, a))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(expense(VIEW_A, btwp, 1000, a))).toMatch(/FORBIDDEN/);
    for (const sub of [ADM_X, FIN_B, OFF])
      expect(await expectDbError(expense(sub, btwp, 1000, a))).toMatch(/NOT_FOUND/);
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query('select public.record_expense($1,$2::date,$3,$4,$5,$6::jsonb,null)', [
            btwp,
            today,
            categoryId,
            'Uji anon',
            1000,
            JSON.stringify(a),
          ]),
        ),
      ),
    ).toMatch(/permission denied/i);
  });

  it('sesi tertutup menolak pengeluaran; setelah dibuka kembali diterima', async () => {
    await db.query(
      `update public.cash_sessions set status='closed', counted_cash=0, counted_by=$2, counted_at=now(), system_balance_at_close=0, difference=0, closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [btwp, SA],
    );
    expect(
      await expectDbError(expense(FIN_A, btwp, 1000, [{ fund_source_id: capital, amount: 1000 }])),
    ).toMatch(/SESSION_CLOSED/);
    await db.query(
      `update public.cash_sessions set status='open', closed_by=null, closed_at=null where organization_id=$1 and status='closed' and closed_at is not null`,
      [btwp],
    );
    await expense(FIN_A, btwp, 1000, [{ fund_source_id: capital, amount: 1000 }]);
  });

  it('nota di folder organisasi sendiri diterima dan tersimpan; audit mencatat alokasi', async () => {
    const r = await expense(FIN_A, btwp, 2000, [{ fund_source_id: capital, amount: 2000 }], {
      receipt: `${btwp}/nota-1.png`,
    });
    const h = await one<{ receipt_path: string }>(
      'select receipt_path from public.cash_transactions where id=$1',
      [r.cash_transaction_id],
    );
    expect(h.receipt_path).toBe(`${btwp}/nota-1.png`);
    const a = await one<{
      new_values: { allocations: Array<{ fund_source_id: string; amount: number }> };
    }>(`select new_values from public.audit_logs where action='finance.expense' and entity_id=$1`, [
      prdExpense,
    ]);
    expect(a.new_values.allocations).toEqual(
      expect.arrayContaining([
        { fund_source_id: capital, amount: 50_000 },
        { fund_source_id: sales, amount: 100_000 },
      ]),
    );
  });

  it('saldo dana bersama terlihat utuh oleh organisasi lain walau tidak melihat header BTWP', async () => {
    const rows = await q<{ fund_source_id: string; balance: string | number }>(
      FIN_B,
      'select fund_source_id, balance from public.v_fund_balances',
    );
    const sh = rows.find((r) => r.fund_source_id === shared)!;
    expect(Number(sh.balance)).toBe(await bal(shared));
    expect(rows.find((r) => r.fund_source_id === capital)).toBeUndefined(); // dana BTWP tak terlihat
  });
});

describe('integritas buku besar di tingkat tabel (melewati RPC)', () => {
  let session: string;
  const hdr = (kind: string, direction: string, amount: number, extra = '', cols = '') =>
    `insert into public.cash_transactions (organization_id, cash_session_id, kind, direction, amount, occurred_on, created_by, description ${cols}) values ('${btwp}','${session}','${kind}','${direction}',${amount},current_date,'${SA}','Uji integritas' ${extra}) returning id`.replaceAll(
      '@BTWP@',
      btwp,
    );
  const H =
    (...args: Parameters<typeof hdr>) =>
    () =>
      hdr(...args);
  beforeAll(async () => {
    session = await sessionId(btwp);
  });

  it('header tanpa alokasi ditolak saat commit (ALLOCATION_MISMATCH)', async () => {
    const msg = await tryCommit(async (tx) => {
      await tx.query(hdr('income', 'in', 1000));
    });
    expect(msg).toMatch(/ALLOCATION_MISMATCH/);
  });

  it('jumlah alokasi berbeda dengan nominal ditolak; alokasi tanpa header memadai pun ditolak', async () => {
    const f = await fund('BTWP', 'initial_capital');
    const msg = await tryCommit(async (tx) => {
      const id = (await tx.query<{ id: string }>(hdr('income', 'in', 1000))).rows[0]!.id;
      await tx.query(
        'insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount) values ($1,$2,999)',
        [id, f],
      );
    });
    expect(msg).toMatch(/ALLOCATION_MISMATCH/);
  });

  it('menambah alokasi ke header yang sudah tersimpan ditolak (alokasi hanya boleh ditulis bersama headernya)', async () => {
    const f1 = await fund('BTWP', 'initial_capital');
    const f2 = await fund('BTWP', 'additional_funds');
    const id = await db.transaction(async (tx) => {
      const headerId = (await tx.query<{ id: string }>(hdr('income', 'in', 1000))).rows[0]!.id;
      await tx.query(
        'insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount) values ($1,$2,1000)',
        [headerId, f1],
      );
      return headerId;
    });
    const before = await bal(f2);
    const msg = await tryCommit(async (tx) => {
      await tx.query(
        'insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount) values ($1,$2,500)',
        [id, f2],
      );
    });
    expect(msg).toMatch(/ALLOCATION_MISMATCH/);
    expect(await bal(f2)).toBe(before);
  });

  it.each([
    ['income dengan sumber dana hasil penjualan', 'income', 'in', 'BTWP', 'sales_proceeds'],
    ['expense dengan selisih kas', 'expense', 'out', 'BTWP', 'cash_variance'],
    ['sale dengan modal awal', 'sale', 'in', 'BTWP', 'initial_capital'],
    ['count_adjustment dengan modal awal', 'count_adjustment', 'in', 'BTWP', 'initial_capital'],
    ['sumber dana milik organisasi lain', 'income', 'in', 'BUWP', 'initial_capital'],
  ])('alokasi tidak sesuai jenis/cakupan: %s', async (_l, kind, dir, fundOrg, fundType) => {
    const f = await fund(fundOrg as 'BTWP' | 'BUWP', fundType);
    const extra = kind === 'expense' ? `` : ``;
    const cols =
      kind === 'sale' ? ', transaction_id' : kind === 'expense' ? ', expense_category_id' : '';
    await fixtureProduct(btwp);
    const btwpSession = await sessionId(btwp);
    const msg = await withSalesSession(btwp, () =>
      tryCommit(async (tx) => {
        const txnId = kind === 'sale' ? await mkTxn(tx, btwp, 1000, btwpSession) : null;
        const vals =
          kind === 'sale' ? `, '${txnId}'` : kind === 'expense' ? `, '${categoryId}'` : '';
        const id = (await tx.query<{ id: string }>(hdr(kind, dir, 1000, vals + extra, cols)))
          .rows[0]!.id;
        await tx.query(
          'insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount) values ($1,$2,1000)',
          [id, f],
        );
      }),
    );
    expect(msg).toMatch(/FUND_NOT_ALLOWED/);
  });

  it.each([
    ['arah tidak sesuai jenis', H('income', 'out', 1000), /kind_direction/],
    ['expense tanpa kategori', H('expense', 'out', 1000), /category_required/],
    ['pembalikan tanpa reverses_id', H('expense_reversal', 'in', 1000), /reverses_required/],
    ['sale tanpa transaksi', H('sale', 'in', 1000), /txn_required/],
    [
      'nota pada bukan expense',
      H('income', 'in', 1000, `, '@BTWP@/x.png'`, ', receipt_path'),
      /receipt_only_expense/,
    ],
    ['nominal nol', H('income', 'in', 0), /amount_positive/],
    [
      'deskripsi kosong',
      () =>
        `insert into public.cash_transactions (organization_id, cash_session_id, kind, direction, amount, occurred_on, created_by) values ('${btwp}','${session}','income','in',1000,current_date,'${SA}')`,
      /description_required/,
    ],
  ])('constraint header: %s', async (_l, sql, re) => {
    expect(await expectDbError(db.query(sql()))).toMatch(re);
  });

  it('sesi harus milik organisasi yang sama dengan header (FK komposit)', async () => {
    const buwpSession = await sessionId(buwp);
    const msg = await expectDbError(
      db.query(
        `insert into public.cash_transactions (organization_id, cash_session_id, kind, direction, amount, occurred_on, created_by, description) values ('${btwp}','${buwpSession}','income','in',1000,current_date,'${SA}','silang')`,
      ),
    );
    expect(msg).toMatch(/cash_transactions_session_org_fk/);
  });

  it('pembalikan wajib menunjuk header sejenis, organisasi sama, nominal sama; satu pembalikan per catatan', async () => {
    const f = await fund('BTWP', 'initial_capital');
    const orig = (
      await db.query<{ id: string }>(
        `select id from public.cash_transactions where kind='expense' and amount=2000 limit 1`,
      )
    ).rows[0]!.id;
    const attempt = (kind: string, dir: string, amount: number) =>
      tryCommit(async (tx) => {
        const id = (
          await tx.query<{ id: string }>(
            `insert into public.cash_transactions (organization_id, cash_session_id, kind, direction, amount, occurred_on, created_by, description, reverses_id) values ('${btwp}','${session}','${kind}','${dir}',${amount},current_date,'${SA}','Uji pembalikan','${orig}') returning id`,
          )
        ).rows[0]!.id;
        await tx.query(
          'insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount) values ($1,$2,$3)',
          [id, f, amount],
        );
      });
    expect(await attempt('income_reversal', 'out', 2000)).toMatch(/VALIDATION_ERROR/); // jenis tidak berpasangan
    expect(await attempt('expense_reversal', 'in', 1999)).toMatch(/VALIDATION_ERROR/); // nominal berbeda
  });

  it('buku besar kas append-only: UPDATE, DELETE, TRUNCATE ditolak; klien tidak dapat menulis langsung', async () => {
    for (const t of ['cash_transactions', 'cash_transaction_allocations']) {
      expect(await expectDbError(db.query(`update public.${t} set amount = amount`))).toMatch(
        /LEDGER_IMMUTABLE/,
      );
      expect(await expectDbError(db.query(`delete from public.${t}`))).toMatch(/LEDGER_IMMUTABLE/);
      expect(await expectDbError(db.query(`truncate public.${t}`))).toMatch(
        /LEDGER_IMMUTABLE|cannot truncate a table referenced/,
      );
      expect(await expectDbError(db.query(`truncate public.${t} cascade`))).toMatch(
        /LEDGER_IMMUTABLE/,
      );
      for (const sub of [SA, FIN_A]) {
        for (const sql of [
          `insert into public.${t} default values`,
          `update public.${t} set amount = 1`,
          `delete from public.${t}`,
        ]) {
          expect(await expectDbError(q(sub, sql))).toMatch(/permission denied/i);
        }
      }
    }
  });
});

describe('reverse_cash_transaction (FIN-9, BR-7)', () => {
  let capital: string;
  let sales: string;
  beforeAll(async () => {
    capital = await fund('BTWP', 'initial_capital');
    sales = await fund('BTWP', 'sales_proceeds');
  });

  it('pembalikan pengeluaran memulihkan saldo; catatan asli tidak berubah dan ditandai dibalik', async () => {
    const e = await expense(FIN_A, btwp, 150_000, [
      { fund_source_id: capital, amount: 50_000 },
      { fund_source_id: sales, amount: 100_000 },
    ]);
    const before = {
      c: await bal(capital),
      s: await bal(sales),
      n: await countOf('cash_transactions'),
    };
    const original = await one<{ amount: string; description: string }>(
      'select amount::text, description from public.cash_transactions where id=$1',
      [e.cash_transaction_id],
    );
    const r = (await reverse(FIN_A, e.cash_transaction_id, 'Salah nominal')) as {
      reversal_id: string;
      reverses_id: string;
    };
    expect(await bal(capital)).toBe(before.c + 50_000);
    expect(await bal(sales)).toBe(before.s + 100_000);
    expect(await countOf('cash_transactions')).toBe(before.n + 1);
    expect(
      await one('select amount::text, description from public.cash_transactions where id=$1', [
        e.cash_transaction_id,
      ]),
    ).toEqual(original);
    const rev = await one<{
      kind: string;
      direction: string;
      reverses_id: string;
      description: string;
      cash_session_id: string;
    }>(
      'select kind::text, direction::text, reverses_id, description, cash_session_id from public.cash_transactions where id=$1',
      [r.reversal_id],
    );
    expect(rev).toMatchObject({
      kind: 'expense_reversal',
      direction: 'in',
      reverses_id: e.cash_transaction_id,
      description: 'Salah nominal',
    });
    expect(rev.cash_session_id).toBe(await sessionId(btwp));
    const view = await q<{ is_reversed: boolean }>(
      FIN_A,
      'select is_reversed from public.v_cash_transactions where id=$1',
      [e.cash_transaction_id],
    );
    expect(view[0]?.is_reversed).toBe(true);
  });

  it('membalik dua kali ALREADY_REVERSED; membalik pembalikan dan penjualan VALIDATION_ERROR', async () => {
    const e = await expense(FIN_A, btwp, 1000, [{ fund_source_id: capital, amount: 1000 }]);
    const r = (await reverse(FIN_A, e.cash_transaction_id)) as { reversal_id: string };
    expect(await expectDbError(reverse(FIN_A, e.cash_transaction_id))).toMatch(/ALREADY_REVERSED/);
    expect(await expectDbError(reverse(FIN_A, r.reversal_id))).toMatch(/VALIDATION_ERROR/);
    const sale = (
      await one<{ id: string }>(`select id from public.cash_transactions where kind='sale' limit 1`)
    ).id;
    expect(await expectDbError(reverse(FIN_A, sale))).toMatch(/VALIDATION_ERROR/);
  });

  it('membalik pemasukan: saldo turun; ditolak INSUFFICIENT_FUND bila dana sudah dipakai', async () => {
    const f = await fund('BTWP', 'additional_funds');
    const i1 = (await income(FIN_A, btwp, f, 1_000, 'Pemasukan salah')) as {
      cash_transaction_id: string;
    };
    const b = await bal(f);
    const r = (await reverse(FIN_A, i1.cash_transaction_id, 'Salah input')) as {
      reversal_id: string;
    };
    expect(await bal(f)).toBe(b - 1_000);
    expect(
      await one<{ kind: string; direction: string }>(
        'select kind::text, direction::text from public.cash_transactions where id=$1',
        [r.reversal_id],
      ),
    ).toEqual({ kind: 'income_reversal', direction: 'out' });

    const i2 = (await income(FIN_A, btwp, f, 40_000, 'Dana tambahan')) as {
      cash_transaction_id: string;
    };
    await expense(FIN_A, btwp, await bal(f), [{ fund_source_id: f, amount: await bal(f) }]); // habiskan dana
    const before = { b: await bal(f), n: await countOf('cash_transactions') };
    expect(await expectDbError(reverse(FIN_A, i2.cash_transaction_id))).toMatch(
      /INSUFFICIENT_FUND/,
    );
    expect({ b: await bal(f), n: await countOf('cash_transactions') }).toEqual(before);
  });

  it('otorisasi dan validasi: kasir FORBIDDEN, non-anggota NOT_FOUND, alasan pendek, anon ditolak', async () => {
    const e = await expense(FIN_A, btwp, 1000, [{ fund_source_id: capital, amount: 1000 }]);
    expect(await expectDbError(reverse(KAS, e.cash_transaction_id))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(reverse(VIEW_A, e.cash_transaction_id))).toMatch(/FORBIDDEN/);
    for (const sub of [ADM_X, FIN_B])
      expect(await expectDbError(reverse(sub, e.cash_transaction_id))).toMatch(/NOT_FOUND/);
    expect(await expectDbError(reverse(FIN_A, e.cash_transaction_id, 'ab'))).toMatch(
      /VALIDATION_ERROR/,
    );
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query('select public.reverse_cash_transaction($1,$2)', [
            e.cash_transaction_id,
            'alasan valid',
          ]),
        ),
      ),
    ).toMatch(/permission denied/i);
  });

  it('pengeluaran dengan dana bersama hanya dapat dibalik oleh yang berhak memakai dana bersama', async () => {
    const shared = await fund(null, 'initial_capital');
    const e = await expense(FIN_AB, btwp, 5_000, [{ fund_source_id: shared, amount: 5_000 }]);
    const before = await bal(shared);
    expect(await expectDbError(reverse(REC_A, e.cash_transaction_id))).toMatch(/FORBIDDEN/);
    await reverse(FIN_AB, e.cash_transaction_id);
    expect(await bal(shared)).toBe(before + 5_000);
  });

  it('sesi tertutup menolak pembalikan', async () => {
    const e = await expense(FIN_A, btwp, 1000, [{ fund_source_id: capital, amount: 1000 }]);
    await db.query(
      `update public.cash_sessions set status='closed', counted_cash=0, counted_by=$2, counted_at=now(), system_balance_at_close=0, difference=0, closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [btwp, SA],
    );
    expect(await expectDbError(reverse(FIN_A, e.cash_transaction_id))).toMatch(/SESSION_CLOSED/);
    await db.query(
      `update public.cash_sessions set status='open', closed_by=null, closed_at=null where id = (select id from public.cash_sessions where organization_id=$1 and status='closed' order by closed_at desc limit 1)`,
      [btwp],
    );
  });

  it('audit finance.reverse mencatat catatan asal dan alasan', async () => {
    const a = await one<{ old_values: { reverses_id: string }; new_values: { reason: string } }>(
      `select old_values, new_values from public.audit_logs where action='finance.reverse' order by id limit 1`,
    );
    expect(a.new_values.reason).toBe('Salah nominal');
    expect(a.old_values.reverses_id).toBeTruthy();
  });
});

describe('RLS pembacaan keuangan dan hak langsung', () => {
  it('kasir (pos.sell saja) tidak melihat data keuangan, sumber dana, maupun sesi; tetapi dapat melihat status sesi', async () => {
    for (const t of [
      'cash_transactions',
      'cash_transaction_allocations',
      'fund_sources',
      'cash_sessions',
      'v_fund_balances',
      'v_cash_transactions',
    ]) {
      expect(await q(KAS, `select 1 from public.${t}`)).toEqual([]);
    }
    const st = (
      await q<{ s: { status: string } }>(KAS, 'select public.current_session_status($1) as s', [
        btwp,
      ])
    )[0]!.s;
    expect(st.status).toBe('open');
  });

  it('pencatat tanpa finance.view tetap melihat data BTWP dan dana bersama (finance.record mengimplikasikan hak lihat)', async () => {
    expect(
      (
        await q<{ n: string }>(REC_A, `select count(*)::text as n from public.cash_transactions`)
      )[0]!.n,
    ).not.toBe('0');
    const names = (
      await q<{ name: string }>(REC_A, 'select name from public.fund_sources order by name')
    ).map((r) => r.name);
    expect(names).toContain('Modal Awal BTWP');
    expect(names).toContain('Modal Bersama');
    expect(names).not.toContain('Modal Awal BUWP');
  });

  it('akses view membaca keuangan organisasinya; organisasi lain terisolasi', async () => {
    expect(
      (
        await q<{ n: string }>(
          VIEW_A,
          `select count(*)::text as n from public.cash_transactions where organization_id='${buwp}'`,
        )
      )[0]!.n,
    ).toBe('0');
    expect(
      (
        await q<{ n: string }>(
          FIN_B,
          `select count(*)::text as n from public.cash_transactions where organization_id='${btwp}'`,
        )
      )[0]!.n,
    ).toBe('0');
    // Header BTWP (termasuk alokasinya ke dana bersama) tidak terlihat; hanya header BUWP sendiri yang terlihat.
    const visible = await q<{ organization_id: string }>(
      FIN_B,
      `select distinct ct.organization_id from public.cash_transaction_allocations a
         join public.cash_transactions ct on ct.id = a.cash_transaction_id`,
    );
    expect(visible.map((r) => r.organization_id)).toEqual([buwp]);
    const totalBtwp = await one<{ n: string }>(
      `select count(*)::text as n from public.cash_transaction_allocations a join public.cash_transactions ct on ct.id = a.cash_transaction_id where ct.organization_id = $1`,
      [btwp],
    );
    expect(Number(totalBtwp.n)).toBeGreaterThan(0);
  });

  it('fund_balance null bila tidak berhak; berisi angka bila berhak', async () => {
    const f = await fund('BTWP', 'initial_capital');
    expect(
      (await q<{ b: unknown }>(KAS, 'select public.fund_balance($1) as b', [f]))[0]!.b,
    ).toBeNull();
    expect(
      (await q<{ b: unknown }>(FIN_B, 'select public.fund_balance($1) as b', [f]))[0]!.b,
    ).toBeNull();
    expect(
      (await q<{ b: unknown }>(SA, 'select public.fund_balance($1) as b', [f]))[0]!.b,
    ).not.toBeNull();
  });

  it('anon ditolak pada semua tabel, view, dan fungsi baru', async () => {
    for (const t of [
      'cash_sessions',
      'fund_sources',
      'expense_categories',
      'cash_transactions',
      'cash_transaction_allocations',
      'v_fund_balances',
      'v_cash_transactions',
    ]) {
      expect(
        await expectDbError(
          as(db, { role: 'anon' }, (tx) => tx.query(`select 1 from public.${t}`)),
        ),
      ).toMatch(/permission denied/i);
    }
    for (const fn of [
      'public.can_see_finance($1)',
      'public.fund_balance($1)',
      'public.current_session_status($1)',
    ]) {
      expect(
        await expectDbError(as(db, { role: 'anon' }, (tx) => tx.query(`select ${fn}`, [btwp]))),
      ).toMatch(/permission denied/i);
    }
  });

  it('fungsi internal tidak dapat dipanggil klien', async () => {
    const f = await fund('BTWP', 'initial_capital');
    expect(await expectDbError(q(SA, 'select public._fund_balance($1)', [f]))).toMatch(
      /permission denied/i,
    );
    expect(await expectDbError(q(SA, 'select public._finance_write_session($1)', [btwp]))).toMatch(
      /permission denied/i,
    );
    expect(await expectDbError(q(SA, 'select public._valid_money($1)', [1]))).toMatch(
      /permission denied/i,
    );
  });

  it('kategori pengeluaran: semua pengguna aktif membaca; hanya Super Admin menulis (diaudit)', async () => {
    expect(
      (await q(FIN_A, 'select 1 from public.expense_categories')).length,
    ).toBeGreaterThanOrEqual(6);
    expect(await q(OFF, 'select 1 from public.expense_categories')).toEqual([]);
    expect(
      await expectDbError(q(FIN_A, `insert into public.expense_categories (name) values ('Liar')`)),
    ).toMatch(/row-level security/i);
    const upd = await as(db, auth(FIN_A), (tx) =>
      tx.query(`update public.expense_categories set name='Diretas' where name='Lainnya'`),
    );
    expect(upd.affectedRows).toBe(0);
    await q(
      SA,
      `insert into public.expense_categories (name, sort_order) values ('Konsumsi tamu', 7)`,
    );
    await q(SA, `update public.expense_categories set is_active=false where name='Konsumsi tamu'`);
    const audits = await db.query<{ action: string }>(
      `select action from public.audit_logs where action like 'expense_category.%' order by id`,
    );
    expect(audits.rows.map((r) => r.action).slice(-2)).toEqual([
      'expense_category.create',
      'expense_category.update',
    ]);
    expect(
      await expectDbError(q(SA, `update public.expense_categories set id = gen_random_uuid()`)),
    ).toMatch(/permission denied/i);
  });
});

describe('storage receipts (nota)', () => {
  const put = (sub: string, name: string) =>
    q(sub, `insert into storage.objects (bucket_id, name) values ('receipts', $1) returning id`, [
      name,
    ]);

  it('bucket privat, 5 MB, gambar dan PDF', async () => {
    const r = await one<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      `select public, file_size_limit::text as file_size_limit, allowed_mime_types from storage.buckets where id='receipts'`,
    );
    expect(r).toMatchObject({ public: false, file_size_limit: '5242880' });
    expect(r.allowed_mime_types).toEqual([
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ]);
  });

  it('pencatat mengunggah ke folder organisasinya; folder lain, path liar, kasir, view, anon ditolak', async () => {
    expect(await put(REC_A, `${btwp}/nota-9.pdf`)).toHaveLength(1);
    for (const [sub, name] of [
      [REC_A, `${buwp}/x.png`],
      [REC_A, `x.png`],
      [REC_A, `${btwp}/../x.png`],
      [KAS, `${btwp}/k.png`],
      [VIEW_A, `${btwp}/v.png`],
    ] as const) {
      expect(await expectDbError(put(sub, name))).toMatch(/row-level security/i);
    }
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query(`insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [
            `${btwp}/z.png`,
          ]),
        ),
      ),
    ).toMatch(/row-level security|permission denied/i);
  });

  it('baca: pemilik hak lihat keuangan organisasi saja', async () => {
    const read = (sub: string) =>
      q(sub, `select name from storage.objects where bucket_id='receipts'`);
    expect(await read(VIEW_A)).toHaveLength(1);
    expect(await read(FIN_A)).toHaveLength(1);
    for (const sub of [KAS, FIN_B, ADM_X]) expect(await read(sub)).toEqual([]);
  });

  it('bukti tidak dapat diubah atau dihapus klien (tanpa kebijakan UPDATE/DELETE)', async () => {
    const del = await as(db, auth(SA), (tx) =>
      tx.query(`delete from storage.objects where bucket_id='receipts'`),
    );
    expect(del.affectedRows).toBe(0);
    const upd = await as(db, auth(SA), (tx) =>
      tx.query(`update storage.objects set name = name where bucket_id='receipts'`),
    );
    expect(upd.affectedRows).toBe(0);
  });
});

describe('uji properti: invarian keuangan pada operasi acak (300 langkah)', () => {
  const mulberry32 = (seed: number) => () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it('saldo tidak pernah negatif, gagal tidak berefek, sukses berefek tepat, buku besar konsisten', async () => {
    const rand = mulberry32(20261121);
    // Pastikan kedua sesi terbuka dan dana tersedia.
    await db.query(
      `update public.cash_sessions set status='open', closed_by=null, closed_at=null where organization_id=$1 and status='closed' and closed_at is not null and not exists (select 1 from public.cash_sessions s2 where s2.organization_id=$1 and s2.status='open')`,
      [btwp],
    );
    const orgs: Array<{ id: string; code: 'BTWP' | 'BUWP' }> = [
      { id: btwp, code: 'BTWP' },
      { id: buwp, code: 'BUWP' },
    ];
    const incomeTypes = ['initial_capital', 'additional_funds', 'other_income'];
    const allFunds = (
      await db.query<{ id: string; source_type: string; organization_id: string | null }>(
        `select id, source_type::text, organization_id from public.fund_sources where source_type <> 'cash_variance' order by id`,
      )
    ).rows;
    const spendable = (org: string) =>
      allFunds.filter((f) => f.organization_id === org || f.organization_id === null);
    const snapshot = async () =>
      Object.fromEntries(
        await Promise.all(allFunds.map(async (f) => [f.id, await bal(f.id)] as const)),
      );
    const reversible: string[] = [];
    let ok = 0;
    let fail = 0;
    let reversals = 0;

    for (let i = 0; i < 300; i++) {
      const org = orgs[Math.floor(rand() * 2)]!;
      const roll = rand();
      const before = await snapshot();
      const nBefore = await countOf('cash_transactions');
      try {
        if (roll < 0.35) {
          const cands = spendable(org.id).filter((f) => incomeTypes.includes(f.source_type));
          const f = cands[Math.floor(rand() * cands.length)]!;
          const amount = 1000 * (1 + Math.floor(rand() * 50));
          const r = (await income(FIN_AB, org.id, f.id, amount, `Pemasukan acak ${i}`)) as {
            cash_transaction_id: string;
          };
          reversible.push(r.cash_transaction_id);
          expect((await snapshot())[f.id]).toBe(before[f.id]! + amount);
        } else if (roll < 0.85) {
          const k = 1 + Math.floor(rand() * 3);
          const pool = [...spendable(org.id)].sort(() => rand() - 0.5).slice(0, k);
          const allocs = pool.map((f) => ({
            fund_source_id: f.id,
            amount: 1000 * (1 + Math.floor(rand() * 40)),
          }));
          const total = allocs.reduce((s, a) => s + a.amount, 0);
          const r = await expense(FIN_AB, org.id, total, allocs, { desc: `Belanja acak ${i}` });
          reversible.push(r.cash_transaction_id);
          const after = await snapshot();
          for (const f of allFunds) {
            const delta = allocs.find((a) => a.fund_source_id === f.id)?.amount ?? 0;
            expect(after[f.id]).toBe(before[f.id]! - delta);
          }
        } else if (reversible.length > 0) {
          const idx = Math.floor(rand() * reversible.length);
          const id = reversible[idx]!;
          const orig = await one<{ kind: string }>(
            'select kind::text from public.cash_transactions where id=$1',
            [id],
          );
          const allocs = (
            await db.query<{ fund_source_id: string; amount: string }>(
              'select fund_source_id, amount::text from public.cash_transaction_allocations where cash_transaction_id=$1',
              [id],
            )
          ).rows;
          await reverse(FIN_AB, id, `Pembalikan acak ${i}`);
          reversible.splice(idx, 1);
          reversals++;
          const after = await snapshot();
          for (const a of allocs) {
            const sign = orig.kind === 'expense' ? 1 : -1;
            expect(after[a.fund_source_id]).toBe(
              before[a.fund_source_id]! + sign * Number(a.amount),
            );
          }
        } else continue;
        ok++;
        expect(await countOf('cash_transactions')).toBe(nBefore + 1);
      } catch (e) {
        fail++;
        expect((e as Error).message).toMatch(/INSUFFICIENT_FUND/);
        expect(await snapshot()).toEqual(before);
        expect(await countOf('cash_transactions')).toBe(nBefore);
      }
      for (const v of Object.values(await snapshot())) expect(v).toBeGreaterThanOrEqual(0);
    }
    expect(ok).toBeGreaterThan(100);
    expect(fail).toBeGreaterThan(5);
    expect(reversals).toBeGreaterThan(10);

    // Invarian akhir dari buku besar mentah.
    const bad = await db.query(`
      select ct.id from public.cash_transactions ct
      left join (select cash_transaction_id, sum(amount) s from public.cash_transaction_allocations group by 1) a on a.cash_transaction_id = ct.id
      where coalesce(a.s, 0) <> ct.amount`);
    expect(bad.rows).toEqual([]);
    const view = await db.query<{ fund_source_id: string; balance: string }>(
      `select id as fund_source_id, public._fund_balance(id)::text as balance from public.fund_sources`,
    );
    for (const r of view.rows) {
      const raw = await one<{ b: string }>(
        `select coalesce(sum(case when ct.direction='in' then a.amount else -a.amount end),0)::text as b from public.cash_transaction_allocations a join public.cash_transactions ct on ct.id=a.cash_transaction_id where a.fund_source_id=$1`,
        [r.fund_source_id],
      );
      expect(Number(r.balance)).toBe(Number(raw.b));
    }
  });
});
