-- Milestone 14: Sesi Penjualan.
--  * sales_sessions: satu sesi kas memiliki banyak sesi penjualan; maksimal satu yang terbuka per organisasi.
--  * transactions.sales_session_id: wajib untuk transaksi baru; transaksi lama tetap NULL (tidak diisi surut).
--  * create_sale menerima p_sales_session_id dan tidak pernah memindahkan penjualan ke sesi lain.
--  * Sesi kas tidak dapat ditutup selama sesi penjualannya masih terbuka.
-- Buka dan tutup sesi penjualan: hanya Super Admin (sama dengan sesi kas, D-009).
-- Aditif: tidak ada data lama yang diubah atau dihapus.

create type public.sales_session_status as enum ('open', 'closed');

create table public.sales_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  cash_session_id uuid not null,
  status public.sales_session_status not null default 'open',
  opened_by uuid not null references public.profiles (id),
  opened_at timestamptz not null default now(),
  closed_by uuid references public.profiles (id),
  closed_at timestamptz,
  constraint sales_sessions_id_cash_org_key unique (id, cash_session_id, organization_id),
  -- Sesi kas induk wajib milik organisasi yang sama.
  constraint sales_sessions_cash_session_org_fk
    foreign key (cash_session_id, organization_id) references public.cash_sessions (id, organization_id),
  constraint sales_sessions_lifecycle check (
    (status = 'open' and closed_by is null and closed_at is null)
    or (status = 'closed' and closed_by is not null and closed_at is not null)
  )
);
create unique index sales_sessions_one_open_key on public.sales_sessions (organization_id) where status = 'open';
create index sales_sessions_org_opened_idx on public.sales_sessions (organization_id, opened_at desc);
create index sales_sessions_cash_session_idx on public.sales_sessions (cash_session_id);

-- Baru hanya boleh berstatus terbuka di bawah sesi kas terbuka; satu-satunya perubahan: open -> closed.
create function public.guard_sales_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform 1 from public.cash_sessions c
     where c.id = new.cash_session_id and c.organization_id = new.organization_id and c.status = 'open'
       for share;
    if not found then
      raise exception 'SESSION_CLOSED' using errcode = 'PT409';
    end if;
    if new.status <> 'open' then
      raise exception 'LEDGER_IMMUTABLE' using errcode = 'PT403';
    end if;
    return new;
  end if;
  if old.status <> 'open' or new.status <> 'closed'
     or (to_jsonb(new) - 'status' - 'closed_by' - 'closed_at')
        is distinct from (to_jsonb(old) - 'status' - 'closed_by' - 'closed_at') then
    raise exception 'LEDGER_IMMUTABLE' using errcode = 'PT403';
  end if;
  return new;
end;
$$;
create trigger sales_sessions_guard
  before insert or update on public.sales_sessions
  for each row execute function public.guard_sales_session();
create trigger sales_sessions_no_delete
  before delete on public.sales_sessions
  for each row execute function public.forbid_ledger_change();
create trigger sales_sessions_no_truncate
  before truncate on public.sales_sessions
  for each statement execute function public.forbid_ledger_change();

-- Sesi kas tidak boleh ditutup selama sesi penjualannya terbuka. Pembuka sesi penjualan menahan FOR SHARE
-- pada sesi kas, sehingga keduanya tidak dapat saling mendahului.
create function public.guard_cash_close_sales()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.sales_sessions s
              where s.cash_session_id = new.id and s.status = 'open') then
    raise exception 'SALES_SESSION_OPEN' using errcode = 'PT409';
  end if;
  return new;
end;
$$;
create trigger cash_sessions_require_sales_closed
  before update on public.cash_sessions
  for each row when (new.status = 'closed')
  execute function public.guard_cash_close_sales();

-- ---------------------------------------------------------------------------
-- transactions
-- ---------------------------------------------------------------------------
alter table public.transactions add column sales_session_id uuid;
-- Organisasi dan sesi kas transaksi harus sama dengan milik sesi penjualannya.
alter table public.transactions
  add constraint transactions_sales_session_fk
    foreign key (sales_session_id, cash_session_id, organization_id)
    references public.sales_sessions (id, cash_session_id, organization_id);
