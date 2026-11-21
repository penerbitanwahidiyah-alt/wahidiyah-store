import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';

const SA = '00000000-0000-4000-8000-000000000001';
const ADM_I = '00000000-0000-4000-8000-0000000000a1'; // BTWP manage + inventory.adjust
const ADM_K = '00000000-0000-4000-8000-0000000000a2'; // BTWP manage, hanya pos.sell
const ADM_V = '00000000-0000-4000-8000-0000000000b1'; // BTWP view (+ report.view)
const ADM_U = '00000000-0000-4000-8000-0000000000b2'; // BUWP manage + inventory.adjust
const ADM_X = '00000000-0000-4000-8000-0000000000c1'; // tanpa akses
const ADM_OFF = '00000000-0000-4000-8000-0000000000d1'; // nonaktif

let db: PGlite;
let btwp: string;
let buwp: string;
let kopi: string; // BTWP
let teh: string; // BTWP
let roti: string; // BTWP
let kopiBuwp: string; // BUWP

const auth = (sub: string) => ({ role: 'authenticated' as const, sub });
const q = <T>(sub: string, sql: string, params: unknown[] = []) =>
  as(db, auth(sub), async (tx) => (await tx.query<T>(sql, params)).rows);

type Result = {
  movement_id: number;
  product_id: string;
  organization_id: string;
  movement_type: string;
  quantity_delta: number;
  balance_after: number;
  created_at: string;
};
const adjust = async (
  sub: string,
  product: string,
  type: string,
  qty: number,
  reason = 'Stok opname awal',
) =>
  (
    await q<{ r: Result }>(sub, 'select public.adjust_stock($1,$2,$3,$4) as r', [
      product,
      type,
      qty,
      reason,
    ])
  )[0]!.r;
const stock = async (product: string) =>
  (
    await db.query<{ stock_qty: number }>('select stock_qty from public.products where id=$1', [
      product,
    ])
  ).rows[0]!.stock_qty;
const movementCount = async (product?: string) =>
  Number(
    (
      await db.query<{ n: string }>(
        `select count(*)::text as n from public.stock_movements ${product ? `where product_id='${product}'` : ''}`,
      )
    ).rows[0]!.n,
  );

