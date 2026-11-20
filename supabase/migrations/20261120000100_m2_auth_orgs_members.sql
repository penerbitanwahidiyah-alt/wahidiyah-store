-- Milestone 2: autentikasi dan izin per organisasi (D-001, D-017).
-- Tabel: profiles, organizations, organization_members.
-- Fungsi bantu RLS: is_active_user, is_super_admin, org_level, can_view_org, has_perm.
-- RPC: set_member_access, get_my_context.

-- ---------------------------------------------------------------------------
-- Hak default: objek baru TIDAK memberi hak apa pun ke anon/authenticated.
-- Hak diberikan eksplisit per objek (DATABASE_SCHEMA 8.3).
-- ---------------------------------------------------------------------------
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Enum
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('super_admin', 'admin');
create type public.org_access as enum ('view', 'manage');

-- ---------------------------------------------------------------------------
-- Daftar izin (sumber kebenaran di database; cermin packages/shared/permissions.ts)
-- ---------------------------------------------------------------------------
create function public.all_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'pos.sell', 'pos.oversell', 'pos.void', 'product.manage', 'inventory.adjust',
    'finance.record', 'finance.view', 'report.view', 'cash.count'
  ]::text[];
$$;

-- Izin yang mengubah data; tidak boleh dimiliki akses "view".
create function public.write_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'pos.sell', 'pos.oversell', 'pos.void', 'product.manage', 'inventory.adjust',
    'finance.record', 'cash.count'
  ]::text[];
$$;

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tabel
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  email text not null,
  full_name text not null,
  role public.app_role not null default 'admin',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_full_name_not_blank check (length(trim(full_name)) > 0),
  constraint profiles_email_format check (position('@' in email) > 1)
);
create unique index profiles_email_lower_key on public.profiles (lower(email));
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  logo_path text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint organizations_code_upper check (code = upper(code) and length(code) between 2 and 12),
  constraint organizations_name_not_blank check (length(trim(name)) > 0)
);

create table public.organization_members (
  user_id uuid not null references public.profiles (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  access_level public.org_access not null,
  permissions text[] not null default '{}',
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (user_id, organization_id),
  constraint organization_members_permissions_valid
    check (permissions <@ array[
      'pos.sell', 'pos.oversell', 'pos.void', 'product.manage', 'inventory.adjust',
      'finance.record', 'finance.view', 'report.view', 'cash.count'
    ]::text[])
);
create index organization_members_org_idx on public.organization_members (organization_id);

-- Seed konfigurasi (bukan data palsu): dua organisasi sesuai brief. Nama dapat diubah Super Admin.
insert into public.organizations (code, name)
values ('BTWP', 'BTWP'), ('BUWP', 'BUWP')
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Fungsi bantu RLS (SECURITY DEFINER agar tidak rekursif terhadap RLS tabelnya sendiri)
-- ---------------------------------------------------------------------------
create function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active
  );
$$;

create function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active and p.role = 'super_admin'
  );
$$;

-- Tingkat akses pengguna pada organisasi: 'manage', 'view', atau null (tanpa akses). Super Admin = 'manage'.
create function public.org_level(org uuid)
returns public.org_access
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.is_super_admin() then 'manage'::public.org_access
    else (
      select m.access_level
      from public.organization_members m
      join public.profiles p on p.id = m.user_id
      where m.user_id = (select auth.uid())
        and m.organization_id = org
        and p.is_active
    )
  end;
$$;

create function public.can_view_org(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.org_level(org) is not null;
$$;

-- Izin fitur. Izin tulis mensyaratkan akses "manage" (pertahanan berlapis selain validasi set_member_access).
create function public.has_perm(org uuid, perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_super_admin()
    or exists (
      select 1
      from public.organization_members m
      join public.profiles p on p.id = m.user_id
      where m.user_id = (select auth.uid())
        and m.organization_id = org
        and p.is_active
        and perm = any (m.permissions)
        and (not (perm = any (public.write_permissions())) or m.access_level = 'manage')
    );
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.organizations enable row level security;
alter table public.organizations force row level security;
alter table public.organization_members enable row level security;
alter table public.organization_members force row level security;

create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.is_super_admin());

create policy organizations_select on public.organizations
  for select to authenticated
  using (public.can_view_org(id));

create policy organizations_update on public.organizations
  for update to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy organization_members_select on public.organization_members
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_super_admin());

-- ---------------------------------------------------------------------------
-- Hak akses tabel
-- ---------------------------------------------------------------------------
revoke all on public.profiles, public.organizations, public.organization_members
  from public, anon, authenticated;
grant select on public.profiles, public.organizations, public.organization_members to authenticated;
grant update (name, logo_path) on public.organizations to authenticated;

-- ---------------------------------------------------------------------------
-- RPC: set_member_access (hanya Super Admin) [AUTH-3, D-001]
-- ---------------------------------------------------------------------------
create function public.set_member_access(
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

  -- Akses null = cabut akses ke organisasi.
  if p_access_level is null then
    delete from public.organization_members
    where user_id = p_user_id and organization_id = p_organization_id;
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

  return jsonb_build_object(
    'user_id', v_row.user_id,
    'organization_id', v_row.organization_id,
    'access_level', v_row.access_level,
    'permissions', to_jsonb(v_row.permissions)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: get_my_context. Profil + organisasi yang dapat diakses (untuk guard UI).
-- Super Admin: seluruh organisasi aktif dengan akses manage dan semua izin.
-- ---------------------------------------------------------------------------
create function public.get_my_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles;
  v_memberships jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    return null;
  end if;
  if not v_profile.is_active then
    raise exception 'ACCOUNT_INACTIVE' using errcode = 'PT403';
  end if;

  if v_profile.role = 'super_admin' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'organization_id', o.id, 'code', o.code, 'name', o.name,
             'access_level', 'manage', 'permissions', to_jsonb(public.all_permissions())
           ) order by o.code), '[]'::jsonb)
      into v_memberships
      from public.organizations o
     where o.is_active;
  else
    select coalesce(jsonb_agg(jsonb_build_object(
             'organization_id', o.id, 'code', o.code, 'name', o.name,
             'access_level', m.access_level, 'permissions', to_jsonb(m.permissions)
           ) order by o.code), '[]'::jsonb)
      into v_memberships
      from public.organization_members m
      join public.organizations o on o.id = m.organization_id
     where m.user_id = v_uid and o.is_active;
  end if;

  return jsonb_build_object(
    'profile', jsonb_build_object(
      'id', v_profile.id, 'email', v_profile.email,
      'full_name', v_profile.full_name, 'role', v_profile.role
    ),
    'memberships', v_memberships
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Hak eksekusi fungsi: hanya authenticated (RLS memanggil fungsi bantu sebagai pemanggil).
-- ---------------------------------------------------------------------------
revoke execute on function
  public.is_active_user(), public.is_super_admin(), public.org_level(uuid),
  public.can_view_org(uuid), public.has_perm(uuid, text),
  public.set_member_access(uuid, uuid, text, text[]), public.get_my_context(),
  public.all_permissions(), public.write_permissions(), public.set_updated_at()
  from public, anon;
grant execute on function
  public.is_active_user(), public.is_super_admin(), public.org_level(uuid),
  public.can_view_org(uuid), public.has_perm(uuid, text),
  public.set_member_access(uuid, uuid, text, text[]), public.get_my_context(),
  public.all_permissions(), public.write_permissions()
  to authenticated;
