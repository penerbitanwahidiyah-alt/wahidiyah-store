import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';

const SA = '00000000-0000-4000-8000-000000000001';
const KAS = '00000000-0000-4000-8000-0000000000a1'; // BTWP: pos.sell
const KAS_OV = '00000000-0000-4000-8000-0000000000a2'; // BTWP: pos.sell + pos.oversell
const KAS_VOID = '00000000-0000-4000-8000-0000000000a3'; // BTWP: pos.sell + pos.void
const KAS_B = '00000000-0000-4000-8000-0000000000b1'; // BUWP: pos.sell
const VIEWER = '00000000-0000-4000-8000-0000000000c2'; // BTWP view
const FIN_ONLY = '00000000-0000-4000-8000-0000000000c3'; // BTWP: finance.record saja
const ADM_X = '00000000-0000-4000-8000-0000000000c1'; // tanpa akses
const OFF = '00000000-0000-4000-8000-0000000000d1'; // nonaktif (pos.sell)

let db: PGlite;
let btwp: string;
let buwp: string;
let kopi: string; // 7500.50, stok 10
let teh: string; // 5000, stok 3
let roti: string; // 10000, stok 0
let mati: string; // nonaktif
let gratis: string; // harga 0
let kopiB: string; // BUWP

const auth = (sub: string) => ({ role: 'authenticated' as const, sub });
const q = <T>(sub: string, sql: string, params: unknown[] = []) =>
  as(db, auth(sub), async (tx) => (await tx.query<T>(sql, params)).rows);
const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0]!;
const countOf = async (table: string, where = 'true') =>
  Number(
    (await one<{ n: string }>(`select count(*)::text as n from public.${table} where ${where}`)).n,
  );

type Sale = {
  transaction_id: string;
  receipt_no: string;
  status: string;
  total_amount: number;
  amount_received: number;
  change_amount: number;
  has_oversell: boolean;
  replayed: boolean;
  created_by_name: string;
  items: Array<{
    product_id: string;
    product_name: string;
    unit_price: number;
    quantity: number;
    subtotal: number;
  }>;
};
let keySeq = 0;
const key = () => `00000000-0000-4000-9000-${String(++keySeq).padStart(12, '0')}`;
const sale = async (
  sub: string,
  org: string,
  items: unknown,
  received: number,
  opts: { key?: string; reason?: string | null } = {},
) =>
  (
    await q<{ r: Sale }>(
      sub,
      "select public.create_sale($1,$2,$3::jsonb,$4,$5, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid) as r",
      [org, opts.key ?? key(), JSON.stringify(items), received, opts.reason ?? null],
    )
  )[0]!.r;
const voidSale = async (sub: string, id: string, reason = 'Salah input kasir') =>
  (
    await q<{
      r: {
        void_cash_transaction_id: string;
        restored_items: Array<{ product_id: string; quantity: number }>;
      };
    }>(sub, 'select public.void_sale($1,$2) as r', [id, reason])
  )[0]!.r;
const stock = async (p: string) =>
  (await one<{ s: number }>('select stock_qty as s from public.products where id=$1', [p])).s;
async function fund(org: 'BTWP' | 'BUWP'): Promise<string> {
  return (
    await one<{ id: string }>(
      `select f.id from public.fund_sources f join public.organizations o on o.id=f.organization_id where o.code=$1 and f.source_type='sales_proceeds'`,
      [org],
    )
  ).id;
}
const salesBal = async (org: 'BTWP' | 'BUWP') =>
  Number(
    (await one<{ b: string }>('select public._fund_balance($1)::text as b', [await fund(org)])).b,
  );
const snapshot = async () => ({
  tx: await countOf('transactions'),
  items: await countOf('transaction_items'),
  mv: await countOf('stock_movements'),
  ct: await countOf('cash_transactions'),
  audit: await countOf('audit_logs'),
  stock: [await stock(kopi), await stock(teh), await stock(roti)],
  bal: await salesBal('BTWP'),
});
const adjust = (product: string, qty: number) =>
  q(SA, `select public.adjust_stock($1,'adjustment',$2,'Penyesuaian uji')`, [product, qty]);

beforeAll(async () => {
  db = await createDb();
  const users: Array<[string, string, string, boolean]> = [
    [SA, 'sa', 'super_admin', true],
    [KAS, 'kas', 'admin', true],
    [KAS_OV, 'ov', 'admin', true],
    [KAS_VOID, 'void', 'admin', true],
    [KAS_B, 'kb', 'admin', true],
    [VIEWER, 'view', 'admin', true],
    [FIN_ONLY, 'fin', 'admin', true],
    [ADM_X, 'x', 'admin', true],
    [OFF, 'off', 'admin', false],
  ];
  for (const [id, k, role, active] of users) {
    await db.query('insert into auth.users (id, email) values ($1,$2)', [id, `${k}@example.test`]);
    await db.query(
      'insert into public.profiles (id, email, full_name, role, is_active) values ($1,$2,$3,$4,$5)',
      [id, `${k}@example.test`, `Nama ${k}`, role, active],
    );
  }
  btwp = (await one<{ id: string }>(`select id from public.organizations where code='BTWP'`)).id;
  buwp = (await one<{ id: string }>(`select id from public.organizations where code='BUWP'`)).id;
  await db.query(
    `insert into public.organization_members (user_id, organization_id, access_level, permissions) values
       ($1,$2,'manage','{pos.sell}'), ($3,$2,'manage','{pos.sell,pos.oversell}'), ($4,$2,'manage','{pos.sell,pos.void}'),
       ($5,$6,'manage','{pos.sell}'), ($7,$2,'view','{report.view}'), ($8,$2,'manage','{finance.record}'),
       ($9,$2,'manage','{pos.sell}')`,
    [KAS, btwp, KAS_OV, KAS_VOID, KAS_B, buwp, VIEWER, FIN_ONLY, OFF],
  );
  const mk = async (org: string, name: string, price: number, active = true) =>
    (
      await one<{ id: string }>(
        `insert into public.products (organization_id, name, price, is_active, created_by) values ($1,$2,$3,$4,$5) returning id`,
        [org, name, price, active, SA],
      )
    ).id;
  kopi = await mk(btwp, 'Kopi', 7500.5);
  teh = await mk(btwp, 'Teh', 5000);
  roti = await mk(btwp, 'Roti', 10000);
  mati = await mk(btwp, 'Produk Mati', 2000, false);
  gratis = await mk(btwp, 'Gratisan', 0);
  kopiB = await mk(buwp, 'Kopi BUWP', 5000);
  await q(SA, 'select public.open_cash_session($1)', [btwp]);
  await q(SA, 'select public.open_sales_session($1)', [btwp]);
  await q(SA, 'select public.open_cash_session($1)', [buwp]);
  await q(SA, 'select public.open_sales_session($1)', [buwp]);
  await adjust(kopi, 10);
  await adjust(teh, 3);
  await adjust(mati, 5);
  await adjust(gratis, 5);
  await adjust(kopiB, 5);
});

