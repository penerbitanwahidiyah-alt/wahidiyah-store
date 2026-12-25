import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';
import { buildWorld, call } from './fixtures-sales';
import type { World } from './fixtures-sales';

let w: World;
let db: PGlite;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let key = 0;
const uid = () => `00000000-0000-4000-9600-${String(++key).padStart(12, '0')}`;
const NOW_FROM = new Date(Date.now() - 2 * 86400e3).toISOString();
const NOW_TO = new Date(Date.now() + 2 * 86400e3).toISOString();

const setCombined = (sub: string, user: string, allowed: boolean | null) =>
  call(db, sub, 'select public.set_combined_access($1,$2)', [user, allowed]);
const ctx = async (sub: string) =>
  (await call<{ r: Json }>(db, sub, 'select public.get_my_context() as r'))[0]!.r;
const dash = async (sub: string, org: string | null) =>
  (
    await call<{ r: Json }>(db, sub, 'select public.dashboard_summary($1,$2,$3) as r', [
      org,
      NOW_FROM,
      NOW_TO,
    ])
  )[0]!.r;
const flag = async (id: string) =>
  (
    await db.query<{ f: boolean }>(
      'select can_view_combined as f from public.profiles where id=$1',
      [id],
    )
  ).rows[0]!.f;
const auditCount = async () =>
  Number(
    (
      await db.query<{ n: string }>(
        `select count(*)::text n from public.audit_logs where action='user.combined_access'`,
      )
    ).rows[0]!.n,
  );

beforeAll(async () => {
  db = await createDb();
  w = await buildWorld(db);
  const { btwp, buwp, users } = w;
  const mk = async (org: string, name: string, price: number) =>
    (
      await db.query<{ id: string }>(
        `insert into public.products (organization_id, name, price, created_by) values ($1,$2,$3,$4) returning id`,
        [org, name, price, users.SA],
      )
    ).rows[0]!.id;
  const kopi = await mk(btwp, 'Kopi', 7500);
  const kopiB = await mk(buwp, 'Kopi BUWP', 5000);
  for (const p of [kopi, kopiB])
    await call(db, users.SA, `select public.adjust_stock($1,'stock_in',50,'Stok awal')`, [p]);
  await call(db, users.SA, 'select public.open_cash_session($1)', [btwp]);
  await call(db, users.SA, 'select public.open_sales_session($1)', [btwp]);
  await call(db, users.SA, 'select public.open_cash_session($1)', [buwp]);
  await call(db, users.SA, 'select public.open_sales_session($1)', [buwp]);
  await call(
    db,
    users.KAS,
    "select public.create_sale($1,$2,$3::jsonb,10000,null, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)",
    [btwp, uid(), JSON.stringify([{ product_id: kopi, quantity: 1 }])],
  ); // 7.500
  await call(
    db,
    users.REP_B,
    "select public.create_sale($1,$2,$3::jsonb,10000,null, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)",
    [buwp, uid(), JSON.stringify([{ product_id: kopiB, quantity: 2 }])],
  ); // 10.000
});

describe('kolom can_view_combined dan can_use_combined', () => {
  it('default false untuk semua akun; Super Admin selalu boleh memakai mode Gabungan', async () => {
    for (const id of Object.values(w.users)) expect(await flag(id)).toBe(false);
    const rows = async (sub: string) =>
      (await call<{ r: boolean }>(db, sub, 'select public.can_use_combined() as r'))[0]!.r;
    expect(await rows(w.users.SA)).toBe(true);
    expect(await rows(w.users.KAS)).toBe(false);
  });

  it('klien tidak dapat mengubah flag langsung, termasuk Super Admin dan pemilik akun', async () => {
    for (const sub of [w.users.KAS, w.users.SA]) {
      expect(
        await expectDbError(
          call(db, sub, 'update public.profiles set can_view_combined = true where id=$1', [
            w.users.KAS,
          ]),
        ),
      ).toMatch(/permission denied/i);
    }
    expect(await flag(w.users.KAS)).toBe(false);
  });
});

