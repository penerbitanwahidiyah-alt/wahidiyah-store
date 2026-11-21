// Edge Function: admin-user-management (D-017, AUTH-2, AUTH-7, AUTH-8).
// Hanya Super Admin aktif. Memakai service_role HANYA di sisi server (environment fungsi).
// Kata sandi tidak pernah dikembalikan atau dicatat di log.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  assertManageableTarget,
  banDuration,
  buildAuditEntry,
  FunctionError,
  parseRequest,
} from './logic.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '';

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allow = ALLOWED_ORIGIN !== '' && origin === ALLOWED_ORIGIN ? origin : '';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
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
    const { data: callerProfile } = await admin
      .from('profiles')
      .select('id, role, is_active')
      .eq('id', caller.id)
      .maybeSingle();
    if (!callerProfile || callerProfile.role !== 'super_admin' || !callerProfile.is_active) {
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
      });
      if (profileErr) {
        // Kompensasi: jangan tinggalkan akun auth tanpa profil.
        await admin.auth.admin.deleteUser(created.user.id);
        throw new FunctionError('CONFLICT', 409);
      }
      await audit(created.user.id);
      return json(req, 201, {
        id: created.user.id,
        email: request.email,
        full_name: request.full_name,
      });
    }

    const { data: target } = await admin
      .from('profiles')
      .select('id, role')
      .eq('id', request.user_id)
      .maybeSingle();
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
      return json(req, e.status, { error: { code: e.code, message: e.message } });
    }
    console.error('admin-user-management: kesalahan tak terduga');
    return json(req, 500, { error: { code: 'INTERNAL' } });
  }
});