describe('create_sale: penjualan tunai (POS-3, POS-4, POS-5, POS-6, POS-7)', () => {
  let first: Sale;

  it('Kopi×2 + Teh×1: total, kembalian, struk, stok, pergerakan, kas masuk, dan audit tercatat atomik', async () => {
    const s0 = await snapshot();
    first = await sale(
      KAS,
      btwp,
      [
        { product_id: kopi, quantity: 2 },
        { product_id: teh, quantity: 1 },
      ],
      50_000,
    );
    expect(first).toMatchObject({
      status: 'completed',
      total_amount: 20001,
      amount_received: 50_000,
      change_amount: 29_999,
      has_oversell: false,
      replayed: false,
      created_by_name: 'Nama kas',
    });
    expect(first.receipt_no).toBe('BTWP-00001');
    expect(
      first.items.map((i) => [i.product_name, i.unit_price, i.quantity, i.subtotal]).sort(),
    ).toEqual([
      ['Kopi', 7500.5, 2, 15001],
      ['Teh', 5000, 1, 5000],
    ]);
    expect(await stock(kopi)).toBe(s0.stock[0]! - 2);
    expect(await stock(teh)).toBe(s0.stock[1]! - 1);
    const mv = (
      await db.query<{
        product_id: string;
        movement_type: string;
        quantity_delta: number;
        balance_after: number;
        transaction_id: string;
      }>(
        `select product_id, movement_type::text, quantity_delta, balance_after, transaction_id from public.stock_movements where transaction_id=$1 order by quantity_delta`,
        [first.transaction_id],
      )
    ).rows;
    expect(mv).toHaveLength(2);
    expect(mv.every((m) => m.movement_type === 'sale' && m.quantity_delta < 0)).toBe(true);
    expect(mv.find((m) => m.product_id === kopi)?.balance_after).toBe(8);
    const ct = await one<{
      kind: string;
      direction: string;
      amount: string;
      cash_session_id: string;
      fund: string;
    }>(
      `select ct.kind::text, ct.direction::text, ct.amount::text, ct.cash_session_id, a.fund_source_id as fund from public.cash_transactions ct join public.cash_transaction_allocations a on a.cash_transaction_id=ct.id where ct.transaction_id=$1`,
      [first.transaction_id],
    );
    expect(ct).toMatchObject({
      kind: 'sale',
      direction: 'in',
      amount: '20001.00',
      fund: await fund('BTWP'),
    });
    expect(ct.cash_session_id).toBe(
      (
        await one<{ id: string }>(
          `select id from public.cash_sessions where organization_id=$1 and status='open'`,
          [btwp],
        )
      ).id,
    );
    expect(await salesBal('BTWP')).toBe(s0.bal + 20001);
    const a = await one<{
      actor_id: string;
      new_values: { receipt_no: string; total_amount: number; item_count: number };
    }>(
      `select actor_id, new_values from public.audit_logs where action='sale.create' and entity_id=$1`,
      [first.transaction_id],
    );
    expect(a).toMatchObject({
      actor_id: KAS,
      new_values: { receipt_no: 'BTWP-00001', total_amount: 20001, item_count: 2 },
    });
  });

  it('harga dan nama tersimpan sebagai snapshot: perubahan harga produk tidak mengubah transaksi lama (BR-15)', async () => {
    await db.query('update public.products set price = 9000 where id=$1', [kopi]);
    const item = await one<{ unit_price: string; subtotal: string }>(
      `select unit_price::text, subtotal::text from public.transaction_items where transaction_id=$1 and product_id=$2`,
      [first.transaction_id, kopi],
    );
    expect(item).toEqual({ unit_price: '7500.50', subtotal: '15001.00' });
    const s2 = await sale(KAS, btwp, [{ product_id: kopi, quantity: 1 }], 10_000);
    expect(s2.total_amount).toBe(9000); // harga baru dari database, bukan dari klien
    await db.query('update public.products set price = 7500.5 where id=$1', [kopi]);
  });

  it('baris produk sama digabung; total memakai harga database', async () => {
    const r = await sale(
      KAS,
      btwp,
      [
        { product_id: teh, quantity: 1 },
        { product_id: teh, quantity: 1 },
      ],
      20_000,
    );
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ quantity: 2, subtotal: 10_000 });
    expect(r.change_amount).toBe(10_000);
  });

  it('uang pas diterima (kembalian 0); nomor struk berurutan tanpa celah', async () => {
    const before = await countOf('transactions', `organization_id='${btwp}'`);
    await adjust(kopi, 10);
    const r = await sale(KAS, btwp, [{ product_id: kopi, quantity: 1 }], 7500.5);
    expect(r.change_amount).toBe(0);
    expect(r.receipt_no).toBe(`BTWP-${String(before + 1).padStart(5, '0')}`);
  });

  it.each([
    ['kurang dari total', 100],
    ['nol', 0],
    ['negatif', -5],
    ['3 desimal', 10_000.005],
    ['melebihi batas', 1_000_000_000_000],
  ])('uang diterima %s ditolak PAYMENT_INSUFFICIENT tanpa efek samping', async (_l, received) => {
    const before = await snapshot();
    expect(
      await expectDbError(sale(KAS, btwp, [{ product_id: kopi, quantity: 1 }], received)),
    ).toMatch(/PAYMENT_INSUFFICIENT/);
    expect(await snapshot()).toEqual(before);
  });

  it.each([
    ['daftar kosong', []],
    ['bukan array', { product_id: 'x' }],
    ['elemen bukan objek', ['teks']],
    ['kuantitas nol', [{ product_id: 'KOPI', quantity: 0 }]],
    ['kuantitas negatif', [{ product_id: 'KOPI', quantity: -1 }]],
    ['kuantitas 10000', [{ product_id: 'KOPI', quantity: 10_000 }]],
    ['kuantitas pecahan', [{ product_id: 'KOPI', quantity: 1.5 }]],
    ['id bukan uuid', [{ product_id: 'bukan-uuid', quantity: 1 }]],
    ['tanpa product_id', [{ quantity: 1 }]],
    [
      'gabungan melebihi 9999',
      [
        { product_id: 'KOPI', quantity: 9000 },
        { product_id: 'KOPI', quantity: 9000 },
      ],
    ],
    ['101 baris', 'BANYAK'],
  ])('item tidak valid: %s -> VALIDATION_ERROR tanpa efek samping', async (_l, raw) => {
    const items =
      raw === 'BANYAK'
        ? Array.from({ length: 101 }, () => ({ product_id: kopi, quantity: 1 }))
        : JSON.parse(JSON.stringify(raw).replaceAll('KOPI', kopi));
    const before = await snapshot();
    expect(await expectDbError(sale(KAS, btwp, items, 1_000_000))).toMatch(/VALIDATION_ERROR/);
    expect(await snapshot()).toEqual(before);
  });

  it('total nol (semua produk gratis) dan kunci idempotency kosong ditolak', async () => {
    expect(
      await expectDbError(sale(KAS, btwp, [{ product_id: gratis, quantity: 1 }], 1000)),
    ).toMatch(/VALIDATION_ERROR/);
    expect(
      await expectDbError(
        q(
          KAS,
          `select public.create_sale($1,null,$2::jsonb,10000,null, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)`,
          [btwp, JSON.stringify([{ product_id: kopi, quantity: 1 }])],
        ),
      ),
    ).toMatch(/VALIDATION_ERROR/);
  });

  it('produk nonaktif, milik organisasi lain, atau tidak dikenal: PRODUCT_INACTIVE; satu baris buruk membatalkan seluruh penjualan', async () => {
    const before = await snapshot();
    for (const bad of [mati, kopiB, '00000000-0000-4000-8000-00000000ffff']) {
      expect(
        await expectDbError(
          sale(
            KAS,
            btwp,
            [
              { product_id: kopi, quantity: 1 },
              { product_id: bad, quantity: 1 },
            ],
            100_000,
          ),
        ),
      ).toMatch(/PRODUCT_INACTIVE/);
    }
    expect(await snapshot()).toEqual(before);
  });
});

