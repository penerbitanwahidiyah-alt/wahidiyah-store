import type { MyContext } from '@wahidiyah/shared';
import { getOfflineDb, isIndexedDbSupported } from './db';
import { OFFLINE_SESSION_MAX_AGE_MS } from './policy';
import type { LocalAuthContextSnapshot } from './types';

function authKey(userId: string): `auth_context:${string}` {
  return `auth_context:${userId}`;
}

/**
 * Menyimpan konteks otorisasi non-rahasia (profil + keanggotaan organisasi) ke IndexedDB.
 * Tidak pernah menyimpan token autentikasi, kata sandi, atau kunci rahasia.
 */
export async function cacheAuthContext(userId: string, context: MyContext): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const db = getOfflineDb();
  const nowIso = new Date().toISOString();
  const value: LocalAuthContextSnapshot = {
    user_id: userId,
    context,
    cached_at: nowIso,
    last_verified_at: nowIso,
  };
  await db.reference_data.put({
    key: authKey(userId),
    value,
    updated_at: nowIso,
  });
}

export type CachedAuthLookup =
  | { status: 'valid'; snapshot: LocalAuthContextSnapshot }
  | { status: 'expired'; snapshot: LocalAuthContextSnapshot }
  | { status: 'missing' };

export async function getCachedAuthContext(
  userId: string,
  nowMs = Date.now(),
): Promise<CachedAuthLookup> {
  if (!isIndexedDbSupported()) return { status: 'missing' };
  const db = getOfflineDb();
  const row = await db.reference_data.get(authKey(userId));
  if (!row || !row.key.startsWith('auth_context:')) return { status: 'missing' };
  const snapshot = row.value as LocalAuthContextSnapshot;
  if (snapshot.user_id !== userId) return { status: 'missing' };

  const verifiedAt = Date.parse(snapshot.last_verified_at);
  if (!Number.isFinite(verifiedAt) || nowMs - verifiedAt > OFFLINE_SESSION_MAX_AGE_MS) {
    return { status: 'expired', snapshot };
  }
  return { status: 'valid', snapshot };
}

/** Menghapus cache konteks saat keluar akun; antrean transaksi lokal tetap dipertahankan per user_id. */
export async function clearCachedAuthContext(userId?: string): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const db = getOfflineDb();
  if (userId) {
    await db.reference_data.delete(authKey(userId));
    return;
  }
  const keys = await db.reference_data
    .filter((r) => r.key.startsWith('auth_context:'))
    .primaryKeys();
  if (keys.length > 0) await db.reference_data.bulkDelete(keys);
}