beforeAll(async () => {
  db = await createDb();
  const users: Array<[string, string, string, boolean]> = [
    [SA, 'sa', 'super_admin', true],
    [ADM_I, 'i', 'admin', true],
    [ADM_K, 'k', 'admin', true],
    [ADM_V, 'v', 'admin', true],
    [ADM_U, 'u', 'admin', true],
    [ADM_X, 'x', 'admin', true],
    [ADM_OFF, 'off', 'admin', false],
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
  const org = async (code: string) =>
    (await db.query<{ id: string }>(`select id from public.organizations where code=$1`, [code]))
      .rows[0]!.id;
  btwp = await org('BTWP');
  buwp = await org('BUWP');
  await db.query(
    `insert into public.organization_members (user_id, organization_id, access_level, permissions) values
       ($1,$2,'manage','{inventory.adjust}'), ($3,$2,'manage','{pos.sell}'), ($4,$2,'view','{report.view}'),
       ($5,$6,'manage','{inventory.adjust}'), ($7,$2,'manage','{inventory.adjust}')`,
    [ADM_I, btwp, ADM_K, ADM_V, ADM_U, buwp, ADM_OFF],
  );
  const mk = async (orgId: string, name: string) =>
    (
      await db.query<{ id: string }>(
        `insert into public.products (organization_id, name, price, created_by) values ($1,$2,5000,$3) returning id`,
        [orgId, name, SA],
      )
    ).rows[0]!.id;
  kopi = await mk(btwp, 'Kopi');
  teh = await mk(btwp, 'Teh');
  roti = await mk(btwp, 'Roti');
  kopiBuwp = await mk(buwp, 'Kopi BUWP');
});

describe('adjust_stock: operasi dasar (INV-2, INV-3)', () => {
  it('stock_in menambah stok dan mencatat satu pergerakan lengkap', async () => {
    const r = await adjust(ADM_I, kopi, 'stock_in', 10, '  Belanja awal  ');
    expect(r).toMatchObject({
      product_id: kopi,
      organization_id: btwp,
      movement_type: 'stock_in',
      quantity_delta: 10,
      balance_after: 10,
    });
    expect(await stock(kopi)).toBe(10);
    const m = (
      await db.query<{ created_by: string; reason: string; balance_after: number }>(
        'select created_by, reason, balance_after from public.stock_movements where id=$1',
        [r.movement_id],
      )
    ).rows[0];
    expect(m).toMatchObject({ created_by: ADM_I, reason: 'Belanja awal', balance_after: 10 });
  });

  it('stock_out mengurangi stok', async () => {
    const r = await adjust(ADM_I, kopi, 'stock_out', 4, 'Rusak');
    expect(r).toMatchObject({ quantity_delta: -4, balance_after: 6 });
    expect(await stock(kopi)).toBe(6);
  });

  it('adjustment bertanda: positif dan negatif', async () => {
    expect((await adjust(ADM_I, kopi, 'adjustment', 2, 'Selisih hitung')).balance_after).toBe(8);
    expect((await adjust(ADM_I, kopi, 'adjustment', -3, 'Selisih hitung')).balance_after).toBe(5);
    expect(await stock(kopi)).toBe(5);
  });

  it('Super Admin dapat menyesuaikan stok organisasi mana pun', async () => {
    expect((await adjust(SA, kopiBuwp, 'stock_in', 7)).organization_id).toBe(buwp);
  });
});

describe('adjust_stock: stok tidak boleh negatif lewat pengurangan (INV-4)', () => {
  it.each([
    ['stock_out melebihi stok', 'stock_out', 6],
    ['adjustment negatif melebihi stok', 'adjustment', -6],
  ])('%s ditolak INSUFFICIENT_STOCK tanpa efek samping', async (_l, type, qty) => {
    const before = { stock: await stock(kopi), moves: await movementCount(kopi) };
    expect(await expectDbError(adjust(ADM_I, kopi, type, qty))).toMatch(/INSUFFICIENT_STOCK/);
    expect({ stock: await stock(kopi), moves: await movementCount(kopi) }).toEqual(before);
  });

  it('pengurangan sampai tepat nol diizinkan', async () => {
    await adjust(ADM_I, teh, 'stock_in', 3);
    expect((await adjust(ADM_I, teh, 'stock_out', 3)).balance_after).toBe(0);
  });

  it('stok negatif (hasil oversell) dapat dipulihkan dengan penambahan, tetapi tidak diperdalam', async () => {
    await db.query('update public.products set stock_qty = -3 where id = $1', [roti]); // simulasi oversell (superuser)
    expect(await expectDbError(adjust(ADM_I, roti, 'stock_out', 1))).toMatch(/INSUFFICIENT_STOCK/);
    expect((await adjust(ADM_I, roti, 'stock_in', 1, 'Koreksi bertahap')).balance_after).toBe(-2);
    expect((await adjust(ADM_I, roti, 'adjustment', 5, 'Hitung ulang')).balance_after).toBe(3);
  });
});

describe('adjust_stock: validasi', () => {
  it.each([
    ['jenis sale tidak diizinkan lewat RPC', 'sale', 1, 'Alasan valid'],
    ['jenis tidak dikenal', 'hilang', 1, 'Alasan valid'],
    ['jumlah nol pada stock_in', 'stock_in', 0, 'Alasan valid'],
    ['jumlah negatif pada stock_out', 'stock_out', -1, 'Alasan valid'],
    ['adjustment nol', 'adjustment', 0, 'Alasan valid'],
    ['jumlah melebihi batas', 'stock_in', 1_000_001, 'Alasan valid'],
    ['alasan terlalu pendek', 'stock_in', 1, 'ab'],
    ['alasan hanya spasi', 'stock_in', 1, '     '],
    ['alasan terlalu panjang', 'stock_in', 1, 'x'.repeat(501)],
  ])('ditolak VALIDATION_ERROR: %s', async (_l, type, qty, reason) => {
    const before = await movementCount();
    expect(await expectDbError(adjust(ADM_I, kopi, type, qty, reason))).toMatch(/VALIDATION_ERROR/);
    expect(await movementCount()).toBe(before);
  });

  it('melewati batas integer ditolak', async () => {
    await db.query('update public.products set stock_qty = 2147000000 where id = $1', [teh]);
    expect(await expectDbError(adjust(ADM_I, teh, 'stock_in', 1_000_000))).toMatch(
      /VALIDATION_ERROR/,
    );
    await db.query('update public.products set stock_qty = 0 where id = $1', [teh]);
  });
});

describe('adjust_stock: otorisasi', () => {
  it('kasir tanpa inventory.adjust dan akses view ditolak FORBIDDEN', async () => {
    expect(await expectDbError(adjust(ADM_K, kopi, 'stock_in', 1))).toMatch(/FORBIDDEN/);
    expect(await expectDbError(adjust(ADM_V, kopi, 'stock_in', 1))).toMatch(/FORBIDDEN/);
  });

  it('organisasi tanpa akses, produk tidak ada, dan akun nonaktif: NOT_FOUND (tanpa membocorkan keberadaan)', async () => {
    expect(await expectDbError(adjust(ADM_U, kopi, 'stock_in', 1))).toMatch(/NOT_FOUND/); // pengelola BUWP ke produk BTWP
    expect(await expectDbError(adjust(ADM_X, kopi, 'stock_in', 1))).toMatch(/NOT_FOUND/);
    expect(
      await expectDbError(adjust(ADM_I, '00000000-0000-4000-8000-00000000ffff', 'stock_in', 1)),
    ).toMatch(/NOT_FOUND/);
    expect(await expectDbError(adjust(ADM_OFF, kopi, 'stock_in', 1))).toMatch(/NOT_FOUND/);
  });

  it('anon ditolak', async () => {
    const msg = await expectDbError(
      as(db, { role: 'anon' }, (tx) =>
        tx.query(`select public.adjust_stock($1,'stock_in',1,'abcd')`, [kopi]),
      ),
    );
    expect(msg).toMatch(/permission denied/i);
  });

  it('percobaan ditolak tidak mengubah stok, pergerakan, maupun audit', async () => {
    const before = {
      s: await stock(kopi),
      m: await movementCount(),
      a: (await db.query('select 1 from public.audit_logs')).rows.length,
    };
    for (const [sub, type, qty] of [
      [ADM_K, 'stock_in', 1],
      [ADM_X, 'stock_in', 1],
      [ADM_I, 'stock_out', 9999],
    ] as const) {
      await expectDbError(adjust(sub, kopi, type, qty));
    }
    expect({
      s: await stock(kopi),
      m: await movementCount(),
      a: (await db.query('select 1 from public.audit_logs')).rows.length,
    }).toEqual(before);
  });
});

describe('buku besar append-only dan akses langsung', () => {
  it('UPDATE, DELETE, TRUNCATE ditolak bahkan untuk pemilik tabel', async () => {
    expect(
      await expectDbError(db.query(`update public.stock_movements set reason = 'diubah'`)),
    ).toMatch(/LEDGER_IMMUTABLE/);
    expect(await expectDbError(db.query(`delete from public.stock_movements`))).toMatch(
      /LEDGER_IMMUTABLE/,
    );
    expect(await expectDbError(db.query(`truncate public.stock_movements`))).toMatch(
      /LEDGER_IMMUTABLE/,
    );
  });

  it('klien tidak dapat INSERT/UPDATE/DELETE langsung', async () => {
    for (const sql of [
      `insert into public.stock_movements (organization_id, product_id, movement_type, quantity_delta, balance_after, reason, created_by) values ('${btwp}','${kopi}','stock_in',1,1,'palsu','${ADM_I}')`,
      `update public.stock_movements set reason = 'x'`,
      `delete from public.stock_movements`,
    ]) {
      for (const sub of [ADM_I, SA]) {
        expect(await expectDbError(q(sub, sql))).toMatch(/permission denied/i);
      }
    }
  });

  it('RLS: pergerakan hanya terlihat oleh anggota organisasinya; anon ditolak', async () => {
    expect(
      (
        await q<{ n: string }>(
          ADM_I,
          `select count(*)::text as n from public.stock_movements where organization_id='${buwp}'`,
        )
      )[0]!.n,
    ).toBe('0');
    expect(
      Number(
        (
          await q<{ n: string }>(ADM_V, `select count(*)::text as n from public.stock_movements`)
        )[0]!.n,
      ),
    ).toBeGreaterThan(0); // view boleh membaca
    expect(
      (await q<{ n: string }>(ADM_X, `select count(*)::text as n from public.stock_movements`))[0]!
        .n,
    ).toBe('0');
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) => tx.query('select 1 from public.stock_movements')),
      ),
    ).toMatch(/permission denied/i);
  });

  it('constraint tanda, alasan, dan transaksi pada pergerakan (superuser, melewati RPC)', async () => {
    const ins = (cols: string) =>
      db.query(
        `insert into public.stock_movements (organization_id, product_id, created_by, ${cols.split('|')[0]}) values ('${btwp}','${kopi}','${SA}', ${cols.split('|')[1]})`,
      );
    expect(
      await expectDbError(
        ins(`movement_type, quantity_delta, balance_after, reason|'stock_in', -1, 0, 'alasan'`),
      ),
    ).toMatch(/stock_movements_sign/);
    expect(
      await expectDbError(
        ins(`movement_type, quantity_delta, balance_after, reason|'stock_out', 1, 0, 'alasan'`),
      ),
    ).toMatch(/stock_movements_sign/);
    expect(
      await expectDbError(
        ins(`movement_type, quantity_delta, balance_after, reason|'stock_in', 0, 0, 'alasan'`),
      ),
    ).toMatch(/delta_nonzero|stock_movements_sign/);
    expect(
      await expectDbError(ins(`movement_type, quantity_delta, balance_after|'stock_in', 1, 1`)),
    ).toMatch(/reason_required/);
    expect(
      await expectDbError(ins(`movement_type, quantity_delta, balance_after|'sale', -1, 0`)),
    ).toMatch(/txn_required/);
    expect(
      await expectDbError(
        ins(
          `movement_type, quantity_delta, balance_after, reason, transaction_id|'stock_in', 1, 1, 'alasan', gen_random_uuid()`,
        ),
      ),
    ).toMatch(/txn_required/);
  });

  it('pergerakan harus mengacu produk pada organisasi yang sama', async () => {
    const msg = await expectDbError(
      db.query(
        `insert into public.stock_movements (organization_id, product_id, movement_type, quantity_delta, balance_after, reason, created_by) values ('${buwp}','${kopi}','stock_in',1,1,'silang','${SA}')`,
      ),
    );
    expect(msg).toMatch(/stock_movements_product_org_fk/);
  });
});