create index transactions_sales_session_idx on public.transactions (sales_session_id);

-- Berlaku untuk semua jalur insert. Baris lama (NULL) tidak disentuh dan tetap dapat dibatalkan.
create function public.require_open_sales_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sales_session_id is null then
    raise exception 'SALES_SESSION_REQUIRED' using errcode = 'PT409';
  end if;
  perform 1 from public.sales_sessions s
   where s.id = new.sales_session_id and s.status = 'open' for share;
  if not found then
    raise exception 'SALES_SESSION_CLOSED' using errcode = 'PT409';
  end if;
  return new;
end;
$$;
create trigger transactions_require_sales_session
  before insert on public.transactions
  for each row execute function public.require_open_sales_session();

-- ---------------------------------------------------------------------------
-- RLS dan view: riwayat sesi untuk yang boleh melihat sesi kas, ditambah pemegang report.view.
-- ---------------------------------------------------------------------------
alter table public.sales_sessions enable row level security;
alter table public.sales_sessions force row level security;
create policy sales_sessions_select on public.sales_sessions
  for select to authenticated
  using (public.can_see_finance(organization_id)
         or public.has_perm(organization_id, 'cash.count')
         or public.has_perm(organization_id, 'report.view'));
revoke all on public.sales_sessions from public, anon, authenticated;
grant select on public.sales_sessions to authenticated;

create view public.v_sales_sessions with (security_invoker = true) as
select s.id, s.organization_id, s.cash_session_id, s.status,
       s.opened_at, public.display_name(s.opened_by) as opened_by_name,
       s.closed_at, public.display_name(s.closed_by) as closed_by_name
from public.sales_sessions s;
revoke all on public.v_sales_sessions from public, anon, authenticated;
grant select on public.v_sales_sessions to authenticated;

-- ---------------------------------------------------------------------------
-- RPC buka dan tutup (hanya Super Admin)
-- ---------------------------------------------------------------------------
create function public.open_sales_session(p_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cash uuid;
  v_row public.sales_sessions;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.is_super_admin() then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_organization_id and o.is_active) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;

  select id into v_cash from public.cash_sessions
   where organization_id = p_organization_id and status = 'open' for share;
  if v_cash is null then
    raise exception 'SESSION_CLOSED' using errcode = 'PT409';
  end if;

  begin
    insert into public.sales_sessions (organization_id, cash_session_id, opened_by)
    values (p_organization_id, v_cash, v_uid)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'SALES_SESSION_ALREADY_OPEN' using errcode = 'PT409';
  end;

  perform public.write_audit('sales_session.open', p_organization_id, 'sales_session', v_row.id::text, null,
    jsonb_build_object('cash_session_id', v_cash));

  return jsonb_build_object('session_id', v_row.id, 'organization_id', v_row.organization_id,
                            'cash_session_id', v_row.cash_session_id, 'opened_at', v_row.opened_at);
end;
$$;

create function public.close_sales_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.sales_sessions;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.is_super_admin() then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  -- FOR UPDATE menunggu penjualan yang sedang berjalan (mereka menahan FOR SHARE).
  select * into v_row from public.sales_sessions where id = p_session_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if v_row.status <> 'open' then
    raise exception 'SALES_SESSION_CLOSED' using errcode = 'PT409', detail = 'already_closed';
  end if;

  update public.sales_sessions set status = 'closed', closed_by = v_uid, closed_at = now()
   where id = p_session_id
  returning * into v_row;

  perform public.write_audit('sales_session.close', v_row.organization_id, 'sales_session', v_row.id::text,
    jsonb_build_object('status', 'open'), jsonb_build_object('status', 'closed'));

  return jsonb_build_object('session_id', v_row.id, 'cash_session_id', v_row.cash_session_id,
                            'closed_at', v_row.closed_at);
end;
$$;