describe('stok tidak cukup dan oversell berizin (POS-7, POS-8, D-005)', () => {
  it('tanpa izin: INSUFFICIENT_STOCK; baris kedua kurang membatalkan seluruhnya (baris pertama tidak berkurang)', async () => {
    const before = await snapshot();
    expect(
      await expectDbError(
        sale(
          KAS,
          btwp,
          [
            { product_id: teh, quantity: 1 },
            { product_id: roti, quantity: 1 },
          ],
          100_000,
        ),
      ),
    ).toMatch(/INSUFFICIENT_STOCK/);
    expect(
      await expectDbError(
        sale(KAS, btwp, [{ product_id: roti, quantity: 1 }], 100_000, { reason: 'Mohon dijual' }),
      ),
    ).toMatch(/INSUFFICIENT_STOCK/);
    expect(await snapshot()).toEqual(before);
  });

  it('berizin pos.oversell tetapi tanpa alasan yang cukup: OVERSELL_REASON_REQUIRED', async () => {
    const before = await snapshot();
    for (const reason of [null, '', 'ab', '   ']) {
      expect(
        await expectDbError(
          sale(KAS_OV, btwp, [{ product_id: roti, quantity: 2 }], 100_000, { reason }),
        ),
      ).toMatch(/OVERSELL_REASON_REQUIRED/);
    }
    expect(await snapshot()).toEqual(before);
  });

  it('oversell dengan alasan: tersimpan dengan flag, stok negatif, audit; status stok menandai selisih', async () => {
    const r = await sale(KAS_OV, btwp, [{ product_id: roti, quantity: 2 }], 20_000, {
      reason: '  Stok belum sempat diinput  ',
    });
    expect(r.has_oversell).toBe(true);
    expect(await stock(roti)).toBe(-2);
    const t = await one<{ has_oversell: boolean; oversell_reason: string }>(
      'select has_oversell, oversell_reason from public.transactions where id=$1',
      [r.transaction_id],
    );
    expect(t).toEqual({ has_oversell: true, oversell_reason: 'Stok belum sempat diinput' });
    const mv = await one<{ balance_after: number }>(
      `select balance_after from public.stock_movements where transaction_id=$1`,
      [r.transaction_id],
    );
    expect(mv.balance_after).toBe(-2);
    const a = await one<{ new_values: { has_oversell: boolean; oversell_reason: string } }>(
      `select new_values from public.audit_logs where action='sale.create' and entity_id=$1`,
      [r.transaction_id],
    );
    expect(a.new_values).toMatchObject({
      has_oversell: true,
      oversell_reason: 'Stok belum sempat diinput',
    });
    const status = (
      await q<{ status: string; has_deficit: boolean }>(
        KAS,
        `select status, has_deficit from public.v_stock_status where product_id=$1`,
        [roti],
      )
    )[0]!;
    expect(status).toEqual({ status: 'out', has_deficit: true });
    await adjust(roti, 12); // pulihkan: stok 10
  });

  it('alasan diberikan tetapi stok cukup: bukan oversell dan alasan tidak disimpan', async () => {
    const r = await sale(KAS_OV, btwp, [{ product_id: roti, quantity: 1 }], 10_000, {
      reason: 'Tidak perlu',
    });
    expect(r.has_oversell).toBe(false);
    const t = await one<{ oversell_reason: string | null }>(
      'select oversell_reason from public.transactions where id=$1',
      [r.transaction_id],
    );
    expect(t.oversell_reason).toBeNull();
  });
});

