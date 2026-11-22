import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, settleAll, startRealPg } from './pg-harness';
import type { Outcome, RealPg } from './pg-harness';

// Postgres sungguhan + banyak koneksi paralel: membuktikan kunci baris pada stok, sumber dana, pembalikan, dan sesi kas.

const SA = '00000000-0000-4000-8000-000000000001';
const INV = '00000000-0000-4000-8000-0000000000a1'; // BTWP: inventory.adjust
const FIN_AB = '00000000-0000-4000-8000-0000000000e1'; // BTWP + BUWP: finance.record
const FIN_A = '00000000-0000-4000-8000-0000000000a2'; // BTWP: finance.record

let real: RealPg;
let btwp: string;
let buwp: string;
let categoryId: string;
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

const messages = (r: Outcome[]) =>
  r.filter((x): x is Extract<Outcome, { ok: false }> => !x.ok).map((x) => x.message);
const countOk = (r: Outcome[]) => r.filter((x) => x.ok).length;

async function scalar<T = string>(sql: string, params: unknown[] = []): Promise<T> {
  const res = await real.admin.query(sql, params);
  return Object.values(res.rows[0] as Record<string, unknown>)[0] as T;
}
async function fund(org: 'BTWP' | 'BUWP' | null, type: string): Promise<string> {
  return org === null
    ? scalar(
        `select id from public.fund_sources where organization_id is null and source_type=$1`,
        [type],
      )
    : scalar(
        `select f.id from public.fund_sources f join public.organizations o on o.id=f.organization_id where o.code=$1 and f.source_type=$2`,
        [org, type],
      );
}
const bal = async (f: string) => Number(await scalar('select public._fund_balance($1)::text', [f]));

const adjust = (product: string, type: string, qty: number) =>
  asUser(real.pool, INV, (c) =>
    c.query('select public.adjust_stock($1,$2,$3,$4)', [product, type, qty, 'Uji konkurensi']),
  );
const income = (sub: string, org: string, f: string, amount: number) =>
  asUser(real.pool, sub, (c) =>
    c.query('select public.record_income($1,$2,$3,$4::date,$5)', [
      org,
      f,
      amount,
      today,
      'Setoran konkurensi',
    ]),
  );
const expense = (
  sub: string,
  org: string,
  amount: number,
  allocs: Array<{ fund_source_id: string; amount: number }>,
) =>
  asUser(real.pool, sub, (c) =>
    c.query('select public.record_expense($1,$2::date,$3,$4,$5,$6::jsonb,null)', [
      org,
      today,
      categoryId,
      'Belanja konkurensi',
      amount,
      JSON.stringify(allocs),
    ]),
  );

async function newProduct(org: string, name: string, stock: number): Promise<string> {
  const id = await scalar<string>(
    `insert into public.products (organization_id, name, price, created_by) values ($1,$2,1000,$3) returning id`,
    [org, name, SA],
  );
  if (stock > 0) await adjust(id, 'stock_in', stock);
  return id;
}

beforeAll(async () => {
  real = await startRealPg();
  for (const [id, key, role] of [
    [SA, 'sa', 'super_admin'],
    [INV, 'inv', 'admin'],
    [FIN_AB, 'fab', 'admin'],
    [FIN_A, 'fa', 'admin'],
  ]) {
    await real.admin.query('insert into auth.users (id, email) values ($1,$2)', [
      id,
      `${key}@example.test`,
    ]);
    await real.admin.query(
      'insert into public.profiles (id, email, full_name, role) values ($1,$2,$3,$4)',
      [id, `${key}@example.test`, `Nama ${key}`, role],
    );
  }
  btwp = await scalar(`select id from public.organizations where code='BTWP'`);
  buwp = await scalar(`select id from public.organizations where code='BUWP'`);
  await real.admin.query(
    `insert into public.organization_members (user_id, organization_id, access_level, permissions) values
       ($1,$2,'manage','{inventory.adjust}'), ($3,$2,'manage','{finance.record}'), ($3,$4,'manage','{finance.record}'),
       ($5,$2,'manage','{finance.record}')`,
    [INV, btwp, FIN_AB, buwp, FIN_A],
  );
  categoryId = await scalar(`select id from public.expense_categories where name='Transportasi'`);
}, 180_000);

afterAll(async () => {
  await real?.stop();
}, 60_000);

