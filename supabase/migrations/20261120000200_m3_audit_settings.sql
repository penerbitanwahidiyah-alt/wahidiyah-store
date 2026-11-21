-- Milestone 3: audit log append-only (AUD-1, AUD-2), pengaturan aplikasi, audit pada
-- set_member_access dan perubahan organisasi.

-- ---------------------------------------------------------------------------
-- audit_logs (append-only)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id),
  organization_id uuid references public.organizations (id),
  action text not null,
  entity_type text,
  entity_id text,
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz not null default now(),
  constraint audit_logs_action_not_blank check (length(trim(action)) > 0)
);
create index audit_logs_created_idx on public.audit_logs (created_at desc, id desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);
create index audit_logs_org_idx on public.audit_logs (organization_id, created_at desc);

create function public.forbid_audit_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'AUDIT_IMMUTABLE' using errcode = 'PT403';
end;
$$;

create trigger audit_logs_no_update_delete
  before update or delete on public.audit_logs
  for each row execute function public.forbid_audit_change();
create trigger audit_logs_no_truncate
  before truncate on public.audit_logs
  for each statement execute function public.forbid_audit_change();

alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (public.is_super_admin());

revoke all on public.audit_logs from public, anon, authenticated;
grant select on public.audit_logs to authenticated;

-- Penulis audit internal: hanya dipanggil fungsi SECURITY DEFINER dan trigger, tidak oleh klien.
create function public.write_audit(
  p_action text,
  p_organization_id uuid,
  p_entity_type text,
  p_entity_id text,
  p_old jsonb,
  p_new jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs
    (actor_id, organization_id, action, entity_type, entity_id, old_values, new_values)
  values
    ((select auth.uid()), p_organization_id, p_action, p_entity_type, p_entity_id, p_old, p_new);
$$;
revoke execute on function public.write_audit(text, uuid, text, text, jsonb, jsonb)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Audit perubahan organisasi (nama, logo, status)
-- ---------------------------------------------------------------------------
create function public.audit_organizations_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.name is distinct from old.name
     or new.logo_path is distinct from old.logo_path
     or new.is_active is distinct from old.is_active then
    perform public.write_audit(
      'organization.update', new.id, 'organization', new.id::text,
      jsonb_build_object('name', old.name, 'logo_path', old.logo_path, 'is_active', old.is_active),
      jsonb_build_object('name', new.name, 'logo_path', new.logo_path, 'is_active', new.is_active)
    );
  end if;
  return new;
end;
$$;

create trigger organizations_audit
  after update on public.organizations
  for each row execute function public.audit_organizations_update();

-- ---------------------------------------------------------------------------
-- set_member_access: sekarang mencatat audit (nilai sebelum dan sesudah)
-- Tanda tangan sama dengan M2, hak eksekusi tetap.
-- ---------------------------------------------------------------------------
create or replace function public.set_member_access(
  p_user_id uuid,
  p_organization_id uuid,
  p_access_level text,
  p_permissions text[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_perms text[];
  v_old public.organization_members;
  v_old_json jsonb;
  v_row public.organization_members;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.is_super_admin() then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;

  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'NOT_FOUND' using errcode = 'PT404', detail = 'organization';
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = p_user_id and p.role = 'admin' and p.is_active
  ) then
    raise exception 'NOT_FOUND' using errcode = 'PT404', detail = 'user';
  end if;

  select * into v_old
    from public.organization_members
   where user_id = p_user_id and organization_id = p_organization_id;
  v_old_json := case when v_old.user_id is null then null
                     else jsonb_build_object('access_level', v_old.access_level,
                                             'permissions', to_jsonb(v_old.permissions)) end;

  -- Akses null = cabut akses ke organisasi.
  if p_access_level is null then
    delete from public.organization_members
    where user_id = p_user_id and organization_id = p_organization_id;
    if v_old.user_id is not null then
      perform public.write_audit('member.access_revoke', p_organization_id, 'organization_member',
                                 p_user_id::text, v_old_json, null);
    end if;
    return jsonb_build_object(
      'user_id', p_user_id,
      'organization_id', p_organization_id,
      'access_level', null,
      'permissions', '[]'::jsonb
    );
  end if;

  if p_access_level not in ('view', 'manage') then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'access_level';
  end if;

  select coalesce(array_agg(distinct x order by x), '{}')
    into v_perms
    from unnest(coalesce(p_permissions, '{}'::text[])) as x;

  if not (v_perms <@ public.all_permissions()) then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'permissions';
  end if;
  if p_access_level = 'view' and v_perms && public.write_permissions() then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'view_with_write_permission';
  end if;

  insert into public.organization_members as m
    (user_id, organization_id, access_level, permissions, updated_by)
  values
    (p_user_id, p_organization_id, p_access_level::public.org_access, v_perms, (select auth.uid()))
  on conflict (user_id, organization_id) do update
    set access_level = excluded.access_level,
        permissions = excluded.permissions,
        updated_by = excluded.updated_by,
        updated_at = now()
  returning * into v_row;

  perform public.write_audit(
    'member.access_update', p_organization_id, 'organization_member', p_user_id::text,
    v_old_json,
    jsonb_build_object('access_level', v_row.access_level, 'permissions', to_jsonb(v_row.permissions))
  );

  return jsonb_build_object(
    'user_id', v_row.user_id,
    'organization_id', v_row.organization_id,
    'access_level', v_row.access_level,
    'permissions', to_jsonb(v_row.permissions)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- app_settings + RPC set_app_setting (hanya Super Admin)
-- ---------------------------------------------------------------------------
create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  constraint app_settings_key_known check (key in ('low_stock_threshold_default'))
);
alter table public.app_settings enable row level security;
alter table public.app_settings force row level security;
create policy app_settings_select on public.app_settings
  for select to authenticated
  using (public.is_super_admin());
revoke all on public.app_settings from public, anon, authenticated;
grant select on public.app_settings to authenticated;

create function public.set_app_setting(p_key text, p_value jsonb)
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

revoke execute on function public.set_app_setting(text, jsonb), public.forbid_audit_change(),
  public.audit_organizations_update() from public, anon;
grant execute on function public.set_app_setting(text, jsonb) to authenticated;