describe('audit stok', () => {
  it('stock.adjust tercatat dengan pelaku, organisasi, saldo lama dan baru', async () => {
    const r = await adjust(ADM_I, kopi, 'stock_in', 2, 'Tambahan uji audit');
    const row = (
      await db.query<{
        actor_id: string;
        organization_id: string;
        entity_id: string;
        old_values: { stock_qty: number };
        new_values: Record<string, unknown>;
      }>(
        `select actor_id, organization_id, entity_id, old_values, new_values from public.audit_logs where action='stock.adjust' order by id desc limit 1`,
      )
    ).rows[0]!;
    expect(row).toMatchObject({ actor_id: ADM_I, organization_id: btwp, entity_id: kopi });
    expect(row.old_values.stock_qty).toBe(r.balance_after - 2);
    expect(row.new_values).toMatchObject({
      stock_qty: r.balance_after,
      movement_type: 'stock_in',
      quantity_delta: 2,
      reason: 'Tambahan uji audit',
    });
  });

  it('perubahan stok murni tidak menghasilkan audit product.update', async () => {
    const n = async () =>
      (await db.query(`select 1 from public.audit_logs where action='product.update'`)).rows.length;
    const before = await n();
    await adjust(ADM_I, kopi, 'stock_in', 1);
    expect(await n()).toBe(before);
  });
});