-- Status untuk semua anggota organisasi. Kunci lama tetap; kunci sales_* ditambahkan.
create or replace function public.current_session_status(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions;
  v_sales public.sales_sessions;
  v_result jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.can_view_org(p_organization_id) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  select * into v_session from public.cash_sessions
   where organization_id = p_organization_id and status = 'open';
  if not found then
    v_result := jsonb_build_object('status', 'closed', 'session_id', null, 'opened_at', null);
  else
    v_result := jsonb_build_object('status', 'open', 'session_id', v_session.id, 'opened_at', v_session.opened_at);
  end if;
  select * into v_sales from public.sales_sessions
   where organization_id = p_organization_id and status = 'open';
  return v_result || jsonb_build_object(
    'sales_status', case when v_sales.id is null then 'closed' else 'open' end,
    'sales_session_id', v_sales.id,
    'sales_opened_at', v_sales.opened_at);
end;
$$;

-- ---------------------------------------------------------------------------
-- Laporan per sesi penjualan (izin report.view, sama dengan laporan penjualan).
-- Penjualan bersih = total transaksi 'completed'. Retur parsial belum ada di model data; pembatalan = void.
-- ---------------------------------------------------------------------------
create function public.report_sales_session(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_s public.sales_sessions;
  v_session jsonb;
  v_summary jsonb;
  v_txns jsonb;
  v_cashiers jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  select * into v_s from public.sales_sessions where id = p_session_id;
  if not found or not public.can_view_org(v_s.organization_id) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  perform public._report_scope(v_s.organization_id, false);

  select jsonb_build_object(
    'id', v_s.id, 'organization_id', o.id, 'organization_code', o.code, 'organization_name', o.name,
    'cash_session_id', v_s.cash_session_id, 'cash_session_opened_at', c.opened_at,
    'status', v_s.status, 'opened_at', v_s.opened_at, 'closed_at', v_s.closed_at,
    'opened_by_name', (select p.full_name from public.profiles p where p.id = v_s.opened_by),
    'closed_by_name', (select p.full_name from public.profiles p where p.id = v_s.closed_by),
    'duration_seconds', floor(extract(epoch from coalesce(v_s.closed_at, now()) - v_s.opened_at))::bigint)
  into v_session
  from public.organizations o, public.cash_sessions c
  where o.id = v_s.organization_id and c.id = v_s.cash_session_id;

  select jsonb_build_object(
    'net_sales', coalesce(sum(t.total_amount) filter (where t.status = 'completed'), 0),
    'tx_count', count(*) filter (where t.status = 'completed'),
    'items_sold', coalesce((select sum(i.quantity) from public.v_sale_lines i
                              join public.transactions t2 on t2.id = i.transaction_id
                             where t2.sales_session_id = p_session_id and t2.status = 'completed'), 0),
    'voided_count', count(*) filter (where t.status = 'voided'),
    'voided_total', coalesce(sum(t.total_amount) filter (where t.status = 'voided'), 0))
  into v_summary
  from public.transactions t where t.sales_session_id = p_session_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'receipt_no', t.receipt_no, 'created_at', t.created_at, 'cashier_name', p.full_name,
      'status', t.status, 'total_amount', t.total_amount) order by t.created_at, t.receipt_no), '[]'::jsonb)
    into v_txns
    from public.transactions t join public.profiles p on p.id = t.created_by
   where t.sales_session_id = p_session_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'cashier_id', x.created_by, 'cashier_name', x.full_name, 'tx_count', x.n, 'total', x.total)
      order by x.total desc, x.full_name), '[]'::jsonb)
    into v_cashiers
    from (select t.created_by, p.full_name,
                 count(*) filter (where t.status = 'completed') n,
                 coalesce(sum(t.total_amount) filter (where t.status = 'completed'), 0) total
            from public.transactions t join public.profiles p on p.id = t.created_by
           where t.sales_session_id = p_session_id
           group by t.created_by, p.full_name) x;

  return jsonb_build_object('session', v_session, 'summary', v_summary,
                            'transactions', v_txns, 'cashiers', v_cashiers);
end;
$$;

