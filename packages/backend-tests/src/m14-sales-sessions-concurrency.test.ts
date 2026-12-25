import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, settleAll, startRealPg } from './pg-harness';
import type { RealPg } from './pg-harness';

const SA = '00000000-0000-4000-8000-000000000001';
let real: RealPg;
let btwp: string;
let product: string;
let seq = 0;

const scalar = async <T>(sql: string, params: unknown[] = []) =>
  Object.values((await real.admin.query(sql, params)).rows[0]!)[0] as T;
const run = (sql: string, params: unknown[]) => asUser(real.pool, SA, (c) => c.query(sql, params));
const sell = (session: string) => () =>
  run('select public.create_sale($1,$2,$3::jsonb,1000,null,p_sales_session_id => $4)', [
    btwp,
    `00000000-0000-4000-9700-${String(++seq).padStart(12, '0')}`,
    JSON.stringify([{ product_id: product, quantity: 1 }]),
    session,
  ]);

beforeAll(async () => {
  real = await startRealPg();
  await real.admin.query('insert into auth.users (id, email) values ($1,$2)', [SA, 'sa@x.test']);
  await real.admin.query(
    `insert into public.profiles (id, email, full_name, role) values ($1,'sa@x.test','SA','super_admin')`,
    [SA],
  );
  btwp = await scalar<string>(`select id from public.organizations where code='BTWP'`);
  await run('select public.open_cash_session($1)', [btwp]);
  await run(`insert into public.products (organization_id, name, price) values ($1,'Kopi',1000)`, [
    btwp,
  ]);
  product = await scalar<string>(`select id from public.products where name='Kopi'`);
  await run(`select public.adjust_stock($1,'stock_in',1000,'Stok awal')`, [product]);
}, 120_000);
afterAll(async () => {
  await real.stop();
});

describe('konkurensi nyata: sesi penjualan', () => {
  it('8 pembukaan serentak: tepat satu berhasil', async () => {
    const res = await settleAll(
      Array.from({ length: 8 }, () => () => run('select public.open_sales_session($1)', [btwp])),
    );
    expect(res.filter((r) => r.ok).length).toBe(1);
    for (const r of res) if (!r.ok) expect(r.message).toMatch(/SALES_SESSION_ALREADY_OPEN/);
  });

  it('penutupan di tengah penjualan serentak: tidak ada penjualan setelah waktu tutup', async () => {
    const id = await scalar<string>(
      `select id from public.sales_sessions where organization_id=$1 and status='open'`,
      [btwp],
    );
    const tasks: Array<() => Promise<unknown>> = [];
    for (let i = 0; i < 15; i++) tasks.push(sell(id));
    tasks.push(() => run('select public.close_sales_session($1)', [id]));
    for (let i = 0; i < 15; i++) tasks.push(sell(id));
    const res = await settleAll(tasks);
    expect(res[15]!.ok).toBe(true);
    for (const r of res) if (!r.ok) expect(r.message).toMatch(/SALES_SESSION_CLOSED/);
    const successes = res.filter((r, i) => i !== 15 && r.ok).length;
    expect(
      Number(
        await scalar(`select count(*) from public.transactions where sales_session_id=$1`, [id]),
      ),
    ).toBe(successes);
    // now() = awal transaksi; yang penting tidak ada insert yang lolos sesudah penutupan ter-commit.
    const after = await settleAll([sell(id)]);
    expect(after[0]!.ok).toBe(false);
  });

  it('buka sesi penjualan vs tutup kas serentak (20x): tidak pernah sesi terbuka di bawah kas tertutup', async () => {
    for (let i = 0; i < 20; i++) {
      const cash = await scalar<string>(
        `select id from public.cash_sessions where organization_id=$1 and status='open'`,
        [btwp],
      );
      const expected = await scalar<string>('select public._session_balance($1)::text', [cash]);
      await run('select public.submit_cash_count($1,$2)', [cash, expected]);
      const open = () => run('select public.open_sales_session($1)', [btwp]);
      const close = () => run('select public.close_cash_session($1,null)', [cash]);
      const res = await settleAll(i % 2 ? [open, close] : [close, open]);
      expect(res.filter((r) => r.ok).length).toBe(1);
      expect(
        Number(
          await scalar(
            `select count(*) from public.sales_sessions s join public.cash_sessions c on c.id=s.cash_session_id
              where s.status='open' and c.status='closed'`,
          ),
        ),
      ).toBe(0);
      const id = await real.admin.query(
        `select id from public.sales_sessions where status='open' and organization_id=$1`,
        [btwp],
      );
      if (id.rows[0]) await run('select public.close_sales_session($1)', [id.rows[0].id]);
      else await run('select public.open_cash_session($1)', [btwp]);
    }
  });
});
