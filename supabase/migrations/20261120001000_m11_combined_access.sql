-- Akses mode Gabungan per akun (disetujui Super Admin).
-- Mode Gabungan hanya mengubah CAKUPAN TAMPILAN: data tetap dibatasi RLS ke organisasi tempat pengguna
-- menjadi anggota, dan setiap penjualan tetap memeriksa izin pos.sell per organisasi. Bagian keuangan
-- gabungan, laporan gabungan, dan pengaturan tetap khusus Super Admin.

alter table public.profiles
  add column can_view_combined boolean not null default false;

-- profiles hanya dapat dibaca klien (tanpa hak UPDATE): pengguna tidak dapat memberi dirinya akses gabungan.

create function public.can_use_combined()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.is_active and (p.role = 'super_admin' or p.can_view_combined)
      from public.profiles p
     where p.id = (select auth.uid())), false);
$$;

create function public.set_combined_access(p_user_id uuid, p_allowed boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.is_super_admin() then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if p_allowed is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'allowed';
  end if;

  select can_view_combined into v_old from public.profiles
   where id = p_user_id and role = 'admin' and is_active
   for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'PT404', detail = 'user';
  end if;

  if v_old is distinct from p_allowed then
    update public.profiles set can_view_combined = p_allowed where id = p_user_id;
    perform public.write_audit('user.combined_access', null, 'profile', p_user_id::text,
      jsonb_build_object('can_view_combined', v_old),
      jsonb_build_object('can_view_combined', p_allowed));
  end if;
  return jsonb_build_object('user_id', p_user_id, 'can_view_combined', p_allowed);
end;
$$;

-- get_my_context: profil kini membawa can_view_combined (untuk tampilan; backend tidak mempercayai klien).
create or replace function public.get_my_context()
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
      'full_name', v_profile.full_name, 'role', v_profile.role,
      'can_view_combined', v_profile.can_view_combined
    ),
    'memberships', v_memberships
  );
end;
$$;

-- dashboard_summary: mode Gabungan (p_organization_id null) kini juga untuk akun can_view_combined.
-- Fungsi ini SECURITY INVOKER sehingga RLS tetap membatasi baris ke organisasi tempat pengguna menjadi anggota;
-- bagian keuangan gabungan tetap hanya untuk Super Admin.
create or replace function public.dashboard_summary(p_organization_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_finance boolean;
  v_sales jsonb;
  v_daily jsonb;
  v_best jsonb;
  v_recent jsonb;
  v_expenses numeric;
  v_cash numeric;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if p_organization_id is null then
    if not public.can_use_combined() then
      raise exception 'FORBIDDEN' using errcode = 'PT403';
    end if;
    v_finance := public.is_super_admin();
  else
    if not public.can_view_org(p_organization_id) then
      raise exception 'NOT_FOUND' using errcode = 'PT404';
    end if;
    v_finance := public.can_see_finance(p_organization_id);
  end if;

  select jsonb_build_object(
           'total', coalesce(sum(t.total_amount) filter (where t.status = 'completed'), 0),
           'tx_count', count(*) filter (where t.status = 'completed'),
           'voided_count', count(*) filter (where t.status = 'voided'),
           'items_sold', coalesce((select sum(i.quantity) from public.transaction_items i
                                    where i.transaction_id in (select t2.id from public.transactions t2
                                       where t2.status = 'completed'
                                         and (p_organization_id is null or t2.organization_id = p_organization_id)
                                         and t2.created_at >= p_from and t2.created_at < p_to)), 0))
    into v_sales
    from public.transactions t
   where (p_organization_id is null or t.organization_id = p_organization_id)
     and t.created_at >= p_from and t.created_at < p_to;

  select coalesce(jsonb_agg(jsonb_build_object('day', d, 'total', total, 'count', n) order by d), '[]'::jsonb)
    into v_daily
    from (select (t.created_at at time zone 'Asia/Jakarta')::date as d, sum(t.total_amount) as total, count(*) as n
            from public.transactions t
           where t.status = 'completed'
             and (p_organization_id is null or t.organization_id = p_organization_id)
             and t.created_at >= p_from and t.created_at < p_to
           group by 1) x;

  select coalesce(jsonb_agg(jsonb_build_object('product_name', name, 'qty', qty, 'revenue', revenue)), '[]'::jsonb)
    into v_best
    from (select i.product_name as name, sum(i.quantity) as qty, sum(i.subtotal) as revenue
            from public.transaction_items i
            join public.transactions t on t.id = i.transaction_id
           where t.status = 'completed'
             and (p_organization_id is null or t.organization_id = p_organization_id)
             and t.created_at >= p_from and t.created_at < p_to
           group by i.product_name
           order by sum(i.quantity) desc, i.product_name limit 5) b;

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'receipt_no', receipt_no, 'total_amount', total_amount,
                                               'status', status, 'created_at', created_at) order by created_at desc), '[]'::jsonb)
    into v_recent
    from (select t.id, t.receipt_no, t.total_amount, t.status, t.created_at
            from public.transactions t
           where (p_organization_id is null or t.organization_id = p_organization_id)
           order by t.created_at desc limit 5) r;

  if v_finance then
    select coalesce(sum(case when ct.kind = 'expense' then ct.amount when ct.kind = 'expense_reversal' then -ct.amount else 0 end), 0)
      into v_expenses
      from public.cash_transactions ct
     where (p_organization_id is null or ct.organization_id = p_organization_id)
       and ct.created_at >= p_from and ct.created_at < p_to;
    select coalesce(sum(case when ct.direction = 'in' then ct.amount else -ct.amount end), 0)
      into v_cash
      from public.cash_transactions ct
     where (p_organization_id is null or ct.organization_id = p_organization_id);
  end if;

  return jsonb_build_object(
    'sales', v_sales, 'daily', v_daily, 'best_sellers', v_best, 'recent', v_recent,
    'finance_visible', v_finance,
    'expenses_net', case when v_finance then v_expenses end,
    'cash_balance', case when v_finance then v_cash end);
end;
$$;

revoke execute on function public.can_use_combined(), public.set_combined_access(uuid, boolean)
  from public, anon;
grant execute on function public.can_use_combined(), public.set_combined_access(uuid, boolean)
  to authenticated;