describe('v_stock_status', () => {
  const status = (sub: string) =>
    q<{ name: string; status: string; has_deficit: boolean; threshold: number | null }>(
      sub,
      'select name, status, has_deficit, threshold from public.v_stock_status order by name',
    );
  const byName = (
    rows: Array<{ name: string; status: string; has_deficit: boolean; threshold: number | null }>,
    name: string,
  ) => rows.find((r) => r.name === name)!;

  it('tanpa ambang: hanya tersedia atau habis; stok negatif = habis + tanda selisih', async () => {
    await db.query(`update public.products set stock_qty = 1 where id = $1`, [kopi]);
    await db.query(`update public.products set stock_qty = 0 where id = $1`, [teh]);
    await db.query(`update public.products set stock_qty = -2 where id = $1`, [roti]);
    const rows = await status(ADM_I);
    expect(byName(rows, 'Kopi')).toMatchObject({
      status: 'available',
      has_deficit: false,
      threshold: null,
    });
    expect(byName(rows, 'Teh')).toMatchObject({ status: 'out', has_deficit: false });
    expect(byName(rows, 'Roti')).toMatchObject({ status: 'out', has_deficit: true });
  });

  it('ambang global (dibaca lewat fungsi) berlaku untuk Admin biasa; ambang produk menimpa', async () => {
    await as(db, auth(SA), (tx) =>
      tx.query(`select public.set_app_setting('low_stock_threshold_default','5')`),
    );
    let rows = await status(ADM_I); // Admin tidak dapat membaca app_settings langsung, tetapi status tetap menggunakan nilainya
    expect(byName(rows, 'Kopi')).toMatchObject({ status: 'low', threshold: 5 });
    await db.query(`update public.products set low_stock_threshold = 0 where id = $1`, [kopi]);
    rows = await status(ADM_I);
    expect(byName(rows, 'Kopi')).toMatchObject({ status: 'available', threshold: 0 });
    await db.query(`update public.products set low_stock_threshold = null where id = $1`, [kopi]);
  });

  it('batas ambang inklusif: stok sama dengan ambang = menipis', async () => {
    await db.query(`update public.products set stock_qty = 5 where id = $1`, [kopi]);
    expect(byName(await status(ADM_I), 'Kopi').status).toBe('low');
    await db.query(`update public.products set stock_qty = 6 where id = $1`, [kopi]);
    expect(byName(await status(ADM_I), 'Kopi').status).toBe('available');
  });

  it('RLS berlaku pada view: organisasi lain tak terlihat; anon ditolak', async () => {
    expect((await status(ADM_I)).map((r) => r.name)).not.toContain('Kopi BUWP');
    expect((await status(ADM_U)).map((r) => r.name)).toEqual(['Kopi BUWP']);
    expect(await status(ADM_X)).toEqual([]);
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) => tx.query('select 1 from public.v_stock_status')),
      ),
    ).toMatch(/permission denied/i);
  });

  it('stock_threshold_default tidak dapat dipanggil anon', async () => {
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) => tx.query('select public.stock_threshold_default()')),
      ),
    ).toMatch(/permission denied/i);
  });
});

