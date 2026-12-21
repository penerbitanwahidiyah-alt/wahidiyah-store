import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(here, '../../../supabase/migrations');

/**
 * Meniru bagian Supabase yang dipakai migrasi: peran (anon/authenticated/service_role),
 * skema auth (auth.users, auth.uid()). Pengujian dengan Postgres nyata (PGlite), bukan mock.
 */
export const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant all on all tables in schema public to service_role;

  -- Skema storage minimal (meniru Supabase Storage): bucket dan objek dengan RLS.
  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean not null default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
    name text, owner uuid default auth.uid(), created_at timestamptz default now()
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  grant select on storage.buckets to anon, authenticated;
`;

/** Isi seluruh migrasi berurutan (dipakai juga oleh harness Postgres sungguhan). */
export function loadMigrations(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));
}

export async function createDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }
  return db;
}

export type Who = { role: 'authenticated' | 'anon'; sub?: string; aal?: 'aal1' | 'aal2' };

type Tx = Parameters<Parameters<PGlite['transaction']>[0]>[0];

/** Jalankan blok kode sebagai peran dan pengguna tertentu (mirip request PostgREST). */
export async function as<T>(db: PGlite, who: Who, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${who.role}`);
    if (who.sub) await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who.sub]);
    if (who.aal) {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: who.sub, aal: who.aal }),
      ]);
    }
    return fn(tx);
  });
}

export async function expectDbError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('Diharapkan error, tetapi operasi berhasil');
}
