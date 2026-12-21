-- Milestone 11: Sesi dan Keamanan.
--  * app_settings: batas tidak aktif (idle_timeout_minutes) dan wajib MFA Super Admin
--    (require_mfa_super_admin).
--  * is_super_admin() ikut memeriksa level jaminan sesi (AAL2) bila MFA diwajibkan, sehingga
--    seluruh RLS dan RPC Super Admin menolak sesi yang hanya lolos kata sandi.
--  * get_security_policy(): kebijakan yang perlu diketahui klien (semua pengguna masuk).
-- Masa berlaku sesi JWT dan panjang kata sandi tetap diatur di konfigurasi Supabase Auth.

-- ---------------------------------------------------------------------------
-- Kunci pengaturan baru
-- ---------------------------------------------------------------------------
alter table public.app_settings drop constraint app_settings_key_known;
alter table public.app_settings add constraint app_settings_key_known
  check (key in ('low_stock_threshold_default', 'idle_timeout_minutes', 'require_mfa_super_admin'));

-- ---------------------------------------------------------------------------
-- Pemeriksaan AAL. Membaca klaim JWT langsung (request.jwt.claims, diisi PostgREST).
-- ---------------------------------------------------------------------------
create function public.jwt_aal()
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal',
    ''
  );
$$;

-- True bila MFA tidak diwajibkan, atau sesi sudah AAL2.
create function public.mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    not coalesce(
      (select s.value = 'true'::jsonb from public.app_settings s
        where s.key = 'require_mfa_super_admin'),
      false
    )
    or public.jwt_aal() = 'aal2';
$$;

revoke execute on function public.jwt_aal(), public.mfa_satisfied()
  from public, anon, authenticated;

-- Super Admin yang aktif DAN memenuhi syarat MFA. Tanda tangan dan hak eksekusi tetap.
create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active and p.role = 'super_admin'
  ) and public.mfa_satisfied();
$$;

-- ---------------------------------------------------------------------------
-- Kebijakan untuk klien (bukan rahasia): wajib MFA dan batas tidak aktif.
-- ---------------------------------------------------------------------------
create function public.get_security_policy()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  return jsonb_build_object(
    'require_mfa_super_admin',
      coalesce((select s.value = 'true'::jsonb from public.app_settings s
                 where s.key = 'require_mfa_super_admin'), false),
    'idle_timeout_minutes',
      coalesce((select (s.value #>> '{}')::int from public.app_settings s
                 where s.key = 'idle_timeout_minutes'), 0)
  );
end;
$$;
revoke execute on function public.get_security_policy() from public, anon;
grant execute on function public.get_security_policy() to authenticated;

-- ---------------------------------------------------------------------------
-- set_app_setting: tambah validasi kunci baru. Tanda tangan dan hak eksekusi tetap.
-- Mengaktifkan wajib-MFA hanya boleh dari sesi AAL2 agar pelaku tidak mengunci dirinya.
-- ---------------------------------------------------------------------------
create or replace function public.set_app_setting(p_key text, p_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.is_super_admin() then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;

  if p_key = 'low_stock_threshold_default' then
    if p_value is null or jsonb_typeof(p_value) <> 'number'
       or (p_value #>> '{}')::numeric <> trunc((p_value #>> '{}')::numeric)
       or (p_value #>> '{}')::numeric < 0
       or (p_value #>> '{}')::numeric > 1000000 then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'value';
    end if;
  elsif p_key = 'idle_timeout_minutes' then
    -- 0 = nonaktif; selain itu 5 menit sampai 24 jam.
    if p_value is null or jsonb_typeof(p_value) <> 'number'
       or (p_value #>> '{}')::numeric <> trunc((p_value #>> '{}')::numeric)
       or not ((p_value #>> '{}')::numeric = 0
               or (p_value #>> '{}')::numeric between 5 and 1440) then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'value';
    end if;
  elsif p_key = 'require_mfa_super_admin' then
    if p_value is null or jsonb_typeof(p_value) <> 'boolean' then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'value';
    end if;
    if p_value = 'true'::jsonb and public.jwt_aal() <> 'aal2' then
      raise exception 'MFA_REQUIRED' using errcode = 'PT403';
    end if;
  else
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'key';
  end if;

  select s.value into v_old from public.app_settings s where s.key = p_key;

  insert into public.app_settings as s (key, value, updated_by)
  values (p_key, p_value, (select auth.uid()))
  on conflict (key) do update
    set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();

  perform public.write_audit(
    'setting.update', null, 'app_setting', p_key,
    case when v_old is null then null else jsonb_build_object('value', v_old) end,
    jsonb_build_object('value', p_value)
  );

  return jsonb_build_object('key', p_key, 'value', p_value);
end;
$$;
