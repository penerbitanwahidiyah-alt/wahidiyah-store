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

export type AdminRequest =
  | { action: 'create'; email: string; full_name: string; password: string }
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

/** Validasi dan normalisasi isi permintaan. Kata sandi tidak pernah dicatat atau dikembalikan. */
export function parseRequest(body: unknown): AdminRequest {
  if (typeof body !== 'object' || body === null) bad('body');
  const b = body as Record<string, unknown>;

  switch (b.action) {
    case 'create': {
      const email = str(b.email, 'email', 254).toLowerCase();
      if (!EMAIL_RE.test(email)) bad('email');
      return {
        action: 'create',
        email,
        full_name: str(b.full_name, 'full_name', 120),
        password: validatePassword(b.password),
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
        new_values: { email: request.email, full_name: request.full_name, role: 'admin' },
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
