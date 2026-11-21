import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, createDb, expectDbError } from './harness';

const SA = '00000000-0000-4000-8000-000000000001';
const ADM_A = '00000000-0000-4000-8000-0000000000a1'; // BTWP manage + product.manage
const ADM_K = '00000000-0000-4000-8000-0000000000a2'; // BTWP manage, hanya pos.sell (kasir)
const ADM_B = '00000000-0000-4000-8000-0000000000b1'; // BUWP view
const ADM_X = '00000000-0000-4000-8000-0000000000c1'; // tanpa akses
const ADM_OFF = '00000000-0000-4000-8000-0000000000d1'; // nonaktif, tadinya product.manage

let db: PGlite;
let btwp: string;
let buwp: string;
let catBtwp: string;
let catBuwp: string;
let prodBtwp: string;

const auth = (sub: string) => ({ role: 'authenticated' as const, sub });
const q = <T>(sub: string, sql: string, params: unknown[] = []) =>
  as(db, auth(sub), async (tx) => (await tx.query<T>(sql, params)).rows);

beforeAll(async () => {
  db = await createDb();
  const users: Array<[string, string, string, boolean]> = [
    [SA, 'sa', 'super_admin', true],
    [ADM_A, 'a', 'admin', true],
    [ADM_K, 'k', 'admin', true],
    [ADM_B, 'b', 'admin', true],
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
  btwp = (await db.query<{ id: string }>(`select id from public.organizations where code='BTWP'`))
    .rows[0]!.id;
  buwp = (await db.query<{ id: string }>(`select id from public.organizations where code='BUWP'`))
    .rows[0]!.id;
  await db.query(
    `insert into public.organization_members (user_id, organization_id, access_level, permissions) values
       ($1,$2,'manage','{product.manage,pos.sell}'),
       ($3,$2,'manage','{pos.sell}'),
       ($4,$5,'view','{report.view}'),
       ($6,$2,'manage','{product.manage}')`,
    [ADM_A, btwp, ADM_K, ADM_B, buwp, ADM_OFF],
  );
  // Data awal di organisasi lain lewat superuser (melewati RLS).
  catBuwp = (
    await db.query<{ id: string }>(
      `insert into public.categories (organization_id, name, created_by) values ($1,'Minuman BUWP',$2) returning id`,
      [buwp, SA],
    )
  ).rows[0]!.id;
  await db.query(
    `insert into public.products (organization_id, name, price, created_by) values ($1,'Kopi BUWP', 5000, $2)`,
    [buwp, SA],
  );
});

describe('katalog: pembuatan dan RLS', () => {
  it('Admin dengan product.manage membuat kategori dan produk; created_by dan stok awal dijaga server', async () => {
    const cat = await q<{ id: string }>(
      ADM_A,
      `insert into public.categories (organization_id, name) values ($1,'Minuman') returning id`,
      [btwp],
    );
    catBtwp = cat[0]!.id;
    const prod = await q<{ id: string; created_by: string; stock_qty: number }>(
      ADM_A,
      `insert into public.products (organization_id, category_id, name, price) values ($1,$2,'Kopi Hitam', 7500.50) returning id, created_by, stock_qty`,
      [btwp, catBtwp],
    );
    prodBtwp = prod[0]!.id;
    expect(prod[0]).toMatchObject({ created_by: ADM_A, stock_qty: 0 });
  });

  it('harga disimpan presisi tetap (numeric)', async () => {
    const r = await db.query<{ price: string }>(
      `select price::text as price from public.products where id=$1`,
      [prodBtwp],
    );
    expect(r.rows[0]?.price).toBe('7500.50');
  });

  it('Super Admin dapat membuat produk di organisasi mana pun', async () => {
    const r = await q<{ id: string }>(
      SA,
      `insert into public.products (organization_id, name, price) values ($1,'Teh SA',3000) returning id`,
      [buwp],
    );
    expect(r).toHaveLength(1);
  });

  it.each([
    ['tanpa product.manage (kasir)', ADM_K, 'btwp'],
    ['organisasi tanpa akses', ADM_A, 'buwp'],
    ['akses view', ADM_B, 'buwp'],
    ['tanpa keanggotaan', ADM_X, 'btwp'],
    ['akun nonaktif', ADM_OFF, 'btwp'],
  ])('ditolak RLS saat menambah produk: %s', async (_label, sub, org) => {
    const msg = await expectDbError(
      q(
        sub,
        `insert into public.products (organization_id, name, price) values ($1,'Terlarang',1000)`,
        [org === 'btwp' ? btwp : buwp],
      ),
    );
    expect(msg).toMatch(/row-level security/i);
  });

  it('kategori: tanpa izin ditolak RLS', async () => {
    const msg = await expectDbError(
      q(ADM_K, `insert into public.categories (organization_id, name) values ($1,'X')`, [btwp]),
    );
    expect(msg).toMatch(/row-level security/i);
  });
});

describe('isolasi organisasi pada pembacaan', () => {
  it('Admin BTWP hanya melihat produk dan kategori BTWP', async () => {
    const prods = await q<{ name: string }>(
      ADM_A,
      'select name from public.products order by name',
    );
    expect(prods.map((p) => p.name)).toEqual(['Kopi Hitam']);
    const cats = await q<{ name: string }>(ADM_A, 'select name from public.categories');
    expect(cats.map((c) => c.name)).toEqual(['Minuman']);
  });

  it('kasir membaca katalog organisasinya tetapi tidak dapat mengubahnya', async () => {
    expect(await q(ADM_K, 'select 1 from public.products')).toHaveLength(1);
    const res = await as(db, auth(ADM_K), (tx) =>
      tx.query(`update public.products set price = 1 where id = $1`, [prodBtwp]),
    );
    expect(res.affectedRows).toBe(0);
    const r = await db.query<{ price: string }>(
      `select price::text as price from public.products where id=$1`,
      [prodBtwp],
    );
    expect(r.rows[0]?.price).toBe('7500.50');
  });

  it('akses view membaca organisasi itu saja; tanpa keanggotaan tidak melihat apa pun', async () => {
    expect(
      (await q<{ name: string }>(ADM_B, 'select name from public.products')).map((p) => p.name),
    ).toEqual(['Kopi BUWP', 'Teh SA']);
    expect(await q(ADM_X, 'select 1 from public.products')).toEqual([]);
  });

  it('anon ditolak membaca', async () => {
    for (const t of ['products', 'categories']) {
      const msg = await expectDbError(
        as(db, { role: 'anon' }, (tx) => tx.query(`select * from public.${t}`)),
      );
      expect(msg).toMatch(/permission denied/i);
    }
  });
});

describe('kolom terlindungi dan tanpa DELETE (stok hanya lewat RPC)', () => {
  it('stock_qty tidak dapat ditulis klien saat INSERT maupun UPDATE', async () => {
    const ins = await expectDbError(
      q(
        ADM_A,
        `insert into public.products (organization_id, name, price, stock_qty) values ($1,'Curang',1000,99)`,
        [btwp],
      ),
    );
    expect(ins).toMatch(/permission denied/i);
    const upd = await expectDbError(
      q(ADM_A, `update public.products set stock_qty = 99 where id = $1`, [prodBtwp]),
    );
    expect(upd).toMatch(/permission denied/i);
  });

  it('organization_id dan created_by tidak dapat diubah (produk tidak bisa dipindah organisasi)', async () => {
    for (const col of ['organization_id', 'created_by']) {
      const msg = await expectDbError(
        q(SA, `update public.products set ${col} = ${col} where id = $1`, [prodBtwp]),
      );
      expect(msg).toMatch(/permission denied/i);
    }
    const msg = await expectDbError(
      q(
        ADM_A,
        `insert into public.products (organization_id, name, price, created_by) values ($1,'Palsu',1000,$2)`,
        [btwp, SA],
      ),
    );
    expect(msg).toMatch(/permission denied/i);
  });

  it('tidak ada yang dapat menghapus produk atau kategori, termasuk Super Admin', async () => {
    for (const t of ['products', 'categories']) {
      for (const sub of [ADM_A, SA]) {
        const msg = await expectDbError(q(sub, `delete from public.${t}`));
        expect(msg).toMatch(/permission denied/i);
      }
    }
  });

  it('menonaktifkan produk lewat UPDATE diizinkan dan tidak menghapus data', async () => {
    await q(ADM_A, `update public.products set is_active = false where id = $1`, [prodBtwp]);
    const r = await db.query<{ is_active: boolean }>(
      `select is_active from public.products where id=$1`,
      [prodBtwp],
    );
    expect(r.rows[0]?.is_active).toBe(false);
    await q(ADM_A, `update public.products set is_active = true where id = $1`, [prodBtwp]);
  });
});

describe('constraint data', () => {
  it('nama produk unik per organisasi tanpa memandang huruf besar; boleh sama di organisasi lain', async () => {
    const msg = await expectDbError(
      q(
        ADM_A,
        `insert into public.products (organization_id, name, price) values ($1,'KOPI hitam',1000)`,
        [btwp],
      ),
    );
    expect(msg).toMatch(/products_org_name_key/);
    await q(
      SA,
      `insert into public.products (organization_id, name, price) values ($1,'Kopi Hitam',1000) returning id`,
      [buwp],
    );
  });

  it('kategori harus berasal dari organisasi yang sama', async () => {
    const msg = await expectDbError(
      q(
        ADM_A,
        `insert into public.products (organization_id, category_id, name, price) values ($1,$2,'Silang',1000)`,
        [btwp, catBuwp],
      ),
    );
    expect(msg).toMatch(/products_category_same_org/);
  });

  it('memindah kategori ke organisasi lain lewat UPDATE ditolak', async () => {
    const msg = await expectDbError(
      q(ADM_A, `update public.products set category_id = $1 where id = $2`, [catBuwp, prodBtwp]),
    );
    expect(msg).toMatch(/products_category_same_org/);
  });

  it.each([
    [
      'harga negatif',
      `insert into public.products (organization_id, name, price) values ($1,'Neg',-1)`,
      /price_nonneg/,
    ],
    [
      'nama kosong',
      `insert into public.products (organization_id, name, price) values ($1,'   ',1000)`,
      /name_valid/,
    ],
    [
      'ambang negatif',
      `insert into public.products (organization_id, name, price, low_stock_threshold) values ($1,'Amb',1000,-1)`,
      /threshold_nonneg/,
    ],
    [
      'gambar di folder organisasi lain',
      `insert into public.products (organization_id, name, price, image_path) values ($1,'Img',1000,'${'00000000-0000-4000-8000-0000000000ff'}/x.png')`,
      /image_in_org_folder/,
    ],
    [
      'harga melebihi numeric(14,2)',
      `insert into public.products (organization_id, name, price) values ($1,'Besar',1000000000000.01)`,
      /numeric field overflow/i,
    ],
  ])('menolak %s', async (_l, sql, re) => {
    expect(await expectDbError(q(ADM_A, sql, [btwp]))).toMatch(re);
  });

  it('nama kategori unik per organisasi', async () => {
    const msg = await expectDbError(
      q(ADM_A, `insert into public.categories (organization_id, name) values ($1,'minuman')`, [
        btwp,
      ]),
    );
    expect(msg).toMatch(/categories_org_name_key/);
  });
});

describe('audit katalog', () => {
  const audit = async (action: string) =>
    (
      await db.query<{
        actor_id: string;
        organization_id: string;
        old_values: Record<string, unknown> | null;
        new_values: Record<string, unknown>;
      }>(
        `select actor_id, organization_id, old_values, new_values from public.audit_logs where action = $1 order by id`,
        [action],
      )
    ).rows;

  it('produk dibuat: tercatat dengan pelaku, organisasi, dan nilai awal', async () => {
    const rows = await audit('product.create');
    const mine = rows.find((r) => r.new_values.name === 'Kopi Hitam' && r.organization_id === btwp);
    expect(mine).toMatchObject({ actor_id: ADM_A, old_values: null });
    expect(mine?.new_values.price).toBe(7500.5);
  });

  it('perubahan harga tercatat dengan nilai sebelum dan sesudah; update tanpa perubahan tidak dicatat', async () => {
    const before = (await audit('product.update')).length;
    await q(ADM_A, `update public.products set price = 8000 where id = $1`, [prodBtwp]);
    const rows = await audit('product.update');
    expect(rows).toHaveLength(before + 1);
    const last = rows[rows.length - 1]!;
    expect(last.old_values?.price).toBe(7500.5);
    expect(last.new_values.price).toBe(8000);
    await q(ADM_A, `update public.products set price = 8000 where id = $1`, [prodBtwp]);
    expect(await audit('product.update')).toHaveLength(before + 1);
  });

  it('kategori dibuat dan diubah: tercatat', async () => {
    await q(ADM_A, `update public.categories set name = 'Minuman Panas' where id = $1`, [catBtwp]);
    expect((await audit('category.create')).length).toBeGreaterThanOrEqual(1);
    const upd = await audit('category.update');
    expect(upd[upd.length - 1]?.old_values).toEqual({ name: 'Minuman', is_active: true });
    expect(upd[upd.length - 1]?.new_values).toEqual({ name: 'Minuman Panas', is_active: true });
  });

  it('percobaan yang ditolak tidak meninggalkan audit', async () => {
    const before = (await db.query(`select 1 from public.audit_logs`)).rows.length;
    await expectDbError(
      q(
        ADM_K,
        `insert into public.products (organization_id, name, price) values ($1,'Ditolak',1000)`,
        [btwp],
      ),
    );
    await q(ADM_K, `update public.products set price = 1 where id = $1`, [prodBtwp]);
    expect((await db.query(`select 1 from public.audit_logs`)).rows.length).toBe(before);
  });
});

describe('storage product-images', () => {
  const img = `00000000-0000-4000-8000-0000000000aa`;
  const insertObj = (sub: string, name: string, bucket = 'product-images') =>
    q(sub, `insert into storage.objects (bucket_id, name) values ($1,$2) returning id`, [
      bucket,
      name,
    ]);

  it('bucket privat, batas 2 MB, hanya jpeg/png/webp', async () => {
    const r = await db.query<{
      public: boolean;
      file_size_limit: string;
      allowed_mime_types: string[];
    }>(
      `select public, file_size_limit::text as file_size_limit, allowed_mime_types from storage.buckets where id='product-images'`,
    );
    expect(r.rows[0]).toMatchObject({ public: false, file_size_limit: '2097152' });
    expect(r.rows[0]?.allowed_mime_types).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  });

  it('pengelola produk mengunggah ke folder organisasinya', async () => {
    expect(await insertObj(ADM_A, `${btwp}/foto-1.png`)).toHaveLength(1);
  });

  it.each([
    ['folder organisasi lain', () => `${buwp}/x.png`],
    ['organisasi tidak ada', () => `${img}/x.png`],
    ['tanpa folder organisasi', () => `x.png`],
    ['path traversal', () => `${btwp}/../${buwp}/x.png`],
    ['subfolder tambahan', () => `${btwp}/a/b.png`],
    ['karakter tidak sah', () => `${btwp}/a b.png`],
  ])('unggah ditolak: %s', async (_l, name) => {
    const msg = await expectDbError(insertObj(ADM_A, name()));
    expect(msg).toMatch(/row-level security/i);
  });

  it('kasir (tanpa product.manage) dan anon tidak dapat mengunggah', async () => {
    expect(await expectDbError(insertObj(ADM_K, `${btwp}/k.png`))).toMatch(/row-level security/i);
    const msg = await expectDbError(
      as(db, { role: 'anon' }, (tx) =>
        tx.query(`insert into storage.objects (bucket_id, name) values ('product-images', $1)`, [
          `${btwp}/z.png`,
        ]),
      ),
    );
    expect(msg).toMatch(/row-level security|permission denied/i);
  });

  it('anggota organisasi membaca objek; non-anggota dan anon tidak', async () => {
    expect(
      await q(ADM_K, `select name from storage.objects where bucket_id='product-images'`),
    ).toHaveLength(1);
    expect(
      await q(ADM_B, `select name from storage.objects where bucket_id='product-images'`),
    ).toEqual([]);
    expect(
      await q(ADM_X, `select name from storage.objects where bucket_id='product-images'`),
    ).toEqual([]);
    const anon = await as(db, { role: 'anon' }, (tx) =>
      tx.query(`select name from storage.objects where bucket_id='product-images'`),
    );
    expect(anon.rows).toEqual([]);
  });

  it('hanya pengelola yang dapat menghapus; kasir tidak (0 baris terdampak)', async () => {
    const k = await as(db, auth(ADM_K), (tx) =>
      tx.query(`delete from storage.objects where bucket_id='product-images'`),
    );
    expect(k.affectedRows).toBe(0);
    const a = await as(db, auth(ADM_A), (tx) =>
      tx.query(`delete from storage.objects where bucket_id='product-images'`),
    );
    expect(a.affectedRows).toBe(1);
  });
});
