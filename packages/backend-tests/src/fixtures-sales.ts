import type { PGlite } from '@electric-sql/pglite';
import { as } from './harness';

export const SA = '00000000-0000-4000-8000-000000000001';

export interface Users {
  SA: string;
  REP_A: string;
  REP_NOFIN: string;
  KAS: string;
  REP_B: string;
  X: string;
}

export interface World {
  db: PGlite;
  btwp: string;
  buwp: string;
  users: Users;
}

/** Dunia uji bersama untuk tes laporan dan data publik: pengguna, dua organisasi, produk, penjualan, pembatalan, keuangan. */
export async function buildWorld(db: PGlite): Promise<World> {
  const users: Users = {
    SA,
    REP_A: '00000000-0000-4000-8000-0000000000a1',
    REP_NOFIN: '00000000-0000-4000-8000-0000000000a2',
    KAS: '00000000-0000-4000-8000-0000000000a3',
    REP_B: '00000000-0000-4000-8000-0000000000b1',
    X: '00000000-0000-4000-8000-0000000000c1',
  };
  for (const [name, id] of Object.entries(users) as Array<[keyof Users, string]>) {
    const email = `${name.toLowerCase()}@example.test`;
    await db.query('insert into auth.users (id, email) values ($1,$2)', [id, email]);
    await db.query(
      'insert into public.profiles (id, email, full_name, role) values ($1,$2,$3,$4)',
      [id, email, `Nama ${name}`, name === 'SA' ? 'super_admin' : 'admin'],
    );
  }
  const org = async (code: string) =>
    (await db.query<{ id: string }>(`select id from public.organizations where code=$1`, [code]))
      .rows[0]!.id;
  const btwp = await org('BTWP');
  const buwp = await org('BUWP');
  await db.query(
    `insert into public.organization_members (user_id, organization_id, access_level, permissions) values
       ($1,$2,'manage','{report.view,finance.view,finance.record,pos.sell,pos.void,pos.oversell}'),
       ($3,$2,'manage','{report.view}'), ($4,$2,'manage','{pos.sell}'),
       ($5,$6,'manage','{report.view,finance.view,pos.sell}')`,
    [users.REP_A, btwp, users.REP_NOFIN, users.KAS, users.REP_B, buwp],
  );
  return { db, btwp, buwp, users };
}

export const call = <T>(db: PGlite, sub: string, sql: string, params: unknown[] = []) =>
  as(db, { role: 'authenticated', sub }, async (tx) => (await tx.query<T>(sql, params)).rows);
