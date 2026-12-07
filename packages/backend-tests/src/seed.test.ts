import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDb } from './harness';

const SEED = readFileSync(resolve(__dirname, '../../../supabase/seed.sql'), 'utf8');
const SA = '00000000-0000-4000-8000-000000000001';
const ADM = '00000000-0000-4000-8000-0000000000a1';

let db: PGlite;
const count = async (table: string, where = 'true') =>
  Number(
    (await db.query<{ n: string }>(`select count(*)::text n from public.${table} where ${where}`))
      .rows[0]!.n,
  );
const orgCount = (code: string, table: 'categories' | 'products') =>
  count(table, `organization_id = (select id from public.organizations where code='${code}')`);
const runSeed = () => db.exec(SEED);

beforeAll(async () => {
  db = await createDb();
});

describe('seed.sql (data contoh pengembangan)', () => {
  it('tanpa akun sama sekali: tidak galat dan tidak mengisi apa pun', async () => {
    await runSeed();
    expect(await count('categories')).toBe(0);
    expect(await count('products')).toBe(0);
  });

  it('dengan Super Admin: 4 kategori dan 6 produk untuk organisasi yang ada; MBSW yang belum ada dilewati dan tidak dibuat', async () => {
    await db.query(
      `insert into auth.users (id, email) values ($1,'sa@example.test'), ($2,'adm@example.test')`,
      [SA, ADM],
    );
    await db.query(
      `insert into public.profiles (id, email, full_name, role, created_at) values
         ($1,'adm@example.test','Admin Biasa','admin','2020-01-01'), ($2,'sa@example.test','Super','super_admin','2026-01-01')`,
      [ADM, SA],
    );
    await runSeed();
    for (const code of ['BTWP', 'BUWP']) {
      expect(await orgCount(code, 'categories')).toBe(4);
      expect(await orgCount(code, 'products')).toBe(6);
    }
    expect(await count('organizations', `code = 'MBSW'`)).toBe(0);
    expect(await count('categories')).toBe(8);
    expect(await count('products')).toBe(12);
  });

  it('created_by memilih Super Admin aktif lebih dulu walau akun Admin lebih lama', async () => {
    expect(await count('products', `created_by <> '${SA}'`)).toBe(0);
    expect(await count('categories', `created_by <> '${SA}'`)).toBe(0);
  });

  it('idempoten: dijalankan berulang tidak menambah baris dan tidak menimpa perubahan pengguna', async () => {
    await db.query(`update public.products set price = 99999 where lower(name) = 'kopi susu'`);
    await db.query(
      `update public.products set is_active = false where lower(name) = 'stiker pack'`,
    );
    await runSeed();
    await runSeed();
    expect(await count('categories')).toBe(8);
    expect(await count('products')).toBe(12);
    expect(await count('products', `lower(name) = 'kopi susu' and price = 99999`)).toBe(2);
    expect(await count('products', `lower(name) = 'stiker pack' and not is_active`)).toBe(2);
  });

  it('data valid: harga positif, kategori satu organisasi, stok 0, nama unik per organisasi', async () => {
    expect(await count('products', 'price <= 0')).toBe(0);
    expect(await count('products', 'stock_qty <> 0')).toBe(0);
    expect(await count('products', 'category_id is null')).toBe(0);
    const names = (
      await db.query<{ n: number }>(
        `select count(distinct lower(name))::int n from public.products where organization_id = (select id from public.organizations where code='BTWP')`,
      )
    ).rows[0]!.n;
    expect(names).toBe(6);
    const mismatch = await db.query(
      `select 1 from public.products p join public.categories c on c.id = p.category_id where c.organization_id <> p.organization_id`,
    );
    expect(mismatch.rows).toEqual([]);
    expect(await count('stock_movements')).toBe(0); // stok hanya lewat buku besar
  });

  it('MBSW yang dibuat belakangan terisi pada seed berikutnya tanpa mengganggu organisasi lain', async () => {
    await db.query(`insert into public.organizations (code, name) values ('MBSW', 'MBSW Uji')`);
    await runSeed();
    expect(await orgCount('MBSW', 'categories')).toBe(4);
    expect(await orgCount('MBSW', 'products')).toBe(6);
    expect(await count('products')).toBe(18);
    expect(await count('products', `lower(name) = 'kopi susu' and price = 99999`)).toBe(2); // tetap tidak ditimpa
  });

  it('tidak menyentuh data selain kategori dan produk (transaksi, kas, stok, dan audit tidak berubah)', async () => {
    const tables = [
      'transactions',
      'cash_transactions',
      'cash_sessions',
      'stock_movements',
      'audit_logs',
      'fund_sources',
      'organizations',
    ];
    const snap = async () => Promise.all(tables.map((t) => count(t)));
    const before = await snap();
    await runSeed();
    expect(await snap()).toEqual(before);
  });
});
