// Logika murni (tanpa Deno/jaringan) untuk admin-user-management agar dapat diuji di Vitest.

export type ErrorCode =
  'VALIDATION_ERROR' | 'FORBIDDEN' | 'UNAUTHENTICATED' | 'NOT_FOUND' | 'CONFLICT' | 'INTERNAL';

export class FunctionError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly status: number,
    message: string = code,
  ) {
    super(message);
  }
}

export type Gender = 'male' | 'female';

export type AdminRequest =
  | { action: 'create'; email: string; full_name: string; password: string; gender?: Gender }
  | { action: 'set_active'; user_id: string; is_active: boolean }
  | { action: 'reset_password'; user_id: string; password: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 72; // batas bcrypt

function bad(detail: string): never {
  throw new FunctionError('VALIDATION_ERROR', 400, `VALIDATION_ERROR: ${detail}`);
}

function str(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') bad(field);
  const s = value.trim();
  if (s.length === 0 || s.length > max) bad(field);
  return s;
}

function validatePassword(value: unknown): string {
  if (typeof value !== 'string') bad('password');
  if (value.length < PASSWORD_MIN || value.length > PASSWORD_MAX) bad('password');
  return value;
}

function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) bad(field);
  return value;
}

/** Opsional; kosong berarti belum diisi. Hanya dua nilai yang diterima. */
function optionalGender(value: unknown): Gender | undefined {
  if (value === undefined || value === null) return undefined;
  if (value !== 'male' && value !== 'female') bad('gender');
  return value;
}

/** Validasi dan normalisasi isi permintaan. Kata sandi tidak pernah dicatat atau dikembalikan. */
export function parseRequest(body: unknown): AdminRequest {
  if (typeof body !== 'object' || body === null) bad('body');
  const b = body as Record<string, unknown>;

  switch (b.action) {
    case 'create': {
      const email = str(b.email, 'email', 254).toLowerCase();
      if (!EMAIL_RE.test(email)) bad('email');
      const gender = optionalGender(b.gender);
      return {
        action: 'create',
        email,
        full_name: str(b.full_name, 'full_name', 120),
        password: validatePassword(b.password),
        ...(gender ? { gender } : {}),
      };
    }
    case 'set_active': {
      if (typeof b.is_active !== 'boolean') bad('is_active');
      return { action: 'set_active', user_id: uuid(b.user_id, 'user_id'), is_active: b.is_active };
    }
    case 'reset_password':
      return {
        action: 'reset_password',
        user_id: uuid(b.user_id, 'user_id'),
        password: validatePassword(b.password),
      };
    default:
      return bad('action');
  }
}

/** Aturan target: hanya akun Admin biasa yang boleh diubah; tidak boleh diri sendiri. */
export function assertManageableTarget(
  caller: { id: string },
  target: { id: string; role: string } | null,
): void {
  if (!target) throw new FunctionError('NOT_FOUND', 404);
  if (target.id === caller.id) {
    throw new FunctionError('FORBIDDEN', 403, 'FORBIDDEN: tidak dapat mengubah akun sendiri');
  }
  if (target.role !== 'admin') {
    throw new FunctionError('FORBIDDEN', 403, 'FORBIDDEN: hanya akun Admin yang dapat dikelola');
  }
}

/** Ban sangat panjang = nonaktif (token refresh tidak dapat diperbarui); 'none' = aktif kembali. */
export function banDuration(isActive: boolean): string {
  return isActive ? 'none' : '876000h';
}

export interface AuditEntry {
  actor_id: string;
  organization_id: null;
  action: string;
  entity_type: 'profile';
  entity_id: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
}

/** Entri audit untuk aksi akun. Kata sandi tidak pernah masuk ke audit (hanya penanda reset). */
export function buildAuditEntry(
  request: AdminRequest,
  callerId: string,
  targetId: string,
): AuditEntry {
  const base = {
    actor_id: callerId,
    organization_id: null,
    entity_type: 'profile' as const,
    entity_id: targetId,
  };
  switch (request.action) {
    case 'create':
      return {
        ...base,
        action: 'user.create',
        old_values: null,
        new_values: {
          email: request.email,
          full_name: request.full_name,
          role: 'admin',
          ...(request.gender ? { gender: request.gender } : {}),
        },
      };
    case 'set_active':
      return {
        ...base,
        action: 'user.set_active',
        old_values: { is_active: !request.is_active },
        new_values: { is_active: request.is_active },
      };
    case 'reset_password':
      return {
        ...base,
        action: 'user.reset_password',
        old_values: null,
        new_values: { password_reset: true },
      };
  }
}

// ---------------------------------------------------------------------------
// CORS, diagnostik autentikasi, dan klasifikasi galat basis data (murni, dapat diuji).
// ---------------------------------------------------------------------------

/** Origin pengembangan lokal yang selalu diizinkan. */
export const DEV_ORIGIN = 'http://localhost:5173';

/**
 * Daftar origin yang diizinkan: DEV_ORIGIN + nilai ALLOWED_ORIGIN yang dipisah koma.
 * Spasi dan entri kosong diabaikan; garis miring di akhir dibuang agar cocok dengan header Origin.
 */
export function parseAllowedOrigins(envValue: string | undefined | null): Set<string> {
  const origins = new Set<string>([DEV_ORIGIN]);
  for (const raw of (envValue ?? '').split(',')) {
    const o = raw.trim().replace(/\/+$/, '');
    if (o !== '') origins.add(o);
  }
  return origins;
}

/**
 * Header CORS. `Access-Control-Allow-Origin` HANYA dikirim bila origin diizinkan
 * (mengirim string kosong membuat peramban menolak dengan pesan yang menyesatkan).
 * `x-client-info` dikirim otomatis oleh supabase-js dan harus diizinkan pada preflight.
 */
export function corsHeaders(
  origin: string | null | undefined,
  allowed: ReadonlySet<string>,
): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin && allowed.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

/** Hanya kode PostgreSQL 23505 (unique_violation) yang merupakan konflik data. */
export function isUniqueViolation(code: string | null | undefined): boolean {
  return code === '23505';
}

export interface AuthDiagnostic {
  caller_id: string;
  profile_found: boolean;
  role: string | null;
  is_active: boolean | null;
  reason: 'no_profile' | 'not_super_admin' | 'inactive';
}

/**
 * Diagnostik aman untuk log saat 403: hanya ID pemanggil (UUID) dan status profil.
 * Tidak memuat token, email, kata sandi, atau isi permintaan.
 */
export function buildAuthDiagnostic(
  callerId: string,
  profile: { role: string; is_active: boolean } | null,
): AuthDiagnostic {
  if (!profile) {
    return {
      caller_id: callerId,
      profile_found: false,
      role: null,
      is_active: null,
      reason: 'no_profile',
    };
  }
  return {
    caller_id: callerId,
    profile_found: true,
    role: profile.role,
    is_active: profile.is_active,
    reason: profile.role !== 'super_admin' ? 'not_super_admin' : 'inactive',
  };
}
