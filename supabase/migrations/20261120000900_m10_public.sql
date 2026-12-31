-- Milestone 10: data publik untuk aplikasi mobile tanpa login (PUB-1..PUB-9, D-003, A-5, A-8).
-- anon TIDAK punya hak tabel apa pun; hanya EXECUTE pada fungsi public_* yang mengembalikan ANGKA AGREGAT,
-- patuh pada visibility_settings, dengan batas hasil tetap dan statement_timeout rendah.

create table public.visibility_settings (
  key text primary key,
  is_public boolean not null,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  constraint visibility_settings_key_known check (key in
    ('sales_summary', 'sales_chart', 'best_sellers', 'org_summary', 'stock_info', 'finance_summary'))
);
insert into public.visibility_settings (key, is_public) values
  ('sales_summary', true), ('sales_chart', true), ('best_sellers', true),
  ('org_summary', true), ('stock_info', true), ('finance_summary', true)
on conflict (key) do nothing;

alter table public.visibility_settings enable row level security;
alter table public.visibility_settings force row level security;
create policy visibility_settings_select on public.visibility_settings
  for select to authenticated using (public.is_super_admin());
revoke all on public.visibility_settings from public, anon, authenticated;
grant select on public.visibility_settings to authenticated;

create function public.set_visibility(p_key text, p_is_public boolean)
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
  if p_is_public is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'is_public';
  end if;
  select is_public into v_old from public.visibility_settings where key = p_key;
  if not found then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'key';
  end if;
  update public.visibility_settings
     set is_public = p_is_public, updated_by = (select auth.uid()), updated_at = now()
   where key = p_key;
  perform public.write_audit('visibility.update', null, 'visibility_setting', p_key,
    jsonb_build_object('is_public', v_old), jsonb_build_object('is_public', p_is_public));
  return jsonb_build_object('key', p_key, 'is_public', p_is_public);
end;
$$;

-- ---------------------------------------------------------------------------
-- Pembantu internal (tidak dapat dipanggil klien)
-- ---------------------------------------------------------------------------
create function public._public_enabled(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select v.is_public from public.visibility_settings v where v.key = p_key), false);
$$;

-- Kode organisasi publik: null = gabungan; kode tidak dikenal = VALIDATION_ERROR (tanpa membocorkan apa pun).
create function public._public_org(p_code text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_code is null then
    return null;
  end if;
  select o.id into v_id from public.organizations o where o.code = upper(p_code) and o.is_active;
  if v_id is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'org_code';
  end if;
  return v_id;
end;
$$;

-- Rentang tetap: today, 7d, all (tidak ada rentang bebas dari klien publik).
create function public._public_from(p_range text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_today_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Jakarta')) at time zone 'Asia/Jakarta';
begin
  return case p_range
    when 'today' then v_today_start
    when '7d' then v_today_start - interval '6 days'
    when 'all' then '2000-01-01'::timestamptz
    else null end;
end;
$$;

create function public._public_range_or_fail(p_range text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v timestamptz := public._public_from(p_range);
begin
  if v is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'range';
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Fungsi publik (hanya agregat)
-- ---------------------------------------------------------------------------
create function public.public_overview(p_range text default 'today')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '3s'
as $$
declare
  v_from timestamptz := public._public_range_or_fail(p_range);
  v_orgs jsonb;
  v_comb jsonb;
  v_fin boolean := public._public_enabled('finance_summary');
begin
  if not public._public_enabled('org_summary') then
    return jsonb_build_object('available', false);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'code', o.code, 'name', o.name,
      'total_sales', coalesce(s.total, 0), 'tx_count', coalesce(s.n, 0), 'items_sold', coalesce(s.items, 0),
      'session_status', case when v_fin then
         case when exists (select 1 from public.cash_sessions cs where cs.organization_id = o.id and cs.status = 'open')
              then 'open' else 'closed' end end) order by o.code), '[]'::jsonb)
    into v_orgs
    from public.organizations o
    left join (select t.organization_id, sum(t.total_amount) total, count(*) n,
                      sum((select coalesce(sum(i.quantity), 0) from public.transaction_items i where i.transaction_id = t.id)) items
                 from public.transactions t
                where t.status = 'completed' and t.created_at >= v_from group by 1) s on s.organization_id = o.id
   where o.is_active;
  select jsonb_build_object('total_sales', coalesce(sum((x ->> 'total_sales')::numeric), 0),
                            'tx_count', coalesce(sum((x ->> 'tx_count')::bigint), 0),
                            'items_sold', coalesce(sum((x ->> 'items_sold')::numeric), 0))
    into v_comb from jsonb_array_elements(v_orgs) x;
  return jsonb_build_object('available', true, 'updated_at', now(), 'orgs', v_orgs, 'combined', v_comb);
end;
$$;

create function public.public_sales_summary(p_org_code text default null, p_range text default 'today')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '3s'
as $$
declare
  v_org uuid := public._public_org(p_org_code);
  v_from timestamptz := public._public_range_or_fail(p_range);
  r record;
begin
  if not public._public_enabled('sales_summary') then
    return jsonb_build_object('available', false);
  end if;
  select coalesce(sum(t.total_amount), 0) total, count(*) n,
         coalesce(sum((select coalesce(sum(i.quantity), 0) from public.transaction_items i where i.transaction_id = t.id)), 0) items
    into r
    from public.transactions t
   where t.status = 'completed' and t.created_at >= v_from and (v_org is null or t.organization_id = v_org);
  return jsonb_build_object('available', true, 'updated_at', now(), 'total_sales', r.total, 'tx_count', r.n,
                            'items_sold', r.items, 'avg_per_tx', case when r.n > 0 then round(r.total / r.n, 2) else 0 end);