describe('v_stock_movements dan display_name', () => {
  type Row = { product_name: string; created_by_name: string | null; movement_type: string };
  const rows = (sub: string) =>
    q<Row>(
      sub,
      'select product_name, created_by_name, movement_type from public.v_stock_movements',
    );

  it('Admin melihat nama penginput sesama organisasi dan nama Super Admin', async () => {
    const names = new Set((await rows(ADM_V)).map((r) => r.created_by_name));
    expect(names.has('Nama i')).toBe(true); // ADM_I satu organisasi dengan ADM_V
  });

  it('nama pengguna dari organisasi yang tidak dibagikan tidak terbuka', async () => {
    // ADM_U (BUWP) menginput di BUWP; ADM_I (BTWP) tidak berbagi organisasi dengan ADM_U
    await adjust(ADM_U, kopiBuwp, 'stock_in', 1, 'Dari BUWP');
    const name = (
      await q<{ n: string | null }>(ADM_I, `select public.display_name('${ADM_U}') as n`)
    )[0]!.n;
    expect(name).toBeNull();
    const own = (
      await q<{ n: string | null }>(ADM_U, `select public.display_name('${ADM_U}') as n`)
    )[0]!.n;
    expect(own).toBe('Nama u');
    const sa = (
      await q<{ n: string | null }>(ADM_I, `select public.display_name('${SA}') as n`)
    )[0]!.n;
    expect(sa).toBe('Nama sa');
    const viaSa = (
      await q<{ n: string | null }>(SA, `select public.display_name('${ADM_U}') as n`)
    )[0]!.n;
    expect(viaSa).toBe('Nama u');
  });

  it('akun nonaktif tidak dapat menanyakan nama; anon ditolak', async () => {
    expect(
      (await q<{ n: string | null }>(ADM_OFF, `select public.display_name('${ADM_I}') as n`))[0]!.n,
    ).toBeNull();
    expect(
      await expectDbError(
        as(db, { role: 'anon' }, (tx) => tx.query(`select public.display_name('${ADM_I}')`)),
      ),
    ).toMatch(/permission denied/i);
  });
});