describe('set_combined_access', () => {
  it('hanya Super Admin; pengguna tidak dapat memberi dirinya sendiri; anon ditolak', async () => {
    expect(await expectDbError(setCombined(w.users.KAS, w.users.KAS, true))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(setCombined(w.users.REP_A, w.users.KAS, true))).toMatch(/FORBIDDEN/);
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query('select public.set_combined_access($1,true)', [w.users.KAS]),
        ),
      ),
    ).toMatch(/permission denied/i);
    expect(await flag(w.users.KAS)).toBe(false);
  });

  it('validasi: null ditolak; target tidak ada, Super Admin, atau tidak aktif: NOT_FOUND', async () => {
    expect(await expectDbError(setCombined(w.users.SA, w.users.KAS, null))).toMatch(
      /VALIDATION_ERROR/,
    );
    expect(
      await expectDbError(setCombined(w.users.SA, '00000000-0000-4000-8000-00000000ffff', true)),
    ).toMatch(/NOT_FOUND/);
    expect(await expectDbError(setCombined(w.users.SA, w.users.SA, true))).toMatch(/NOT_FOUND/);
    await db.query('update public.profiles set is_active=false where id=$1', [w.users.X]);
    expect(await expectDbError(setCombined(w.users.SA, w.users.X, true))).toMatch(/NOT_FOUND/);
    await db.query('update public.profiles set is_active=true where id=$1', [w.users.X]);
  });

  it('memberi dan mencabut akses; audit mencatat pelaku serta nilai sebelum/sesudah; nilai sama tidak menambah audit', async () => {
    const before = await auditCount();
    await setCombined(w.users.SA, w.users.KAS, true);
    expect(await flag(w.users.KAS)).toBe(true);
    await setCombined(w.users.SA, w.users.KAS, true); // tanpa perubahan
    expect(await auditCount()).toBe(before + 1);
    const a = (
      await db.query<{ actor_id: string; entity_id: string; old_values: Json; new_values: Json }>(
        `select actor_id, entity_id, old_values, new_values from public.audit_logs where action='user.combined_access' order by id desc limit 1`,
      )
    ).rows[0]!;
    expect(a).toMatchObject({
      actor_id: w.users.SA,
      entity_id: w.users.KAS,
      old_values: { can_view_combined: false },
      new_values: { can_view_combined: true },
    });
    expect((await ctx(w.users.KAS)).profile.can_view_combined).toBe(true);
    await setCombined(w.users.SA, w.users.KAS, false);
    expect(await flag(w.users.KAS)).toBe(false);
    expect((await ctx(w.users.KAS)).profile.can_view_combined).toBe(false);
  });

  it('akun yang dinonaktifkan tidak lagi dianggap boleh memakai mode Gabungan', async () => {
    await setCombined(w.users.SA, w.users.KAS, true);
    await db.query('update public.profiles set is_active=false where id=$1', [w.users.KAS]);
    expect(
      (await call<{ r: boolean }>(db, w.users.SA, 'select public.can_use_combined() as r'))[0]!.r,
    ).toBe(true);
    await db.query('update public.profiles set is_active=true where id=$1', [w.users.KAS]);
    await setCombined(w.users.SA, w.users.KAS, false);
  });
});

describe('dashboard_summary mode Gabungan', () => {
  it('tanpa persetujuan: FORBIDDEN untuk akun biasa; Super Admin melihat semua organisasi dan keuangan', async () => {
    expect(await expectDbError(dash(w.users.KAS, null))).toMatch(/FORBIDDEN/);
    const all = await dash(w.users.SA, null);
    expect(all.sales).toMatchObject({ total: 17_500, tx_count: 2 });
    expect(all.finance_visible).toBe(true);
  });

  it('dengan persetujuan: hanya data organisasi tempat ia menjadi anggota; keuangan gabungan tetap tertutup', async () => {
    await setCombined(w.users.SA, w.users.KAS, true);
    const r = await dash(w.users.KAS, null);
    expect(r.sales).toMatchObject({ total: 7_500, tx_count: 1 }); // BUWP tidak ikut (RLS)
    expect(r).toMatchObject({ finance_visible: false, expenses_net: null, cash_balance: null });
    expect(r.recent.every((x: Json) => x.receipt_no.startsWith('BTWP-'))).toBe(true);
  });

  it('persetujuan tidak membuka data lain: transaksi organisasi lain tetap tak terlihat; laporan, visibilitas, dan penjualan lintas organisasi ditolak', async () => {
    const seen = await call<{ organization_id: string }>(
      db,
      w.users.KAS,
      'select distinct organization_id from public.transactions',
    );
    expect(seen.map((r) => r.organization_id)).toEqual([w.btwp]);
    expect(
      await expectDbError(
        call(db, w.users.KAS, 'select public.report_sales(null,$1,$2)', [NOW_FROM, NOW_TO]),
      ),
    ).toMatch(/FORBIDDEN/);
    expect(
      await expectDbError(
        call(db, w.users.KAS, `select public.set_visibility('stock_info', false)`),
      ),
    ).toMatch(/FORBIDDEN/);
    expect(
      await expectDbError(
        call(
          db,
          w.users.KAS,
          "select public.create_sale($1,$2,$3::jsonb,10000,null, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)",
          [w.buwp, uid(), JSON.stringify([])],
        ),
      ),
    ).toMatch(/NOT_FOUND/);
  });

  it('dicabut: kembali FORBIDDEN', async () => {
    await setCombined(w.users.SA, w.users.KAS, false);
    expect(await expectDbError(dash(w.users.KAS, null))).toMatch(/FORBIDDEN/);
  });

  it('dashboard per organisasi tidak berubah: anggota melihat organisasinya, non-anggota NOT_FOUND', async () => {
    expect((await dash(w.users.KAS, w.btwp)).sales.total).toBe(7_500);
    expect(await expectDbError(dash(w.users.KAS, w.buwp))).toMatch(/NOT_FOUND/);
  });
});