describe('idempotency (POS-9)', () => {
  beforeAll(async () => {
    await adjust(teh, 50);
    await adjust(kopi, 50);
  });

  it('kunci sama oleh pengguna sama: satu transaksi, stok berkurang sekali, hasil sama dengan replayed=true', async () => {
    const k = key();
    const before = await snapshot();
    const a = await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000, { key: k });
    const b = await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000, { key: k });
    expect(a.replayed).toBe(false);
    expect(b).toMatchObject({
      transaction_id: a.transaction_id,
      receipt_no: a.receipt_no,
      replayed: true,
    });
    const after = await snapshot();
    expect(after.tx).toBe(before.tx + 1);
    expect(after.ct).toBe(before.ct + 1);
    expect(after.stock[1]).toBe(before.stock[1]! - 1);
  });

  it('kunci sama dengan isi berbeda mengembalikan transaksi asli (klien wajib memakai kunci baru untuk keranjang baru)', async () => {
    const k = key();
    const a = await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000, { key: k });
    const b = await sale(KAS, btwp, [{ product_id: kopi, quantity: 3 }], 100_000, { key: k });
    expect(b.transaction_id).toBe(a.transaction_id);
    expect(b.items).toHaveLength(1);
    expect(b.items[0]?.product_name).toBe('Teh');
  });

  it('kunci milik pengguna lain di organisasi yang sama: CONFLICT; kunci sama di organisasi lain: diizinkan', async () => {
    const k = key();
    await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000, { key: k });
    expect(
      await expectDbError(sale(KAS_OV, btwp, [{ product_id: teh, quantity: 1 }], 5000, { key: k })),
    ).toMatch(/CONFLICT/);
    expect(
      (await sale(KAS_B, buwp, [{ product_id: kopiB, quantity: 1 }], 5000, { key: k })).replayed,
    ).toBe(false);
  });

  it('pemutaran ulang tetap dilayani walau kas sudah ditutup (respons hilang); keranjang baru ditolak SESSION_CLOSED', async () => {
    const k = key();
    const a = await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000, { key: k });
    await db.query(
      `update public.sales_sessions set status='closed', closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [btwp, SA],
    );
    await db.query(
      `update public.cash_sessions set status='closed', counted_cash=0, counted_by=$2, counted_at=now(), system_balance_at_close=0, difference=0, closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [btwp, SA],
    );
    expect(
      (await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000, { key: k })).transaction_id,
    ).toBe(a.transaction_id);
    expect(await expectDbError(sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000))).toMatch(
      /SESSION_CLOSED/,
    );
    await db.query(
      `update public.cash_sessions set status='open', closed_by=null, closed_at=null where id=(select id from public.cash_sessions where organization_id=$1 and status='closed' order by closed_at desc limit 1)`,
      [btwp],
    );
    await q(SA, 'select public.open_sales_session($1)', [btwp]);
  });
});

describe('otorisasi dan sesi kas (POS-10)', () => {
  beforeAll(async () => {
    await adjust(teh, 50);
    await adjust(kopi, 50);
  });

  const items = () => [{ product_id: teh, quantity: 1 }];

  it('tanpa pos.sell: FORBIDDEN; non-anggota, nonaktif, organisasi lain: NOT_FOUND; anon ditolak', async () => {
    expect(await expectDbError(sale(VIEWER, btwp, items(), 5000))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(sale(FIN_ONLY, btwp, items(), 5000))).toMatch(/FORBIDDEN/);
    for (const sub of [ADM_X, OFF, KAS_B])
      expect(await expectDbError(sale(sub, btwp, items(), 5000))).toMatch(/NOT_FOUND/);
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query(
            "select public.create_sale($1,$2,$3::jsonb,5000,null, p_sales_session_id => (public.current_session_status($1)->>'sales_session_id')::uuid)",
            [btwp, key(), JSON.stringify(items())],
          ),
        ),
      ),
    ).toMatch(/permission denied/i);
  });

  it('sesi kas tertutup menolak penjualan baru tanpa efek samping', async () => {
    await db.query(
      `update public.sales_sessions set status='closed', closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [btwp, SA],
    );
    await db.query(
      `update public.cash_sessions set status='closed', counted_cash=0, counted_by=$2, counted_at=now(), system_balance_at_close=0, difference=0, closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [btwp, SA],
    );
    const before = await snapshot();
    expect(await expectDbError(sale(KAS, btwp, items(), 5000))).toMatch(/SESSION_CLOSED/);
    expect(await snapshot()).toEqual(before);
    await db.query(
      `update public.cash_sessions set status='open', closed_by=null, closed_at=null where id=(select id from public.cash_sessions where organization_id=$1 and status='closed' order by closed_at desc limit 1)`,
      [btwp],
    );
    await q(SA, 'select public.open_sales_session($1)', [btwp]);
  });

  it('nomor struk per organisasi berdiri sendiri', async () => {
    const r = await sale(KAS_B, buwp, [{ product_id: kopiB, quantity: 1 }], 5000);
    expect(r.receipt_no).toMatch(/^BUWP-\d{5}$/);
  });
});

