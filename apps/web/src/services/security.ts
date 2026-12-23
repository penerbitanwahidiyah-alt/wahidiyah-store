import { messageForAppError } from '../lib/errors';
import { getSupabase } from './supabase';
import type { ActionResult } from './auth';

export interface SecurityPolicy {
  requireMfaSuperAdmin: boolean;
  /** 0 = nonaktif. */
  idleTimeoutMinutes: number;
}

export interface MfaState {
  currentLevel: 'aal1' | 'aal2' | null;
  nextLevel: 'aal1' | 'aal2' | null;
  /** Faktor TOTP yang sudah terverifikasi. */
  factors: { id: string; friendlyName: string | null }[];
}

export interface TotpEnrollment {
  factorId: string;
  /** Data URI SVG kode QR (diizinkan CSP: img-src data:). */
  qrCode: string;
  secret: string;
}

const NOT_CONFIGURED = 'Aplikasi belum dikonfigurasi.';
const MFA_FRIENDLY_NAME = 'Aplikasi Authenticator';

export async function loadSecurityPolicy(): Promise<
  { ok: true; policy: SecurityPolicy } | { ok: false; message: string }
> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { data, error } = await sb.rpc('get_security_policy');
  if (error) return { ok: false, message: messageForAppError({ message: error.message }) };
  const raw = (data ?? {}) as { require_mfa_super_admin?: unknown; idle_timeout_minutes?: unknown };
  return {
    ok: true,
    policy: {
      requireMfaSuperAdmin: raw.require_mfa_super_admin === true,
      idleTimeoutMinutes:
        typeof raw.idle_timeout_minutes === 'number' ? raw.idle_timeout_minutes : 0,
    },
  };
}

/** Tipe supabase-js melebar ke string; hanya aal1/aal2 yang bermakna bagi aplikasi. */
function toAal(level: string | null): 'aal1' | 'aal2' | null {
  return level === 'aal1' || level === 'aal2' ? level : null;
}

export async function loadMfaState(): Promise<
  { ok: true; state: MfaState } | { ok: false; message: string }
> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const [aal, factors] = await Promise.all([
    sb.auth.mfa.getAuthenticatorAssuranceLevel(),
    sb.auth.mfa.listFactors(),
  ]);
  if (aal.error || factors.error) {
    return { ok: false, message: 'Tidak dapat memuat status MFA.' };
  }
  return {
    ok: true,
    state: {
      currentLevel: toAal(aal.data.currentLevel),
      nextLevel: toAal(aal.data.nextLevel),
      // `totp` hanya berisi faktor berstatus verified.
      factors: factors.data.totp.map((f) => ({ id: f.id, friendlyName: f.friendly_name ?? null })),
    },
  };
}

/** Mulai pendaftaran TOTP. Faktor setengah jadi dari percobaan sebelumnya dibersihkan lebih dulu. */
export async function enrollTotp(): Promise<
  { ok: true; enrollment: TotpEnrollment } | { ok: false; message: string }
> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const existing = await sb.auth.mfa.listFactors();
  if (!existing.error) {
    for (const f of existing.data.all) {
      if (f.factor_type === 'totp' && f.status === 'unverified') {
        await sb.auth.mfa.unenroll({ factorId: f.id });
      }
    }
  }
  const { data, error } = await sb.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: MFA_FRIENDLY_NAME,
  });
  if (error) return { ok: false, message: 'Gagal memulai pendaftaran MFA. Coba lagi.' };
  return {
    ok: true,
    enrollment: { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret },
  };
}

/** Verifikasi kode 6 digit: menyelesaikan pendaftaran atau menaikkan sesi ke AAL2. */
export async function verifyTotp(factorId: string, code: string): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
  if (error) return { ok: false, message: 'Kode tidak valid atau kedaluwarsa. Coba lagi.' };
  return { ok: true };
}

/** Membatalkan pendaftaran yang belum diverifikasi, tanpa syarat AAL2. */
export async function cancelEnrollment(factorId: string): Promise<void> {
  await getSupabase()?.auth.mfa.unenroll({ factorId });
}

/** Menghapus faktor terverifikasi. Supabase mensyaratkan sesi AAL2. */
export async function removeTotp(factorId: string): Promise<ActionResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: NOT_CONFIGURED };
  const { error } = await sb.auth.mfa.unenroll({ factorId });
  if (error) {
    return {
      ok: false,
      message: 'Gagal menonaktifkan MFA. Masuk ulang dengan kode MFA lalu coba lagi.',
    };
  }
  return { ok: true };
}
