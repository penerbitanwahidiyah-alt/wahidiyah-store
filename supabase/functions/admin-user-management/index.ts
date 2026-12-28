// Edge Function: admin-user-management (D-017, AUTH-2, AUTH-7, AUTH-8).
// Hanya Super Admin aktif. Memakai service_role HANYA di sisi server (environment fungsi).
// Kata sandi tidak pernah dikembalikan atau dicatat di log.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  assertManageableTarget,
  banDuration,
  buildAuditEntry,
  buildAuthDiagnostic,
  corsHeaders,
  FunctionError,
  isUniqueViolation,
  parseAllowedOrigins,
  parseRequest,
} from './logic.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// ALLOWED_ORIGIN boleh berisi beberapa origin dipisah koma; http://localhost:5173 selalu diizinkan.
const ALLOWED_ORIGINS = parseAllowedOrigins(Deno.env.get('ALLOWED_ORIGIN'));
console.log('CORS DIAGNOSTIC', {
  configured: ALLOWED_ORIGINS.has('https://wahidiyah-store.vercel.app'),
});
function cors(req: Request): Record<string, string> {
  return corsHeaders(req.headers.get('Origin'), ALLOWED_ORIGINS);
}

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(req), 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: { code: 'METHOD_NOT_ALLOWED' } });

  try {
    // 1. Verifikasi JWT pemanggil.
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) throw new FunctionError('UNAUTHENTICATED', 401);
    const userClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
    const { data: userData, error: userErr } = await userClient.auth.getUser(token);
    if (userErr || !userData.user) throw new FunctionError('UNAUTHENTICATED', 401);
    const caller = userData.user;

    // 2. Pemanggil harus Super Admin aktif (dicek ke database dengan service_role).
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
    const { data: callerProfile, error: profileError } = await admin
      .from('profiles')
      .select('id, role, is_active')
      .eq('id', caller.id)
      .maybeSingle();
    if (profileError) {
      // Galat basis data bukan masalah izin: jangan disamarkan menjadi 403.
      console.error(
        'admin-user-management: galat basis data saat membaca profil pemanggil',
        profileError.code,
      );
      throw new FunctionError('INTERNAL', 500);
    }
    if (!callerProfile || callerProfile.role !== 'super_admin' || !callerProfile.is_active) {
      console.error(
        'AUTH DIAGNOSTIC',
        JSON.stringify(buildAuthDiagnostic(caller.id, callerProfile)),
      );
      throw new FunctionError('FORBIDDEN', 403);
    }

    // 3. Validasi dan jalankan aksi.
    const request = parseRequest(await req.json().catch(() => null));

    // Catat audit setelah aksi berhasil; bila gagal, beri tahu pemanggil (jangan diam-diam).
    const audit = async (targetId: string) => {
      const { error } = await admin
        .from('audit_logs')
        .insert(buildAuditEntry(request, caller.id, targetId));
      if (error) {
        console.error('admin-user-management: gagal menulis audit');
        throw new FunctionError(
          'INTERNAL',
          500,
          'INTERNAL: aksi berhasil tetapi audit gagal dicatat',
        );
      }
    };

    if (request.action === 'create') {
      const { data: created, error } = await admin.auth.admin.createUser({
        email: request.email,
        password: request.password,
        email_confirm: true,
        user_metadata: { full_name: request.full_name, must_change_password: true },
      });
      if (error || !created.user) {
        const duplicate = /already|registered|exists/i.test(error?.message ?? '');
        throw new FunctionError(duplicate ? 'CONFLICT' : 'VALIDATION_ERROR', duplicate ? 409 : 400);
      }
      const { error: profileErr } = await admin.from('profiles').insert({
        id: created.user.id,
        email: request.email,
        full_name: request.full_name,
        role: 'admin',
        ...(request.gender ? { gender: request.gender } : {}),
      });
      if (profileErr) {
        // Kompensasi: jangan tinggalkan akun auth tanpa profil.
        await admin.auth.admin.deleteUser(created.user.id);
        // Hanya pelanggaran keunikan (23505) yang merupakan konflik; selain itu galat server.
        if (isUniqueViolation(profileErr.code)) throw new FunctionError('CONFLICT', 409);
        console.error(
          'admin-user-management: galat basis data saat membuat profil',
          profileErr.code,
        );
        throw new FunctionError('INTERNAL', 500);
      }
      await audit(created.user.id);
      return json(req, 201, {
        id: created.user.id,
        email: request.email,
        full_name: request.full_name,
      });
    }

    const { data: target, error: targetError } = await admin
      .from('profiles')
      .select('id, role')
      .eq('id', request.user_id)
      .maybeSingle();
    if (targetError) {
      console.error(
        'admin-user-management: galat basis data saat membaca profil target',
        targetError.code,
      );
      throw new FunctionError('INTERNAL', 500);
    }
    assertManageableTarget({ id: caller.id }, target);

    if (request.action === 'set_active') {
      const { error: upErr } = await admin
        .from('profiles')
        .update({ is_active: request.is_active })
        .eq('id', request.user_id);
      if (upErr) throw new FunctionError('VALIDATION_ERROR', 400);
      const { error: banErr } = await admin.auth.admin.updateUserById(request.user_id, {
        ban_duration: banDuration(request.is_active),
      });
      if (banErr) throw new FunctionError('VALIDATION_ERROR', 400);
      await audit(request.user_id);
      return json(req, 200, { id: request.user_id, is_active: request.is_active });
    }

    // reset_password
    const { error: pwErr } = await admin.auth.admin.updateUserById(request.user_id, {
      password: request.password,
      user_metadata: { must_change_password: true },
    });
    if (pwErr) throw new FunctionError('VALIDATION_ERROR', 400);
    await audit(request.user_id);
    return json(req, 200, { id: request.user_id, password_reset: true });
  } catch (e) {
    if (e instanceof FunctionError) {
      console.error('FUNCTION ERROR', e.code, e.status);
      return json(req, e.status, {
        error: { code: e.code, message: e.message },
      });
    }

    console.error('UNEXPECTED ERROR', e instanceof Error ? e.message : String(e));

    return json(req, 500, { error: { code: 'INTERNAL' } });
  }
});