describe('void_sale (POS-13, BR-13, Q-3, D-013)', () => {
  beforeAll(async () => {
    await adjust(teh, 50);
    await adjust(kopi, 50);
  });

  it('pembatalan: status, stok kembali, kas dibalik, riwayat asli utuh, audit', async () => {
    await adjust(kopi, 5);
    const s = await sale(
      KAS,
      btwp,
      [
        { product_id: kopi, quantity: 2 },
        { product_id: teh, quantity: 1 },
      ],
      30_000,
    );
    const before = {
      kopi: await stock(kopi),
      teh: await stock(teh),
      bal: await salesBal('BTWP'),
      mv: await countOf('stock_movements'),
      ct: await countOf('cash_transactions'),
    };
    const orig = await one<{ total_amount: string; receipt_no: string; created_by: string }>(
      'select total_amount::text, receipt_no, created_by from public.transactions where id=$1',
      [s.transaction_id],
    );
    const r = await voidSale(KAS_VOID, s.transaction_id, 'Pembeli batal');
    expect(await stock(kopi)).toBe(before.kopi + 2);
    expect(await stock(teh)).toBe(before.teh + 1);
    expect(await salesBal('BTWP')).toBe(before.bal - 20001);
    expect(await countOf('stock_movements')).toBe(before.mv + 2);
    expect(await countOf('cash_transactions')).toBe(before.ct + 1);
    expect(r.restored_items.map((i) => i.quantity).sort()).toEqual([1, 2]);
    const t = await one<{
      status: string;
      voided_by: string;
      void_reason: string;
      total_amount: string;
      receipt_no: string;
      created_by: string;
    }>(
      'select status::text, voided_by, void_reason, total_amount::text, receipt_no, created_by from public.transactions where id=$1',
      [s.transaction_id],
    );
    expect(t).toMatchObject({
      status: 'voided',
      voided_by: KAS_VOID,
      void_reason: 'Pembeli batal',
      total_amount: orig.total_amount,
      receipt_no: orig.receipt_no,
      created_by: orig.created_by,
    });
    expect(await countOf('transaction_items', `transaction_id='${s.transaction_id}'`)).toBe(2); // item asli utuh
    const v = await one<{ kind: string; direction: string; reverses_id: string; amount: string }>(
      `select kind::text, direction::text, reverses_id, amount::text from public.cash_transactions where id=$1`,
      [r.void_cash_transaction_id],
    );
    const saleCt = await one<{ id: string }>(
      `select id from public.cash_transactions where transaction_id=$1 and kind='sale'`,
      [s.transaction_id],
    );
    expect(v).toMatchObject({
      kind: 'sale_void',
      direction: 'out',
      reverses_id: saleCt.id,
      amount: '20001.00',
    });
    const returns = (
      await db.query<{ movement_type: string; quantity_delta: number }>(
        `select movement_type::text, quantity_delta from public.stock_movements where transaction_id=$1 and movement_type='void_return'`,
        [s.transaction_id],
      )
    ).rows;
    expect(returns).toHaveLength(2);
    const a = await one<{ actor_id: string; new_values: { reason: string } }>(
      `select actor_id, new_values from public.audit_logs where action='sale.void' and entity_id=$1`,
      [s.transaction_id],
    );
    expect(a).toMatchObject({ actor_id: KAS_VOID, new_values: { reason: 'Pembeli batal' } });
  });

  it('membatalkan dua kali: ALREADY_REVERSED; stok tidak kembali dua kali', async () => {
    await adjust(teh, 3);
    const s = await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000);
    await voidSale(KAS_VOID, s.transaction_id);
    const before = await snapshot();
    expect(await expectDbError(voidSale(KAS_VOID, s.transaction_id))).toMatch(/ALREADY_REVERSED/);
    expect(await snapshot()).toEqual(before);
  });

  it('otorisasi dan validasi: tanpa pos.void FORBIDDEN; non-anggota NOT_FOUND; alasan pendek; anon ditolak', async () => {
    const s = await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000);
    const before = await snapshot();
    expect(await expectDbError(voidSale(KAS, s.transaction_id))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(voidSale(ADM_X, s.transaction_id))).toMatch(/NOT_FOUND/);
    expect(await expectDbError(voidSale(KAS_B, s.transaction_id))).toMatch(/NOT_FOUND/);
    expect(await expectDbError(voidSale(KAS_VOID, '00000000-0000-4000-8000-00000000ffff'))).toMatch(
      /NOT_FOUND/,
    );
    expect(await expectDbError(voidSale(KAS_VOID, s.transaction_id, 'ab'))).toMatch(
      /VALIDATION_ERROR/,
    );
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) =>
          tx.query('select public.void_sale($1,$2)', [s.transaction_id, 'alasan valid']),
        ),
      ),
    ).toMatch(/permission denied/i);
    expect(await snapshot()).toEqual(before);
  });

  it('sesi kas tertutup menolak pembatalan', async () => {
    const s = await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000);
    await db.query(
      `update public.sales_sessions set status='closed', closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [btwp, SA],
    );
    await db.query(
      `update public.cash_sessions set status='closed', counted_cash=0, counted_by=$2, counted_at=now(), system_balance_at_close=0, difference=0, closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [btwp, SA],
    );
    expect(await expectDbError(voidSale(KAS_VOID, s.transaction_id))).toMatch(/SESSION_CLOSED/);
    await db.query(
      `update public.cash_sessions set status='open', closed_by=null, closed_at=null where id=(select id from public.cash_sessions where organization_id=$1 and status='closed' order by closed_at desc limit 1)`,
      [btwp],
    );
    await q(SA, 'select public.open_sales_session($1)', [btwp]);
  });

  it('Q-3: transaksi dari sesi yang sudah ditutup hanya dapat dibatalkan Super Admin', async () => {
    const s = await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000);
    await db.query(
      `update public.sales_sessions set status='closed', closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [btwp, SA],
    );
    await db.query(
      `update public.cash_sessions set status='closed', counted_cash=0, counted_by=$2, counted_at=now(), system_balance_at_close=0, difference=0, closed_by=$2, closed_at=now() where organization_id=$1 and status='open'`,
      [btwp, SA],
    );
    await q(SA, 'select public.open_cash_session($1)', [btwp]);
    await q(SA, 'select public.open_sales_session($1)', [btwp]);
    expect(await expectDbError(voidSale(KAS_VOID, s.transaction_id))).toMatch(/SESSION_CLOSED/);
    const ok = await voidSale(SA, s.transaction_id, 'Koreksi oleh Super Admin');
    expect(ok.void_cash_transaction_id).toBeTruthy();
    const cs = await one<{ cash_session_id: string }>(
      'select cash_session_id from public.cash_transactions where id=$1',
      [ok.void_cash_transaction_id],
    );
    const open = await one<{ id: string }>(
      `select id from public.cash_sessions where organization_id=$1 and status='open'`,
      [btwp],
    );
    expect(cs.cash_session_id).toBe(open.id); // pembalikan dicatat di sesi yang sedang terbuka
  });

  it('D-013: ditolak INSUFFICIENT_FUND bila hasil penjualan sudah dipakai; berhasil setelah saldo dipulihkan', async () => {
    const s = await sale(KAS, btwp, [{ product_id: teh, quantity: 1 }], 5000);
    const bal = await salesBal('BTWP');
    const cat = (await one<{ id: string }>(`select id from public.expense_categories limit 1`)).id;
    const sf = await fund('BTWP');
    // habiskan hasil penjualan: sisakan kurang dari total transaksi
    const spend = bal - 1000;
    const exp = (
      await q<{ r: { cash_transaction_id: string } }>(
        SA,
        `select public.record_expense($1,current_date,$2,'Belanja habiskan',$3,$4::jsonb,null) as r`,
        [btwp, cat, spend, JSON.stringify([{ fund_source_id: sf, amount: spend }])],
      )
    )[0]!.r;
    const before = await snapshot();
    expect(await expectDbError(voidSale(KAS_VOID, s.transaction_id))).toMatch(/INSUFFICIENT_FUND/);
    expect(await snapshot()).toEqual(before);
    await q(SA, 'select public.reverse_cash_transaction($1,$2)', [
      exp.cash_transaction_id,
      'Pulihkan saldo',
    ]);
    expect((await voidSale(KAS_VOID, s.transaction_id)).void_cash_transaction_id).toBeTruthy();
  });
});

describe('integritas tabel dan hak akses', () => {
  it('transaksi, item, dan struk tidak dapat diubah atau dihapus (kecuali completed -> voided oleh RPC)', async () => {
    const t = await one<{ id: string }>(
      `select id from public.transactions where status='completed' limit 1`,
    );
    expect(
      await expectDbError(
        db.query(`update public.transactions set total_amount = 1 where id=$1`, [t.id]),
      ),
    ).toMatch(/LEDGER_IMMUTABLE/);
    expect(
      await expectDbError(
        db.query(`update public.transactions set receipt_no = 'X' where id=$1`, [t.id]),
      ),
    ).toMatch(/LEDGER_IMMUTABLE/);
    expect(
      await expectDbError(
        db.query(`update public.transactions set status='voided' where id=$1`, [t.id]),
      ),
    ).toMatch(/void_complete|LEDGER_IMMUTABLE/);
    const voided = await one<{ id: string }>(
      `select id from public.transactions where status='voided' limit 1`,
    );
    expect(
      await expectDbError(
        db.query(
          `update public.transactions set status='completed', voided_by=null, voided_at=null, void_reason=null where id=$1`,
          [voided.id],
        ),
      ),
    ).toMatch(/LEDGER_IMMUTABLE/);
    expect(await expectDbError(db.query('delete from public.transactions'))).toMatch(
      /LEDGER_IMMUTABLE/,
    );
    expect(await expectDbError(db.query('truncate public.transactions cascade'))).toMatch(
      /LEDGER_IMMUTABLE/,
    );
    expect(
      await expectDbError(db.query('update public.transaction_items set quantity = 9')),
    ).toMatch(/LEDGER_IMMUTABLE/);
    expect(await expectDbError(db.query('delete from public.transaction_items'))).toMatch(
      /LEDGER_IMMUTABLE/,
    );
  });

  it('klien tidak dapat menulis langsung ke transaksi, item, struk; receipt_counters tidak terbaca', async () => {
    for (const t of ['transactions', 'transaction_items']) {
      for (const sub of [SA, KAS]) {
        for (const sql of [
          `insert into public.${t} default values`,
          `update public.${t} set total_amount = 1`,
          `delete from public.${t}`,
        ]) {
          expect(await expectDbError(q(sub, sql))).toMatch(
            /permission denied|column "total_amount" of relation/i,
          );
        }
      }
    }
    expect(await expectDbError(q(SA, 'select * from public.receipt_counters'))).toMatch(
      /permission denied/i,
    );
  });

  it('fungsi internal tidak dapat dipanggil klien', async () => {
    expect(
      await expectDbError(
        q(SA, 'select public._sale_payload($1, false)', ['00000000-0000-4000-8000-00000000ffff']),
      ),
    ).toMatch(/permission denied/i);
  });

  async function insertTxn(
    over: Partial<Record<string, string | number | boolean | null>>,
    itemSubtotal = 1000,
    itemQty = 1,
  ) {
    const session = (
      await one<{ id: string }>(
        `select id from public.cash_sessions where organization_id=$1 and status='open'`,
        [btwp],
      )
    ).id;
    const base = {
      total: 1000,
      received: 1000,
      change: 0,
      oversell: false,
      reason: null as string | null,
      status: 'completed',
      ...over,
    };
    return db.transaction(async (tx) => {
      const id = (
        await tx.query<{ id: string }>(
          `insert into public.transactions (organization_id, cash_session_id, sales_session_id, receipt_no, idempotency_key, status, total_amount, amount_received, change_amount, has_oversell, oversell_reason, created_by)
         values ($1,$2,(select id from public.sales_sessions where organization_id=$1 and status='open'),$3,gen_random_uuid(),$4::public.tx_status,$5,$6,$7,$8,$9,$10) returning id`,
          [
            btwp,
            session,
            `T-${++keySeq}`,
            base.status,
            base.total,
            base.received,
            base.change,
            base.oversell,
            base.reason,
            SA,
          ],
        )
      ).rows[0]!.id;
      await tx.query(
        `insert into public.transaction_items (transaction_id, organization_id, product_id, product_name, unit_price, quantity, subtotal) values ($1,$2,$3,'Teh',$4,$5,$6)`,
        [id, btwp, teh, itemSubtotal / itemQty, itemQty, itemSubtotal],
      );
      return id;
    });
  }

  it('constraint: total harus sama dengan jumlah item (TOTAL_MISMATCH saat commit)', async () => {
    expect(await expectDbError(insertTxn({ total: 2000, received: 2000 }))).toMatch(
      /TOTAL_MISMATCH/,
    );
    await insertTxn({}); // kontrol positif
  });

  it.each([
    [
      'uang diterima kurang dari total',
      { received: 500, change: -500 },
      /received_enough|change_exact/,
    ],
    ['kembalian tidak tepat', { received: 1500, change: 400 }, /change_exact/],
    ['total nol', { total: 0, received: 0, change: 0 }, /total_positive/],
    ['oversell tanpa alasan', { oversell: true }, /oversell_reason/],
    ['alasan oversell tanpa flag', { reason: 'ada alasan' }, /oversell_reason/],
    ['voided tanpa kolom pembatalan', { status: 'voided' }, /void_complete/],
  ])('constraint transaksi: %s', async (_l, over, re) => {
    expect(await expectDbError(insertTxn(over))).toMatch(re);
  });

  it('constraint item: subtotal harus tepat, kuantitas positif, produk satu organisasi, unik per transaksi', async () => {
    const session = (
      await one<{ id: string }>(
        `select id from public.cash_sessions where organization_id=$1 and status='open'`,
        [btwp],
      )
    ).id;
    const item = (extra: string) =>
      `insert into public.transaction_items (transaction_id, organization_id, product_id, product_name, unit_price, quantity, subtotal) values ${extra}`;
    const id = await insertTxn({});
    expect(
      await expectDbError(db.query(item(`('${id}','${btwp}','${kopi}','Kopi',1000,1,999)`))),
    ).toMatch(/subtotal_exact/);
    expect(
      await expectDbError(db.query(item(`('${id}','${btwp}','${kopi}','Kopi',1000,0,0)`))),
    ).toMatch(/quantity_positive/);
    expect(
      await expectDbError(db.query(item(`('${id}','${btwp}','${kopiB}','Kopi BUWP',1000,1,1000)`))),
    ).toMatch(/transaction_items_product_fk/);
    expect(
      await expectDbError(db.query(item(`('${id}','${btwp}','${teh}','Teh',1000,1,1000)`))),
    ).toMatch(/unique_product/);
    expect(session).toBeTruthy();
  });

  it('kunci idempotency dan nomor struk unik per organisasi; sesi harus milik organisasi yang sama', async () => {
    const t = await one<{ cash_session_id: string; idempotency_key: string; receipt_no: string }>(
      `select cash_session_id, idempotency_key, receipt_no from public.transactions where organization_id=$1 limit 1`,
      [btwp],
    );
    const buwpSession = (
      await one<{ id: string }>(
        `select id from public.cash_sessions where organization_id=$1 and status='open'`,
        [buwp],
      )
    ).id;
    const ins = (session: string, idem: string, receipt: string, org = btwp) =>
      db.query(
        `insert into public.transactions (organization_id, cash_session_id, sales_session_id, receipt_no, idempotency_key, total_amount, amount_received, change_amount, created_by) values ($1,$2,(select id from public.sales_sessions where organization_id=$1 and status='open'),$3,$4,1000,1000,0,$5)`,
        [org, session, receipt, idem, SA],
      );
    expect(await expectDbError(ins(t.cash_session_id, t.idempotency_key, 'UNIK-1'))).toMatch(
      /transactions_idempotency_key/,
    );
    expect(await expectDbError(ins(t.cash_session_id, key(), t.receipt_no))).toMatch(
      /transactions_receipt_key/,
    );
    expect(await expectDbError(ins(buwpSession, key(), 'UNIK-2'))).toMatch(
      /transactions_session_org_fk/,
    );
  });

  it('pergerakan stok dan kas wajib menunjuk transaksi yang ada (FK tertunda dari M5 dan M7 kini berlaku)', async () => {
    const cs = (
      await one<{ id: string }>(
        `select id from public.cash_sessions where organization_id=$1 and status='open'`,
        [btwp],
      )
    ).id;
    const ghost = '00000000-0000-4000-8000-00000000ffff';
    expect(
      await expectDbError(
        db.query(
          `insert into public.stock_movements (organization_id, product_id, movement_type, quantity_delta, balance_after, transaction_id, created_by) values ($1,$2,'sale',-1,0,$3,$4)`,
          [btwp, teh, ghost, SA],
        ),
      ),
    ).toMatch(/stock_movements_transaction_fk/);
    expect(
      await expectDbError(
        db.query(
          `insert into public.cash_transactions (organization_id, cash_session_id, kind, direction, amount, occurred_on, transaction_id, created_by) values ($1,$2,'sale','in',1000,current_date,$3,$4)`,
          [btwp, cs, ghost, SA],
        ),
      ),
    ).toMatch(/cash_transactions_transaction_fk/);
  });
});

describe('RLS pembacaan transaksi', () => {
  it('anggota organisasi membaca transaksi dan item organisasinya saja; non-anggota tidak melihat apa pun; anon ditolak', async () => {
    const kasRows = await q<{ organization_id: string }>(
      KAS,
      'select distinct organization_id from public.transactions',
    );
    expect(kasRows.map((r) => r.organization_id)).toEqual([btwp]);
    expect(
      (
        await q<{ organization_id: string }>(
          KAS_B,
          'select distinct organization_id from public.transaction_items',
        )
      ).map((r) => r.organization_id),
    ).toEqual([buwp]);
    expect(await q(ADM_X, 'select 1 from public.transactions')).toEqual([]);
    expect(await q(OFF, 'select 1 from public.transactions')).toEqual([]);
    expect((await q(VIEWER, 'select 1 from public.transactions')).length).toBeGreaterThan(0);
    for (const t of ['transactions', 'transaction_items', 'v_transactions']) {
      expect(
        await expectDbError(
          as(db, { role: 'anon' }, (tx) => tx.query(`select 1 from public.${t}`)),
        ),
      ).toMatch(/permission denied/i);
    }
  });

  it('v_transactions: nama penginput, jumlah barang, dan data pembatalan terbaca', async () => {
    const rows = await q<{
      created_by_name: string | null;
      item_count: number;
      status: string;
      voided_by_name: string | null;
    }>(
      KAS,
      `select created_by_name, item_count, status, voided_by_name from public.v_transactions where status='voided' limit 1`,
    );
    expect(rows[0]).toMatchObject({
      voided_by_name: expect.any(String),
      item_count: expect.any(Number),
    });
    expect(rows[0]!.item_count).toBeGreaterThan(0);
  });
});

describe('uji properti: invarian POS pada operasi acak', () => {
  const mulberry32 = (seed: number) => () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it('stok = jumlah pergerakan; hasil penjualan = penjualan selesai − pengeluaran; item = total; pembatalan menetralkan', async () => {
    const rand = mulberry32(20261121);
    const mkP = async (name: string, price: number) =>
      (
        await one<{ id: string }>(
          `insert into public.products (organization_id, name, price, created_by) values ($1,$2,$3,$4) returning id`,
          [btwp, name, price, SA],
        )
      ).id;
    const products = [await mkP('P-A', 2500), await mkP('P-B', 7500.5), await mkP('P-C', 12000)];
    for (const p of products) await adjust(p, 20);
    const completed: string[] = [];
    const prices = new Map(products.map((p, i) => [p, [2500, 7500.5, 12000][i]!]));
    const salesFund = await fund('BTWP');
    const cat = (await one<{ id: string }>(`select id from public.expense_categories limit 1`)).id;
    let ok = 0,
      rejected = 0,
      voids = 0;
    const baseBal = await salesBal('BTWP');
    let expectedBal = baseBal;

    for (let i = 0; i < 160; i++) {
      const roll = rand();
      try {
        if (roll < 0.5) {
          const lines = 1 + Math.floor(rand() * 3);
          const items = Array.from({ length: lines }, () => ({
            product_id: products[Math.floor(rand() * 3)]!,
            quantity: 1 + Math.floor(rand() * 4),
          }));
          const total = items.reduce((s, it) => s + prices.get(it.product_id)! * it.quantity, 0);
          const r = await sale(KAS_OV, btwp, items, Math.ceil(total / 1000) * 1000 + 1000, {
            reason: 'Uji properti oversell',
          });
          completed.push(r.transaction_id);
          expectedBal += r.total_amount;
        } else if (roll < 0.7) {
          await adjust(products[Math.floor(rand() * 3)]!, 1 + Math.floor(rand() * 10));
        } else if (roll < 0.9 && completed.length > 0) {
          const idx = Math.floor(rand() * completed.length);
          const id = completed[idx]!;
          const tot = Number(
            (
              await one<{ t: string }>(
                'select total_amount::text as t from public.transactions where id=$1',
                [id],
              )
            ).t,
          );
          await voidSale(KAS_VOID, id, `Batal acak ${i}`);
          completed.splice(idx, 1);
          expectedBal -= tot;
          voids++;
        } else {
          const bal = await salesBal('BTWP');
          const amt = Math.min(bal, 500 + Math.floor(rand() * 5000));
          if (amt >= 500) {
            await q(
              SA,
              `select public.record_expense($1,current_date,$2,'Belanja acak',$3,$4::jsonb,null)`,
              [btwp, cat, amt, JSON.stringify([{ fund_source_id: salesFund, amount: amt }])],
            );
            expectedBal -= amt;
          }
        }
        ok++;
      } catch (e) {
        rejected++;
        expect((e as Error).message).toMatch(/INSUFFICIENT_FUND/); // satu-satunya penolakan sah: void saat hasil penjualan terpakai
        const m = /INSUFFICIENT_FUND/.test((e as Error).message);
        expect(m).toBe(true);
      }
      expect(await salesBal('BTWP')).toBeCloseTo(expectedBal, 2);
    }
    expect(ok).toBeGreaterThan(80);
    expect(voids).toBeGreaterThan(5);
    expect(rejected).toBeGreaterThanOrEqual(0);

    for (const p of products) {
      const sum = Number(
        (
          await one<{ s: string }>(
            'select coalesce(sum(quantity_delta),0)::text as s from public.stock_movements where product_id=$1',
            [p],
          )
        ).s,
      );
      expect(await stock(p)).toBe(sum);
    }
    const mismatch = await db.query(
      `select t.id from public.transactions t join (select transaction_id, sum(subtotal) s from public.transaction_items group by 1) i on i.transaction_id = t.id where i.s <> t.total_amount`,
    );
    expect(mismatch.rows).toEqual([]);
    const unbalanced = await db.query(`
      select t.id from public.transactions t
      where t.status = 'voided' and (
        (select coalesce(sum(quantity_delta),0) from public.stock_movements m where m.transaction_id = t.id) <> 0
        or (select coalesce(sum(case when ct.direction='in' then ct.amount else -ct.amount end),0) from public.cash_transactions ct where ct.transaction_id = t.id) <> 0)`);
    expect(unbalanced.rows).toEqual([]);
    const dup = await db.query(
      `select receipt_no from public.transactions group by organization_id, receipt_no having count(*) > 1`,
    );
    expect(dup.rows).toEqual([]);
  });
});