describe('konkurensi nyata: stok (adjust_stock)', () => {
  it('12 pengurangan serentak pada stok 5: tepat 5 berhasil, 7 INSUFFICIENT_STOCK, stok akhir 0', async () => {
    const p = await newProduct(btwp, 'Rebutan', 5);
    const res = await settleAll(Array.from({ length: 12 }, () => () => adjust(p, 'stock_out', 1)));
    expect(countOk(res)).toBe(5);
    expect(messages(res).every((m) => /INSUFFICIENT_STOCK/.test(m))).toBe(true);
    expect(Number(await scalar('select stock_qty from public.products where id=$1', [p]))).toBe(0);
  });

  it('penambahan dan pengurangan campuran serentak: stok = jumlah pergerakan dan saldo berjalan konsisten menurut urutan id', async () => {
    const p = await newProduct(btwp, 'Campuran', 3);
    const res = await settleAll([
      ...Array.from({ length: 10 }, () => () => adjust(p, 'stock_in', 2)),
      ...Array.from({ length: 10 }, () => () => adjust(p, 'stock_out', 3)),
    ]);
    expect(messages(res).every((m) => /INSUFFICIENT_STOCK/.test(m))).toBe(true);
    const rows = (
      await real.admin.query<{ quantity_delta: number; balance_after: number }>(
        'select quantity_delta, balance_after from public.stock_movements where product_id=$1 order by id',
        [p],
      )
    ).rows;
    let running = 0;
    for (const m of rows) {
      running += m.quantity_delta;
      expect(m.balance_after).toBe(running);
      expect(m.balance_after).toBeGreaterThanOrEqual(0);
    }
    expect(Number(await scalar('select stock_qty from public.products where id=$1', [p]))).toBe(
      running,
    );
  });
});

