import EmbeddedPostgres from 'embedded-postgres';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { SUPABASE_STUB, loadMigrations } from './harness';

/**
 * Postgres SUNGGUHAN (binari lewat paket embedded-postgres) untuk uji konkurensi dengan banyak koneksi.
 * PGlite hanya punya satu koneksi sehingga kunci baris (FOR UPDATE) tidak dapat dibuktikan di sana.
 * Catatan: versi mayor Postgres di sini dapat berbeda dari Supabase; semantik penguncian yang diuji sama.
 */
export interface RealPg {
  pool: pg.Pool;
  admin: pg.Pool;
  stop: () => Promise<void>;
}

/** Abaikan putusnya koneksi karena server dimatikan (admin_shutdown); galat lain tetap dilempar. */
function ignoreShutdown(err: Error & { code?: string }): void {
  if (err.code !== '57P01') throw err;
}

export async function startRealPg(): Promise<RealPg> {
  const dir = join(tmpdir(), `wh-epg-${Math.random().toString(36).slice(2)}`);
  const port = 50000 + Math.floor(Math.random() * 10000);
  // Disimpan agar bisa ditampilkan bila server gagal menyala.
  const logs: string[] = [];
  const record = (m: unknown) => {
    logs.push(String(m));
    if (logs.length > 40) logs.shift();
  };
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: false,
    // Sandbox berjalan sebagai root; Postgres menolak berjalan sebagai root.
    createPostgresUser: typeof process.getuid === 'function' && process.getuid() === 0,
    onLog: record,
    onError: record,
  });
  try {
    await server.initialise();
    await server.start();
  } catch (e) {
    throw new Error(
      `Postgres gagal menyala: ${String(e)}\n--- log Postgres ---\n${logs.join('\n') || '(kosong)'}`,
    );
  }

  const conn = {
    host: 'localhost',
    port,
    user: 'postgres',
    password: 'postgres',
    database: 'postgres',
  };
  const admin = new pg.Pool({ ...conn, max: 2 });
  await admin.query(SUPABASE_STUB);
  for (const sql of loadMigrations()) await admin.query(sql);

  const pool = new pg.Pool({ ...conn, max: 24 });
  // pg.Pool.end() selesai sebelum soket klien benar-benar tertutup, jadi server.stop() dapat memutus
  // koneksi yang masih terbuka (57P01). Tanpa penangan, event 'error' itu menjadi uncaught exception
  // dan proses uji keluar dengan kode 1 walau semua tes lolos. Hanya shutdown yang diabaikan.
  for (const p of [pool, admin]) p.on('error', ignoreShutdown);
  return {
    pool,
    admin,
    stop: async () => {
      await pool.end();
      await admin.end();
      await server.stop();
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* direktori milik pengguna postgres; abaikan bila tidak dapat dihapus */
      }
    },
  };
}

/** Satu transaksi mandiri sebagai peran authenticated dan pengguna tertentu (mirip satu request PostgREST). */
export async function asUser<T>(
  pool: pg.Pool,
  sub: string,
  fn: (c: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub]);
    const result = await fn(c);
    await c.query('commit');
    return result;
  } catch (e) {
    await c.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

export type Outcome = { ok: true } | { ok: false; message: string; code?: string };

/** Jalankan banyak tugas serentak; kembalikan hasil tiap tugas tanpa melempar. */
export async function settleAll(tasks: Array<() => Promise<unknown>>): Promise<Outcome[]> {
  return Promise.all(
    tasks.map(async (t): Promise<Outcome> => {
      try {
        await t();
        return { ok: true };
      } catch (e) {
        const err = e as { message: string; code?: string };
        return { ok: false, message: err.message, code: err.code };
      }
    }),
  );
}