-- ---------------------------------------------------------------------------
-- Payload struk, view transaksi, dan create_sale (turunan M13 + sesi penjualan)
-- ---------------------------------------------------------------------------
create or replace function public._sale_payload(p_transaction_id uuid, p_replayed boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'transaction_id', t.id,
    'cash_session_id', t.cash_session_id,
    'sales_session_id', t.sales_session_id,
    'receipt_no', t.receipt_no,
    'status', t.status,
    'total_amount', t.total_amount,
    'amount_received', t.amount_received,
    'change_amount', t.change_amount,
    'has_oversell', t.has_oversell,
    'created_at', t.created_at,
    'client_created_at', coalesce(t.client_created_at, t.created_at),
    'synced_at', coalesce(t.synced_at, t.created_at),
    'created_by_name', (select p.full_name from public.profiles p where p.id = t.created_by),
    'replayed', p_replayed,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'product_name', i.product_name,
                                          'unit_price', i.unit_price, 'quantity', i.quantity,
                                          'subtotal', i.subtotal) order by i.product_name)
        from public.transaction_items i where i.transaction_id = t.id), '[]'::jsonb),
    'bundles', coalesce((
      select jsonb_agg(jsonb_build_object(
          'bundle_id', b.bundle_id, 'bundle_name', b.bundle_name, 'unit_price', b.unit_price,
          'quantity', b.quantity, 'subtotal', b.subtotal,
          'components', (
            select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'product_name', c.product_name,
                                                'quantity_per_bundle', c.quantity_per_bundle,
                                                'total_quantity', c.total_quantity) order by c.product_name)
              from public.transaction_bundle_components c where c.transaction_bundle_item_id = b.id)
        ) order by b.bundle_name)
        from public.transaction_bundle_items b where b.transaction_id = t.id), '[]'::jsonb)
  )
  from public.transactions t where t.id = p_transaction_id;
$$;

create or replace view public.v_transactions with (security_invoker = true) as
select
    t.id, t.organization_id, t.cash_session_id, t.receipt_no, t.status, t.total_amount,
    t.amount_received, t.change_amount, t.has_oversell, t.oversell_reason,
    t.created_by, public.display_name(t.created_by) as created_by_name, t.created_at,
    t.voided_by, public.display_name(t.voided_by) as voided_by_name,
    t.voided_at, t.void_reason,
    coalesce((select sum(i.quantity) from public.v_sale_lines i where i.transaction_id = t.id), 0)::integer as item_count,
    coalesce(t.client_created_at, t.created_at) as client_created_at,
    coalesce(t.synced_at, t.created_at) as synced_at,
    t.device_id,
    t.sales_session_id
from public.transactions t;