end;
$$;

create function public.public_sales_chart(p_org_code text default null, p_range text default 'today')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '3s'
as $$
declare
  v_org uuid := public._public_org(p_org_code);
  v_from timestamptz := public._public_range_or_fail(p_range);
  v_points jsonb;
begin
  if not public._public_enabled('sales_chart') then
    return jsonb_build_object('available', false);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('t', bucket, 'total', total) order by bucket), '[]'::jsonb) into v_points
    from (select case when p_range = 'today'
                      then to_char(t.created_at at time zone 'Asia/Jakarta', 'HH24":00"')
                      else to_char(t.created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD') end bucket,
                 sum(t.total_amount) total
            from public.transactions t
           where t.status = 'completed' and t.created_at >= v_from and (v_org is null or t.organization_id = v_org)
           group by 1 limit 400) x;
  return jsonb_build_object('available', true, 'updated_at', now(),
                            'granularity', case when p_range = 'today' then 'hour' else 'day' end, 'points', v_points);
end;
$$;

create function public.public_best_sellers(p_org_code text default null, p_range text default 'today')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '3s'
as $$
declare
  v_org uuid := public._public_org(p_org_code);
  v_from timestamptz := public._public_range_or_fail(p_range);
  v_items jsonb;
begin
  if not public._public_enabled('best_sellers') then
    return jsonb_build_object('available', false);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('rank', rn, 'product_name', name, 'qty_sold', qty) order by rn), '[]'::jsonb) into v_items
    from (select row_number() over (order by sum(i.quantity) desc, i.product_name) rn, i.product_name name, sum(i.quantity) qty
            from public.transaction_items i join public.transactions t on t.id = i.transaction_id
           where t.status = 'completed' and t.created_at >= v_from and (v_org is null or t.organization_id = v_org)
           group by i.product_name order by sum(i.quantity) desc, i.product_name limit 10) x;
  return jsonb_build_object('available', true, 'updated_at', now(), 'items', v_items);
end;
$$;

-- Status stok tanpa angka (stok negatif ditampilkan sebagai Habis) [A-5].
create function public.public_stock_status(p_org_code text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '3s'
as $$
declare
  v_org uuid := public._public_org(p_org_code);
  v_items jsonb;
begin
  if not public._public_enabled('stock_info') then
    return jsonb_build_object('available', false);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('product_id', p.id,'product_name', name, 'category', cat, 'status', status) order by name), '[]'::jsonb) into v_items
    from (select p.name, c.name cat,
                 case when p.stock_qty <= 0 then 'out'
                      when coalesce(p.low_stock_threshold, public.stock_threshold_default()) is not null
                           and p.stock_qty <= coalesce(p.low_stock_threshold, public.stock_threshold_default()) then 'low'
                      else 'available' end status
            from public.products p left join public.categories c on c.id = p.category_id
           where p.is_active and (v_org is null or p.organization_id = v_org) order by p.name limit 200) x;
  return jsonb_build_object('available', true, 'updated_at', now(), 'items', v_items);
end;
$$;

-- Ringkasan keuangan: hanya tiga angka agregat; tanpa rincian pengeluaran, nota, atau penginput.
create function public.public_finance_summary(p_org_code text default null, p_range text default 'today')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '3s'
as $$
declare
  v_org uuid := public._public_org(p_org_code);
  v_from timestamptz := public._public_range_or_fail(p_range);
  v_sales numeric; v_exp numeric; v_cash numeric;
begin
  if not public._public_enabled('finance_summary') then
    return jsonb_build_object('available', false);
  end if;
  select coalesce(sum(t.total_amount), 0) into v_sales from public.transactions t
   where t.status = 'completed' and t.created_at >= v_from and (v_org is null or t.organization_id = v_org);
  select coalesce(sum(case ct.kind when 'expense' then ct.amount when 'expense_reversal' then -ct.amount else 0 end), 0) into v_exp
    from public.cash_transactions ct
   where ct.created_at >= v_from and (v_org is null or ct.organization_id = v_org);
  select coalesce(sum(case when ct.direction = 'in' then ct.amount else -ct.amount end), 0) into v_cash
    from public.cash_transactions ct where (v_org is null or ct.organization_id = v_org);
  return jsonb_build_object('available', true, 'updated_at', now(),
                            'sales_total', v_sales, 'expense_total', v_exp, 'cash_balance', v_cash);
end;
$$;

create function public.public_info()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'app', 'Wahidiyah Store',
    'orgs', coalesce((select jsonb_agg(jsonb_build_object('code', o.code, 'name', o.name) order by o.code)
                       from public.organizations o where o.is_active), '[]'::jsonb),
    'policy', 'Aplikasi ini hanya menampilkan ringkasan angka agregat. Tidak ada data pribadi, rincian transaksi, nota, atau nama petugas yang ditampilkan.');
$$;

revoke execute on function
  public.set_visibility(text, boolean), public._public_enabled(text), public._public_org(text),
  public._public_from(text), public._public_range_or_fail(text),
  public.public_overview(text), public.public_sales_summary(text, text), public.public_sales_chart(text, text),
  public.public_best_sellers(text, text), public.public_stock_status(text), public.public_finance_summary(text, text),
  public.public_info()
  from public, anon, authenticated;
grant execute on function public.set_visibility(text, boolean) to authenticated;
grant execute on function
  public.public_overview(text), public.public_sales_summary(text, text), public.public_sales_chart(text, text),
  public.public_best_sellers(text, text), public.public_stock_status(text), public.public_finance_summary(text, text),
  public.public_info()
  to anon, authenticated;