describe('konkurensi nyata: keuangan', () => {
  let capital: string;
  let additional: string;
  let shared: string;
  let otherIncome: string;

  beforeAll(async () => {
    capital = await fund('BTWP', 'initial_capital');
    additional = await fund('BTWP', 'additional_funds');
    otherIncome = await fund('BTWP', 'other_income');
    shared = await fund(null, 'initial_capital');
    await asUser(real.pool, SA, (c) => c.query('select public.open_cash_session($1)', [btwp]));
    await asUser(real.pool, SA, (c) => c.query('select public.open_cash_session($1)', [buwp]));
    await income(FIN_AB, btwp, capital, 100_000);
    await income(FIN_AB, btwp, additional, 100_000);
    await income(FIN_AB, btwp, shared, 100_000);
  }, 60_000);

  it('buka sesi kas serentak: tepat satu berhasil, lainnya SESSION_ALREADY_OPEN', async () => {
    await real.admin.query(
      `update public.cash_sessions set status='closed', counted_cash=0, counted_by=$2, counted_at=now(), system_balance_at_close=0, difference=0, closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [buwp, SA],
    );
    const res = await settleAll(
      Array.from(
        { length: 8 },
        () => () =>
          asUser(real.pool, SA, (c) => c.query('select public.open_cash_session($1)', [buwp])),
      ),
    );
    expect(countOk(res)).toBe(1);
    expect(messages(res).every((m) => /SESSION_ALREADY_OPEN/.test(m))).toBe(true);
    expect(
      Number(
        await scalar(
          `select count(*) from public.cash_sessions where organization_id=$1 and status='open'`,
          [buwp],
        ),
      ),
    ).toBe(1);
  });

  it('10 pengeluaran serentak Rp30.000 dari dana Rp100.000: tepat 3 berhasil; saldo 10.000 dan tidak pernah negatif', async () => {
    const res = await settleAll(
      Array.from(
        { length: 10 },
        () => () => expense(FIN_AB, btwp, 30_000, [{ fund_source_id: capital, amount: 30_000 }]),
      ),
    );
    expect(countOk(res)).toBe(3);
    expect(messages(res).every((m) => /INSUFFICIENT_FUND/.test(m))).toBe(true);
    expect(await bal(capital)).toBe(10_000);
  });

  it('urutan sumber dana terbalik pada pengeluaran serentak tidak menimbulkan deadlock', async () => {
    await income(FIN_AB, btwp, otherIncome, 500_000);
    await income(FIN_AB, btwp, additional, 400_000);
    const before = (await bal(additional)) + (await bal(otherIncome));
    const a = [
      { fund_source_id: additional, amount: 1_000 },
      { fund_source_id: otherIncome, amount: 1_000 },
    ];
    const b = [...a].reverse();
    const res = await settleAll([
      ...Array.from({ length: 15 }, () => () => expense(FIN_AB, btwp, 2_000, a)),
      ...Array.from({ length: 15 }, () => () => expense(FIN_AB, btwp, 2_000, b)),
    ]);
    expect(messages(res).filter((m) => /deadlock/i.test(m))).toEqual([]);
    expect(countOk(res)).toBe(30);
    expect((await bal(additional)) + (await bal(otherIncome))).toBe(before - 30 * 2_000);
  });

  it('dana bersama dipakai dua organisasi serentak: total pemakaian tidak melebihi saldo', async () => {
    await real.admin.query(
      `insert into public.organization_members (user_id, organization_id, access_level, permissions) values ($1,$2,'manage','{finance.record}') on conflict do nothing`,
      [FIN_AB, buwp],
    );
    const start = await bal(shared); // 100.000
    const res = await settleAll([
      ...Array.from(
        { length: 5 },
        () => () => expense(FIN_AB, btwp, 40_000, [{ fund_source_id: shared, amount: 40_000 }]),
      ),
      ...Array.from(
        { length: 5 },
        () => () => expense(FIN_AB, buwp, 40_000, [{ fund_source_id: shared, amount: 40_000 }]),
      ),
    ]);
    expect(countOk(res)).toBe(Math.floor(start / 40_000)); // 2
    expect(messages(res).every((m) => /INSUFFICIENT_FUND/.test(m))).toBe(true);
    expect(await bal(shared)).toBe(start - countOk(res) * 40_000);
    const owners = (
      await real.admin.query<{ code: string }>(
        `select distinct o.code from public.cash_transactions ct join public.organizations o on o.id=ct.organization_id where ct.kind='expense' and ct.description='Belanja konkurensi' and ct.amount=40000`,
      )
    ).rows;
    expect(owners.length).toBeGreaterThan(0);
  });

  it('pembalikan serentak atas satu pengeluaran: tepat satu berhasil, lainnya ALREADY_REVERSED, saldo pulih sekali', async () => {
    const e = await expense(FIN_A, btwp, 5_000, [{ fund_source_id: additional, amount: 5_000 }]);
    const id = e.rows[0].record_expense.cash_transaction_id as string;
    const before = await bal(additional);
    const res = await settleAll(
      Array.from(
        { length: 8 },
        () => () =>
          asUser(real.pool, FIN_A, (c) =>
            c.query('select public.reverse_cash_transaction($1,$2)', [id, 'Pembalikan serentak']),
          ),
      ),
    );
    expect(countOk(res)).toBe(1);
    expect(messages(res).every((m) => /ALREADY_REVERSED/.test(m))).toBe(true);
    expect(await bal(additional)).toBe(before + 5_000);
    expect(
      Number(
        await scalar('select count(*) from public.cash_transactions where reverses_id=$1', [id]),
      ),
    ).toBe(1);
  });

  it('pembalikan pemasukan melawan pengeluaran serentak pada dana yang sama: saldo tidak pernah negatif', async () => {
    const f = await fund('BUWP', 'other_income');
    const inc = (await income(FIN_AB, buwp, f, 10_000)).rows[0].record_income
      .cash_transaction_id as string;
    const res = await settleAll([
      () =>
        asUser(real.pool, FIN_AB, (c) =>
          c.query('select public.reverse_cash_transaction($1,$2)', [inc, 'Salah input']),
        ),
      ...Array.from(
        { length: 4 },
        () => () => expense(FIN_AB, buwp, 4_000, [{ fund_source_id: f, amount: 4_000 }]),
      ),
    ]);
    expect(messages(res).every((m) => /INSUFFICIENT_FUND/.test(m))).toBe(true);
    expect(await bal(f)).toBeGreaterThanOrEqual(0);
  });

  it('invarian akhir: semua header seimbang dengan alokasinya dan tidak ada saldo (selain selisih kas) negatif', async () => {
    const bad = await real.admin.query(`
      select ct.id from public.cash_transactions ct
      left join (select cash_transaction_id, sum(amount) s from public.cash_transaction_allocations group by 1) a on a.cash_transaction_id = ct.id
      where coalesce(a.s, 0) <> ct.amount`);
    expect(bad.rows).toEqual([]);
    const negative = await real.admin.query(
      `select id from public.fund_sources where source_type <> 'cash_variance' and public._fund_balance(id) < 0`,
    );
    expect(negative.rows).toEqual([]);
  });
});