-- Tanda tangan lama dihapus agar PostgREST tidak ambigu.
drop function public.create_sale(uuid, uuid, jsonb, numeric, text, timestamptz, text, boolean);
create function public.create_sale(
  p_organization_id uuid,
  p_idempotency_key uuid,
  p_items jsonb,
  p_amount_received numeric,
  p_oversell_reason text default null,
  p_client_created_at timestamptz default null,
  p_device_id text default null,
  p_validate_prices boolean default false,
  p_sales_session_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org public.organizations;
  v_existing public.transactions;
  v_session uuid;
  v_sales_status public.sales_session_status;
  v_sales_cash uuid;
  v_item jsonb;
  v_pids uuid[] := '{}';
  v_qtys integer[] := '{}';
  v_expected_prices numeric[] := '{}';
  v_pid uuid;
  v_qty integer;
  v_exp_price numeric;
  v_idx integer;
  v_product public.products;
  v_prices numeric[] := '{}';
  v_names text[] := '{}';
  v_total numeric := 0;
  v_oversell boolean := false;
  v_reason text := nullif(btrim(coalesce(p_oversell_reason, '')), '');
  v_change numeric;
  v_receipt_no integer;
  v_txn uuid;
  v_sales_fund uuid;
  v_ct uuid;
  v_new_stock bigint;
  v_device_id text := nullif(btrim(coalesce(p_device_id, '')), '');
  v_client_ts timestamptz := coalesce(p_client_created_at, now());
  v_synced_ts timestamptz := now();
  v_inactive_ids uuid[];
  v_price_mismatches jsonb := '[]'::jsonb;
  v_shortfalls jsonb := '[]'::jsonb;
  -- Paket
  v_bids uuid[] := '{}';
  v_bqtys integer[] := '{}';
  v_bexpected_prices numeric[] := '{}';
  v_bexpected_comps jsonb := '{}'::jsonb;
  v_bid uuid;
  v_bundle public.bundles;
  v_comps jsonb;
  v_expected jsonb;
  v_snapshot jsonb := '{}'::jsonb;
  v_comp record;
  v_need_ids uuid[] := '{}';
  v_need_qtys integer[] := '{}';
  v_item_ids uuid[];
  v_changed jsonb := '[]'::jsonb;
  v_unavailable uuid[] := '{}';
  v_bitem uuid;
  i integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  select * into v_org from public.organizations where id = p_organization_id;
  if not found or not public.can_view_org(p_organization_id) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if not public.has_perm(p_organization_id, 'pos.sell') then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if p_idempotency_key is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'idempotency_key';
  end if;
  if v_device_id is not null and length(v_device_id) > 128 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'device_id';
  end if;
  if p_client_created_at is not null and p_client_created_at > now() + interval '10 minutes' then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'client_created_at';
  end if;

  -- Serialkan permintaan dengan kunci yang sama: yang kedua menunggu lalu menerima hasil yang sama.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':' || p_idempotency_key::text, 0));
  select * into v_existing from public.transactions
   where organization_id = p_organization_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.created_by <> v_uid then
      raise exception 'CONFLICT' using errcode = 'PT409', detail = 'idempotency_key';
    end if;
    return public._sale_payload(v_existing.id, true);
  end if;

  -- Sesi kas harus terbuka (dikunci FOR SHARE: penutupan kas menunggu penjualan yang sedang berjalan).
  select id into v_session from public.cash_sessions
   where organization_id = p_organization_id and status = 'open' for share;
  if v_session is null then
    raise exception 'SESSION_CLOSED' using errcode = 'PT409';
  end if;

  -- Sesi penjualan: identitasnya ditentukan pemanggil (dicatat saat penjualan dibuat, termasuk offline).
  -- Server TIDAK pernah memilihkan sesi lain. Urutan kunci: sesi kas dulu, baru sesi penjualan.
  if p_sales_session_id is null then
    if not exists (select 1 from public.sales_sessions s
                    where s.organization_id = p_organization_id and s.status = 'open') then
      raise exception 'SALES_SESSION_CLOSED' using errcode = 'PT409';
    end if;
    raise exception 'SALES_SESSION_REQUIRED' using errcode = 'PT409';
  end if;
  -- FOR SHARE: penutupan sesi penjualan menunggu penjualan ini, dan sebaliknya.
  select s.status, s.cash_session_id into v_sales_status, v_sales_cash
    from public.sales_sessions s
   where s.id = p_sales_session_id and s.organization_id = p_organization_id for share;
  if not found then
    raise exception 'SALES_SESSION_REQUIRED' using errcode = 'PT409', detail = 'unknown_session';
  end if;
  if v_sales_status <> 'open' or v_sales_cash <> v_session then
    raise exception 'SALES_SESSION_CLOSED' using errcode = 'PT409', detail = 'original_session';
  end if;

  -- Parsing item: 1..100 baris, produk digabung, kuantitas 1..9999.
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 100 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
    end if;
    if v_item ? 'bundle_id' then
      begin
        v_bid := (v_item ->> 'bundle_id')::uuid;
        v_qty := (v_item ->> 'quantity')::integer;
        v_exp_price := (v_item ->> 'expected_unit_price')::numeric;
        -- Komposisi snapshot klien dinormalkan menjadi {product_id: quantity}.
        v_expected := null;
        if jsonb_typeof(v_item -> 'expected_components') = 'array' then
          select jsonb_object_agg((e ->> 'product_id')::uuid, (e ->> 'quantity')::integer)
            into v_expected from jsonb_array_elements(v_item -> 'expected_components') e;
          v_expected := coalesce(v_expected, '{}'::jsonb);
        end if;
      exception when others then
        raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
      end;
      if v_item ? 'product_id' or v_bid is null or v_qty is null or v_qty < 1 or v_qty > 9999
         or v_exp_price < 0 then
        raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
      end if;
      v_idx := array_position(v_bids, v_bid);
      if v_idx is null then
        v_bids := v_bids || v_bid;
        v_bqtys := v_bqtys || v_qty;
        v_bexpected_prices := v_bexpected_prices || v_exp_price;
        if v_expected is not null then
          v_bexpected_comps := v_bexpected_comps || jsonb_build_object(v_bid::text, v_expected);
        end if;
      else
        v_bqtys[v_idx] := v_bqtys[v_idx] + v_qty;
        if v_bqtys[v_idx] > 9999 then
          raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
        end if;
      end if;
      continue;
    end if;
    begin
      v_pid := (v_item ->> 'product_id')::uuid;
      v_qty := (v_item ->> 'quantity')::integer;
      v_exp_price := case
        when v_item ? 'expected_unit_price' and (v_item ->> 'expected_unit_price') is not null
        then (v_item ->> 'expected_unit_price')::numeric
        else null
      end;
    exception when others then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
    end;
    if v_pid is null or v_qty is null or v_qty < 1 or v_qty > 9999 then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
    end if;
    if v_exp_price is not null and v_exp_price < 0 then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
    end if;
    v_idx := array_position(v_pids, v_pid);
    if v_idx is null then
      v_pids := v_pids || v_pid;
      v_qtys := v_qtys || v_qty;
      v_expected_prices := v_expected_prices || v_exp_price;
    else
      v_qtys[v_idx] := v_qtys[v_idx] + v_qty;
      if v_qtys[v_idx] > 9999 then
        raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
      end if;
    end if;
  end loop;

  -- Urutan kunci: paket (FOR SHARE, urut id) lalu produk (FOR UPDATE, urut id). Komposisi tidak dapat
  -- berubah selama penjualan karena save_bundle mengunci paket FOR UPDATE.
  if array_length(v_bids, 1) is not null then
    perform 1 from public.bundles where id = any (v_bids) order by id for share;

    select coalesce(array_agg(req), '{}') into v_unavailable
      from unnest(v_bids) as req
     where not exists (select 1 from public.bundles b
                        where b.id = req and b.organization_id = p_organization_id and b.is_active);
    if array_length(v_unavailable, 1) is not null then
      raise exception 'BUNDLE_INACTIVE' using errcode = 'PT409',
        detail = jsonb_build_object('inactive_bundle_ids', to_jsonb(v_unavailable))::text;
    end if;
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_item_ids
    from (select unnest(v_pids) as x
          union all
          select bc.product_id from public.bundle_components bc where bc.bundle_id = any (v_bids)) u;
  perform 1 from public.products where id = any (v_item_ids) order by id for update;

  select coalesce(array_agg(req_pid), '{}')
    into v_inactive_ids
    from unnest(v_item_ids) as req_pid
   where not exists (
     select 1 from public.products p
      where p.id = req_pid and p.organization_id = p_organization_id and p.is_active
   );
  if array_length(v_inactive_ids, 1) is not null then
    raise exception 'PRODUCT_INACTIVE'
      using errcode = 'PT409',
            detail = jsonb_build_object('inactive_product_ids', to_jsonb(v_inactive_ids))::text;
  end if;

  -- Harga dan komposisi paket SELALU dari database; snapshot klien hanya dipakai untuk mendeteksi konflik.
  for i in 1 .. coalesce(array_length(v_bids, 1), 0) loop
    select * into v_bundle from public.bundles where id = v_bids[i];
    select jsonb_object_agg(bc.product_id, bc.quantity) into v_comps
      from public.bundle_components bc where bc.bundle_id = v_bids[i];
    if v_comps is null or (select count(*) from jsonb_object_keys(v_comps)) < 2 then
      raise exception 'BUNDLE_INACTIVE' using errcode = 'PT409',
        detail = jsonb_build_object('inactive_bundle_ids', jsonb_build_array(v_bids[i]))::text;
    end if;
    v_expected := v_bexpected_comps -> v_bids[i]::text;
    if v_expected is not null and v_expected <> v_comps then
      v_changed := v_changed || jsonb_build_object('bundle_id', v_bundle.id, 'bundle_name', v_bundle.name);
    end if;
    if coalesce(p_validate_prices, false)
       and v_bexpected_prices[i] is not null
       and v_bexpected_prices[i] <> v_bundle.price then
      v_price_mismatches := v_price_mismatches || jsonb_build_object(
        'product_id', v_bundle.id,
        'bundle_id', v_bundle.id,
        'product_name', v_bundle.name,
        'expected_price', to_char(v_bexpected_prices[i], 'FM999999999990.00'),
        'server_price', to_char(v_bundle.price, 'FM999999999990.00')
      );
    end if;
    v_snapshot := v_snapshot || jsonb_build_object(v_bundle.id::text, jsonb_build_object(
      'name', v_bundle.name, 'sku', v_bundle.sku, 'price', v_bundle.price, 'components', v_comps));
    v_total := v_total + v_bundle.price * v_bqtys[i];
  end loop;
  if jsonb_array_length(v_changed) > 0 then
    raise exception 'BUNDLE_CHANGED' using errcode = 'PT409',
      detail = jsonb_build_object('changed_bundles', v_changed)::text;
  end if;

  -- Kebutuhan stok gabungan per produk (penjualan satuan + komponen seluruh paket).
  for v_comp in
    select u.pid, sum(u.qty)::integer as qty
      from (select v_pids[g] as pid, v_qtys[g]::bigint as qty
              from generate_subscripts(v_pids, 1) g
            union all
            select bc.product_id, bc.quantity::bigint * v_bqtys[array_position(v_bids, bc.bundle_id)]
              from public.bundle_components bc where bc.bundle_id = any (v_bids)) u
     group by u.pid order by u.pid
  loop
    v_need_ids := v_need_ids || v_comp.pid;
    v_need_qtys := v_need_qtys || v_comp.qty;
  end loop;

  for i in 1 .. coalesce(array_length(v_pids, 1), 0) loop
    select * into v_product from public.products where id = v_pids[i];
    if coalesce(p_validate_prices, false)
       and v_expected_prices[i] is not null
       and v_expected_prices[i] <> v_product.price then
      v_price_mismatches := v_price_mismatches || jsonb_build_object(
        'product_id', v_product.id,
        'product_name', v_product.name,
        'expected_price', to_char(v_expected_prices[i], 'FM999999999990.00'),
        'server_price', to_char(v_product.price, 'FM999999999990.00')
      );
    end if;
    v_prices := v_prices || v_product.price;
    v_names := v_names || v_product.name;
    v_total := v_total + v_product.price * v_qtys[i];
  end loop;

  for i in 1 .. array_length(v_need_ids, 1) loop
    select * into v_product from public.products where id = v_need_ids[i];
    if v_product.stock_qty < v_need_qtys[i] then
      v_oversell := true;
      v_shortfalls := v_shortfalls || jsonb_build_object(
        'product_id', v_product.id,
        'product_name', v_product.name,
        'requested_qty', v_need_qtys[i],
        'available_qty', v_product.stock_qty
      );
    end if;
  end loop;

  if jsonb_array_length(v_price_mismatches) > 0 then
    raise exception 'PRICE_CONFLICT'
      using errcode = 'PT409',
            detail = jsonb_build_object('mismatches', v_price_mismatches)::text;
  end if;

  if v_total <= 0 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'total';
  end if;

  -- Stok kurang: hanya Admin berizin pos.oversell dengan alasan (D-005).
  if v_oversell then
    if not public.has_perm(p_organization_id, 'pos.oversell') then
      raise exception 'INSUFFICIENT_STOCK'
        using errcode = 'PT409',
              detail = jsonb_build_object('shortfalls', v_shortfalls)::text;
    end if;
    if v_reason is null or length(v_reason) < 3 or length(v_reason) > 500 then
      raise exception 'OVERSELL_REASON_REQUIRED'
        using errcode = 'PT400',
              detail = jsonb_build_object('shortfalls', v_shortfalls)::text;
    end if;
  else
    v_reason := null;
  end if;

  if not public._valid_money(p_amount_received) or p_amount_received < v_total then
    raise exception 'PAYMENT_INSUFFICIENT' using errcode = 'PT400';
  end if;
  v_change := p_amount_received - v_total;

  select id into v_sales_fund from public.fund_sources
   where organization_id = p_organization_id and source_type = 'sales_proceeds';
  if v_sales_fund is null then
    raise exception 'FUND_NOT_ALLOWED' using errcode = 'PT400';
  end if;

  insert into public.receipt_counters as rc (organization_id, last_no)
  values (p_organization_id, 1)
  on conflict (organization_id) do update set last_no = rc.last_no + 1
  returning last_no into v_receipt_no;

  insert into public.transactions
    (organization_id, cash_session_id, sales_session_id, receipt_no, idempotency_key, total_amount, amount_received,
     change_amount, has_oversell, oversell_reason, created_by, client_created_at, synced_at, device_id)
  values
    (p_organization_id, v_session, p_sales_session_id, v_org.code || '-' || lpad(v_receipt_no::text, 5, '0'), p_idempotency_key,
     v_total, p_amount_received, v_change, v_oversell, v_reason, v_uid, v_client_ts, v_synced_ts, v_device_id)
  returning id into v_txn;

  for i in 1 .. coalesce(array_length(v_pids, 1), 0) loop
    insert into public.transaction_items
      (transaction_id, organization_id, product_id, product_name, unit_price, quantity, subtotal)
    values
      (v_txn, p_organization_id, v_pids[i], v_names[i], v_prices[i], v_qtys[i], v_prices[i] * v_qtys[i]);
  end loop;

  for i in 1 .. coalesce(array_length(v_bids, 1), 0) loop
    v_expected := v_snapshot -> v_bids[i]::text;
    insert into public.transaction_bundle_items
      (transaction_id, organization_id, bundle_id, bundle_name, bundle_sku, unit_price, quantity, subtotal)
    values
      (v_txn, p_organization_id, v_bids[i], v_expected ->> 'name', v_expected ->> 'sku',
       (v_expected ->> 'price')::numeric, v_bqtys[i], (v_expected ->> 'price')::numeric * v_bqtys[i])
    returning id into v_bitem;
    insert into public.transaction_bundle_components
      (transaction_bundle_item_id, organization_id, product_id, product_name, quantity_per_bundle, total_quantity)
    select v_bitem, p_organization_id, p.id, p.name, e.value::integer, e.value::integer * v_bqtys[i]
      from jsonb_each_text(v_expected -> 'components') e
      join public.products p on p.id = e.key::uuid;
  end loop;

  -- Satu pergerakan stok per produk per transaksi.
  for i in 1 .. array_length(v_need_ids, 1) loop
    update public.products set stock_qty = stock_qty - v_need_qtys[i]
     where id = v_need_ids[i]
    returning stock_qty into v_new_stock;

    insert into public.stock_movements
      (organization_id, product_id, movement_type, quantity_delta, balance_after, transaction_id, created_by)
    values
      (p_organization_id, v_need_ids[i], 'sale', -v_need_qtys[i], v_new_stock::integer, v_txn, v_uid);
  end loop;

  insert into public.cash_transactions
    (organization_id, cash_session_id, kind, direction, amount, occurred_on, transaction_id, created_by)
  values
    (p_organization_id, v_session, 'sale', 'in', v_total, (now() at time zone 'Asia/Jakarta')::date, v_txn, v_uid)
  returning id into v_ct;
  insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount)
  values (v_ct, v_sales_fund, v_total);

  perform public.write_audit('sale.create', p_organization_id, 'transaction', v_txn::text, null,
    jsonb_build_object('receipt_no', v_org.code || '-' || lpad(v_receipt_no::text, 5, '0'),
                       'total_amount', v_total, 'item_count', coalesce(array_length(v_pids, 1), 0),
                       'bundle_count', coalesce(array_length(v_bids, 1), 0),
                       'has_oversell', v_oversell, 'oversell_reason', v_reason,
                       'cash_session_id', v_session, 'sales_session_id', p_sales_session_id,
                       'client_created_at', v_client_ts, 'synced_at', v_synced_ts,
                       'device_id', v_device_id));

  return public._sale_payload(v_txn, false);
end;
$$;

revoke execute on function
  public.guard_sales_session(), public.guard_cash_close_sales(), public.require_open_sales_session()
  from public, anon, authenticated;
revoke execute on function
  public.open_sales_session(uuid), public.close_sales_session(uuid), public.report_sales_session(uuid),
  public.create_sale(uuid, uuid, jsonb, numeric, text, timestamptz, text, boolean, uuid)
  from public, anon;
grant execute on function
  public.open_sales_session(uuid), public.close_sales_session(uuid), public.report_sales_session(uuid),
  public.create_sale(uuid, uuid, jsonb, numeric, text, timestamptz, text, boolean, uuid)
  to authenticated;