describe('uji properti: stock_qty selalu sama dengan jumlah pergerakan (INV-3, D-015)', () => {
  // PRNG deterministik agar kegagalan dapat diulang.
  const mulberry32 = (seed: number) => () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it('300 operasi acak pada 3 produk: sukses mengubah tepat satu produk, gagal tidak mengubah apa pun', async () => {
    const rand = mulberry32(20261121);
    // Produk baru (stok 0, tanpa riwayat) agar invarian berlaku sejak awal; tes lain memanipulasi stok langsung.
    const fresh = async (name: string) =>
      (
        await db.query<{ id: string }>(
          `insert into public.products (organization_id, name, price, created_by) values ($1,$2,1000,$3) returning id`,
          [btwp, name, SA],
        )
      ).rows[0]!.id;
    const products = [
      await fresh('Properti A'),
      await fresh('Properti B'),
      await fresh('Properti C'),
    ];
    let accepted = 0;
    let rejected = 0;
    for (let i = 0; i < 300; i++) {
      const product = products[Math.floor(rand() * products.length)]!;
      const kind = Math.floor(rand() * 3);
      const type = ['stock_in', 'stock_out', 'adjustment'][kind]!;
      const magnitude = 1 + Math.floor(rand() * 12);
      const qty = type === 'adjustment' ? (rand() < 0.5 ? -magnitude : magnitude) : magnitude;
      const snapshot = await Promise.all(products.map(stock));
      const movesBefore = await movementCount();
      try {
        await adjust(ADM_I, product, type, qty, `Operasi acak ${i}`);
        accepted++;
        expect(await movementCount()).toBe(movesBefore + 1);
        const delta = type === 'stock_out' ? -qty : qty;
        const after = await Promise.all(products.map(stock));
        after.forEach((v, idx) =>
          expect(v).toBe(snapshot[idx]! + (products[idx] === product ? delta : 0)),
        );
        expect(after.every((v) => v >= 0)).toBe(true);
      } catch (e) {
        rejected++;
        expect((e as Error).message).toMatch(/INSUFFICIENT_STOCK/);
        expect(await Promise.all(products.map(stock))).toEqual(snapshot);
        expect(await movementCount()).toBe(movesBefore);
      }
    }
    expect(accepted).toBeGreaterThan(50);
    expect(rejected).toBeGreaterThan(5);
    // Invarian akhir: stok = jumlah pergerakan, balance_after = jumlah kumulatif, tanpa celah.
    for (const p of products) {
      const rowsP = (
        await db.query<{ quantity_delta: number; balance_after: number }>(
          'select quantity_delta, balance_after from public.stock_movements where product_id=$1 order by id',
          [p],
        )
      ).rows;
      let running = 0;
      for (const m of rowsP) {
        running += m.quantity_delta;
        expect(m.balance_after).toBe(running);
      }
      expect(await stock(p)).toBe(running);
    }
  });
});
