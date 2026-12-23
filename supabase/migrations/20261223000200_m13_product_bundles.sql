-- Milestone 13: Paket Bundling (paket produk tetap).
--  * bundles dan bundle_components: data master, hanya ditulis lewat RPC.
--  * transaction_bundle_items dan transaction_bundle_components: snapshot penjualan yang tidak dapat diubah.
--  * create_sale: item dapat berupa {bundle_id, quantity}; tanda tangan fungsi TIDAK berubah.
--  * void_sale: stok komponen dipulihkan dari snapshot, bukan dari komposisi paket saat ini.
-- Aditif: tidak ada tabel atau data lama yang diubah atau dihapus. Lihat docs/BUNDLING.md untuk rollback.

-- ---------------------------------------------------------------------------
-- 1. Data master
-- ---------------------------------------------------------------------------
create table public.bundles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  name text not null,
  sku text,
  price numeric(14, 2) not null,
  is_active boolean not null default true,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bundles_name_valid check (length(trim(name)) between 1 and 120),
  constraint bundles_sku_valid check (sku is null or sku ~ '^[A-Za-z0-9._-]{1,64}$'),
  constraint bundles_price_positive check (price > 0),
  constraint bundles_id_org_key unique (id, organization_id)
);
create unique index bundles_org_name_key on public.bundles (organization_id, lower(name));
create unique index bundles_org_sku_key on public.bundles (organization_id, lower(sku)) where sku is not null;
create index bundles_org_active_idx on public.bundles (organization_id, is_active);
create trigger bundles_set_updated_at
  before update on public.bundles
  for each row execute function public.set_updated_at();

create table public.bundle_components (
  id uuid primary key default gen_random_uuid(),
  bundle_id uuid not null,
  organization_id uuid not null,
  product_id uuid not null,
  quantity integer not null,
  created_at timestamptz not null default now(),
  -- FK komposit: paket dan produk WAJIB milik organisasi yang sama.
  constraint bundle_components_bundle_fk
    foreign key (bundle_id, organization_id) references public.bundles (id, organization_id),
  constraint bundle_components_product_fk
    foreign key (product_id, organization_id) references public.products (id, organization_id),
  constraint bundle_components_unique_product unique (bundle_id, product_id),
  constraint bundle_components_quantity_valid check (quantity between 1 and 999)
);
create index bundle_components_product_idx on public.bundle_components (product_id);

-- ---------------------------------------------------------------------------
-- 2. Snapshot transaksi (append-only)
-- ---------------------------------------------------------------------------
create table public.transaction_bundle_items (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null,
  organization_id uuid not null,
  -- Paket tidak pernah dihapus (hanya dinonaktifkan); nullable untuk pengarsipan di masa depan.
  bundle_id uuid references public.bundles (id),
  bundle_name text not null,
  bundle_sku text,
  unit_price numeric(14, 2) not null,
  quantity integer not null,
  subtotal numeric(14, 2) not null,
  constraint transaction_bundle_items_transaction_fk
    foreign key (transaction_id, organization_id) references public.transactions (id, organization_id),
  constraint transaction_bundle_items_id_org_key unique (id, organization_id),
  constraint transaction_bundle_items_unique_bundle unique (transaction_id, bundle_id),
  constraint transaction_bundle_items_price_positive check (unit_price > 0),
  constraint transaction_bundle_items_quantity_positive check (quantity > 0),
  constraint transaction_bundle_items_subtotal_exact check (subtotal = unit_price * quantity)
);
create index transaction_bundle_items_txn_idx on public.transaction_bundle_items (transaction_id);

create table public.transaction_bundle_components (
  id uuid primary key default gen_random_uuid(),
  transaction_bundle_item_id uuid not null,
  organization_id uuid not null,
  product_id uuid not null,
  product_name text not null,
  quantity_per_bundle integer not null,
  total_quantity integer not null,
  constraint transaction_bundle_components_item_fk
    foreign key (transaction_bundle_item_id, organization_id)
    references public.transaction_bundle_items (id, organization_id),
  constraint transaction_bundle_components_product_fk
    foreign key (product_id, organization_id) references public.products (id, organization_id),
  constraint transaction_bundle_components_unique unique (transaction_bundle_item_id, product_id),
  constraint transaction_bundle_components_qty check (quantity_per_bundle > 0 and total_quantity > 0)
);

create trigger transaction_bundle_items_no_update_delete
  before update or delete on public.transaction_bundle_items
  for each row execute function public.forbid_ledger_change();
create trigger transaction_bundle_items_no_truncate
  before truncate on public.transaction_bundle_items
  for each statement execute function public.forbid_ledger_change();
create trigger transaction_bundle_components_no_update_delete
  before update or delete on public.transaction_bundle_components
  for each row execute function public.forbid_ledger_change();
create trigger transaction_bundle_components_no_truncate
  before truncate on public.transaction_bundle_components
  for each statement execute function public.forbid_ledger_change();

-- Total transaksi = subtotal produk + subtotal paket.
create or replace function public.check_transaction_total()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_total numeric;
  v_sum numeric;
begin
  if tg_table_name = 'transactions' then
    v_id := new.id;
  else
    v_id := new.transaction_id;
  end if;
  select total_amount into v_total from public.transactions where id = v_id;
  select coalesce((select sum(subtotal) from public.transaction_items where transaction_id = v_id), 0)
       + coalesce((select sum(subtotal) from public.transaction_bundle_items where transaction_id = v_id), 0)
    into v_sum;
  if v_total is distinct from v_sum then
    raise exception 'TOTAL_MISMATCH' using errcode = 'PT400';
  end if;
  return null;
end;
$$;
create constraint trigger transaction_bundle_items_total_check
  after insert on public.transaction_bundle_items
  deferrable initially deferred
  for each row execute function public.check_transaction_total();

-- ---------------------------------------------------------------------------
-- 3. RLS dan hak akses: klien hanya membaca; semua penulisan lewat RPC
-- ---------------------------------------------------------------------------
alter table public.bundles enable row level security;
alter table public.bundles force row level security;
alter table public.bundle_components enable row level security;
alter table public.bundle_components force row level security;
alter table public.transaction_bundle_items enable row level security;
alter table public.transaction_bundle_items force row level security;
alter table public.transaction_bundle_components enable row level security;
alter table public.transaction_bundle_components force row level security;

create policy bundles_select on public.bundles
  for select to authenticated using (public.can_view_org(organization_id));
create policy bundle_components_select on public.bundle_components
  for select to authenticated using (public.can_view_org(organization_id));
create policy transaction_bundle_items_select on public.transaction_bundle_items
  for select to authenticated using (public.can_view_org(organization_id));
create policy transaction_bundle_components_select on public.transaction_bundle_components
  for select to authenticated using (public.can_view_org(organization_id));

revoke all on public.bundles, public.bundle_components,
  public.transaction_bundle_items, public.transaction_bundle_components
  from public, anon, authenticated;
grant select on public.bundles, public.bundle_components,
  public.transaction_bundle_items, public.transaction_bundle_components
  to authenticated;

-- ---------------------------------------------------------------------------
-- 4. RPC manajemen paket (izin product.manage)
-- ---------------------------------------------------------------------------
create function public._bundle_snapshot(p_bundle_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', b.name, 'sku', b.sku, 'price', b.price, 'is_active', b.is_active,
    'components', coalesce((
      select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'quantity', c.quantity) order by c.product_id)
        from public.bundle_components c where c.bundle_id = b.id), '[]'::jsonb))
  from public.bundles b where b.id = p_bundle_id;
$$;

create function public.save_bundle(
  p_organization_id uuid,
  p_bundle_id uuid,
  p_name text,
  p_sku text,
  p_price numeric,
  p_components jsonb,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_name, ''));
  v_sku text := nullif(btrim(coalesce(p_sku, '')), '');
  v_item jsonb;
  v_pid uuid;
  v_qty integer;
  v_pids uuid[] := '{}';
  v_qtys integer[] := '{}';
  v_id uuid := p_bundle_id;
  v_old jsonb;
  v_constraint text;
  i integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.can_view_org(p_organization_id) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if not public.has_perm(p_organization_id, 'product.manage') then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if length(v_name) < 1 or length(v_name) > 120 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'name';
  end if;
  if v_sku is not null and v_sku !~ '^[A-Za-z0-9._-]{1,64}$' then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'sku';
  end if;
  if not public._valid_money(p_price) then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'price';
  end if;
  if p_is_active is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'is_active';
  end if;
  if p_components is null or jsonb_typeof(p_components) <> 'array'
     or jsonb_array_length(p_components) < 2 or jsonb_array_length(p_components) > 20 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'components';
  end if;
  for v_item in select * from jsonb_array_elements(p_components) loop
    begin
      v_pid := (v_item ->> 'product_id')::uuid;
      v_qty := (v_item ->> 'quantity')::integer;
    exception when others then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'components';
    end;
    if v_pid is null or v_qty is null or v_qty < 1 or v_qty > 999 or v_pid = any (v_pids) then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'components';
    end if;
    v_pids := v_pids || v_pid;
    v_qtys := v_qtys || v_qty;
  end loop;

  -- Urutan kunci: paket dulu, baru produk (sama dengan create_sale).
  if v_id is not null then
    perform 1 from public.bundles where id = v_id and organization_id = p_organization_id for update;
    if not found then
      raise exception 'NOT_FOUND' using errcode = 'PT404';
    end if;
    v_old := public._bundle_snapshot(v_id);
  end if;

  perform 1 from public.products where id = any (v_pids) order by id for share;
  if (select count(*) from public.products p
       where p.id = any (v_pids) and p.organization_id = p_organization_id) <> array_length(v_pids, 1) then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'components';
  end if;
  if p_is_active and exists (select 1 from public.products p where p.id = any (v_pids) and not p.is_active) then
    raise exception 'PRODUCT_INACTIVE' using errcode = 'PT409';
  end if;

  begin
    if v_id is null then
      insert into public.bundles (organization_id, name, sku, price, is_active, created_by)
      values (p_organization_id, v_name, v_sku, p_price, p_is_active, v_uid)
      returning id into v_id;
    else
      update public.bundles
         set name = v_name, sku = v_sku, price = p_price, is_active = p_is_active, updated_at = now()
       where id = v_id;
    end if;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    raise exception 'CONFLICT' using errcode = 'PT409',
      detail = case when v_constraint = 'bundles_org_sku_key' then 'sku' else 'name' end;
  end;

  delete from public.bundle_components where bundle_id = v_id;
  for i in 1 .. array_length(v_pids, 1) loop
    insert into public.bundle_components (bundle_id, organization_id, product_id, quantity)
    values (v_id, p_organization_id, v_pids[i], v_qtys[i]);
  end loop;

  perform public.write_audit(case when v_old is null then 'bundle.create' else 'bundle.update' end,
    p_organization_id, 'bundle', v_id::text, v_old, public._bundle_snapshot(v_id));
  return jsonb_build_object('bundle_id', v_id);
end;
$$;

create function public.set_bundle_active(p_bundle_id uuid, p_is_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_bundle public.bundles;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  select * into v_bundle from public.bundles where id = p_bundle_id;
  if not found or not public.can_view_org(v_bundle.organization_id) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if not public.has_perm(v_bundle.organization_id, 'product.manage') then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if p_is_active is null then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'is_active';
  end if;
  select * into v_bundle from public.bundles where id = p_bundle_id for update;

  if p_is_active and (
       (select count(*) from public.bundle_components c where c.bundle_id = p_bundle_id) < 2
       or exists (select 1 from public.bundle_components c join public.products p on p.id = c.product_id
                   where c.bundle_id = p_bundle_id and not p.is_active)) then
    raise exception 'PRODUCT_INACTIVE' using errcode = 'PT409';
  end if;

  if v_bundle.is_active is distinct from p_is_active then
    update public.bundles set is_active = p_is_active where id = p_bundle_id;
    perform public.write_audit(case when p_is_active then 'bundle.activate' else 'bundle.deactivate' end,
      v_bundle.organization_id, 'bundle', p_bundle_id::text,
      jsonb_build_object('is_active', v_bundle.is_active), jsonb_build_object('is_active', p_is_active));
  end if;
  return jsonb_build_object('bundle_id', p_bundle_id, 'is_active', p_is_active);
end;
$$;

revoke execute on function
  public._bundle_snapshot(uuid),
  public.save_bundle(uuid, uuid, text, text, numeric, jsonb, boolean),
  public.set_bundle_active(uuid, boolean)
  from public, anon, authenticated;
grant execute on function
  public.save_bundle(uuid, uuid, text, text, numeric, jsonb, boolean),
  public.set_bundle_active(uuid, boolean)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Baris penjualan komersial (produk + paket) untuk laporan dan hitungan barang
-- ---------------------------------------------------------------------------
create view public.v_sale_lines with (security_invoker = true) as
select i.transaction_id, i.organization_id, i.product_id, i.product_name, i.quantity, i.subtotal
  from public.transaction_items i
union all
select b.transaction_id, b.organization_id, null::uuid, b.bundle_name, b.quantity, b.subtotal
  from public.transaction_bundle_items b;
revoke all on public.v_sale_lines from public, anon, authenticated;
grant select on public.v_sale_lines to authenticated;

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
    t.device_id
from public.transactions t;

create or replace function public._sale_payload(p_transaction_id uuid, p_replayed boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'transaction_id', t.id,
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

-- ---------------------------------------------------------------------------
-- 6. create_sale: produk dan paket (tanda tangan sama dengan M12, pemanggil lama tetap berjalan)
-- ---------------------------------------------------------------------------
create or replace function public.create_sale(
  p_organization_id uuid,
  p_idempotency_key uuid,
  p_items jsonb,
  p_amount_received numeric,
  p_oversell_reason text default null,
  p_client_created_at timestamptz default null,
  p_device_id text default null,
  p_validate_prices boolean default false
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
    (organization_id, cash_session_id, receipt_no, idempotency_key, total_amount, amount_received,
     change_amount, has_oversell, oversell_reason, created_by, client_created_at, synced_at, device_id)
  values
    (p_organization_id, v_session, v_org.code || '-' || lpad(v_receipt_no::text, 5, '0'), p_idempotency_key,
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
                       'client_created_at', v_client_ts, 'synced_at', v_synced_ts,
                       'device_id', v_device_id));

  return public._sale_payload(v_txn, false);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. void_sale: stok dipulihkan dari snapshot
-- ---------------------------------------------------------------------------
create or replace function public.void_sale(p_transaction_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tx public.transactions;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_session uuid;
  v_sales_fund uuid;
  v_sale_ct uuid;
  v_void_ct uuid;
  v_item record;
  v_new_stock bigint;
  v_restored jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  select * into v_tx from public.transactions where id = p_transaction_id;
  if not found or not public.can_view_org(v_tx.organization_id) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if not public.has_perm(v_tx.organization_id, 'pos.void') then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'reason';
  end if;

  select id into v_session from public.cash_sessions
   where organization_id = v_tx.organization_id and status = 'open' for share;
  if v_session is null then
    raise exception 'SESSION_CLOSED' using errcode = 'PT409';
  end if;
  -- Q-3: transaksi dari sesi yang sudah ditutup hanya dapat dibatalkan Super Admin.
  if v_tx.cash_session_id <> v_session and not public.is_super_admin() then
    raise exception 'SESSION_CLOSED' using errcode = 'PT409', detail = 'original_session';
  end if;

  -- Urutan kunci HARUS sama dengan create_sale (produk berurutan -> sumber dana -> transaksi);
  -- urutan terbalik menyebabkan deadlock dengan penjualan serentak (ditemukan uji konkurensi nyata).
  perform 1 from public.products
   where id in (select i.product_id from public.transaction_items i where i.transaction_id = v_tx.id
                union
                select bc.product_id from public.transaction_bundle_components bc
                  join public.transaction_bundle_items bi on bi.id = bc.transaction_bundle_item_id
                 where bi.transaction_id = v_tx.id)
   order by id for update;

  select id into v_sales_fund from public.fund_sources
   where organization_id = v_tx.organization_id and source_type = 'sales_proceeds' for update;

  -- Kunci transaksi, lalu periksa ulang status (pembatalan serentak: hanya satu yang lolos).
  select * into v_tx from public.transactions where id = p_transaction_id for update;
  if v_tx.status <> 'completed' then
    raise exception 'ALREADY_REVERSED' using errcode = 'PT409';
  end if;

  -- D-013: hasil penjualan harus cukup agar saldo tidak negatif.
  if public._fund_balance(v_sales_fund) < v_tx.total_amount then
    raise exception 'INSUFFICIENT_FUND' using errcode = 'PT409', detail = v_sales_fund::text;
  end if;

  select id into v_sale_ct from public.cash_transactions
   where transaction_id = v_tx.id and kind = 'sale';

  for v_item in
    -- Sumbernya snapshot transaksi: komposisi paket saat ini tidak dipakai.
    select u.product_id, sum(u.quantity)::integer as quantity
      from (select i.product_id, i.quantity from public.transaction_items i where i.transaction_id = v_tx.id
            union all
            select bc.product_id, bc.total_quantity
              from public.transaction_bundle_components bc
              join public.transaction_bundle_items bi on bi.id = bc.transaction_bundle_item_id
             where bi.transaction_id = v_tx.id) u
     group by u.product_id order by u.product_id
  loop
    perform 1 from public.products where id = v_item.product_id for update;
    update public.products set stock_qty = stock_qty + v_item.quantity
     where id = v_item.product_id
    returning stock_qty into v_new_stock;
    insert into public.stock_movements
      (organization_id, product_id, movement_type, quantity_delta, balance_after, transaction_id, created_by)
    values
      (v_tx.organization_id, v_item.product_id, 'void_return', v_item.quantity, v_new_stock::integer, v_tx.id, v_uid);
    v_restored := v_restored || jsonb_build_object('product_id', v_item.product_id, 'quantity', v_item.quantity);
  end loop;

  update public.transactions
     set status = 'voided', voided_by = v_uid, voided_at = now(), void_reason = v_reason
   where id = v_tx.id;

  insert into public.cash_transactions
    (organization_id, cash_session_id, kind, direction, amount, occurred_on, transaction_id, reverses_id,
     description, created_by)
  values
    (v_tx.organization_id, v_session, 'sale_void', 'out', v_tx.total_amount,
     (now() at time zone 'Asia/Jakarta')::date, v_tx.id, v_sale_ct, v_reason, v_uid)
  returning id into v_void_ct;
  insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount)
  values (v_void_ct, v_sales_fund, v_tx.total_amount);

  perform public.write_audit('sale.void', v_tx.organization_id, 'transaction', v_tx.id::text,
    jsonb_build_object('status', 'completed', 'total_amount', v_tx.total_amount, 'receipt_no', v_tx.receipt_no),
    jsonb_build_object('status', 'voided', 'reason', v_reason));

  return jsonb_build_object('transaction_id', v_tx.id, 'status', 'voided',
                            'void_cash_transaction_id', v_void_ct, 'restored_items', v_restored);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Laporan dan data publik: pendapatan paket dihitung sekali
-- ---------------------------------------------------------------------------
create or replace function public.report_sales(p_org uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_summary jsonb; v_daily jsonb; v_best jsonb; v_cat jsonb; v_voided jsonb;
begin
  perform public._report_scope(p_org, false);
  perform public._report_range_ok(p_from, p_to);

  select jsonb_build_object(
    'total', coalesce(sum(t.total_amount) filter (where t.status = 'completed'), 0),
    'tx_count', count(*) filter (where t.status = 'completed'),
    'items_sold', coalesce((select sum(i.quantity) from public.v_sale_lines i join public.transactions t2 on t2.id = i.transaction_id
                             where t2.status = 'completed' and (p_org is null or t2.organization_id = p_org)
                               and t2.created_at >= p_from and t2.created_at < p_to), 0),
    'avg_per_tx', coalesce(round(avg(t.total_amount) filter (where t.status = 'completed'), 2), 0),
    'voided_count', count(*) filter (where t.status = 'voided'),
    'voided_total', coalesce(sum(t.total_amount) filter (where t.status = 'voided'), 0))
  into v_summary
  from public.transactions t
  where (p_org is null or t.organization_id = p_org) and t.created_at >= p_from and t.created_at < p_to;

  select coalesce(jsonb_agg(jsonb_build_object('day', d, 'total', total, 'count', n) order by d), '[]'::jsonb) into v_daily
  from (select (t.created_at at time zone 'Asia/Jakarta')::date d, sum(t.total_amount) total, count(*) n
          from public.transactions t
         where t.status = 'completed' and (p_org is null or t.organization_id = p_org)
           and t.created_at >= p_from and t.created_at < p_to group by 1) x;

  select coalesce(jsonb_agg(jsonb_build_object('product_name', name, 'qty', qty, 'revenue', revenue)), '[]'::jsonb) into v_best
  from (select i.product_name name, sum(i.quantity) qty, sum(i.subtotal) revenue
          from public.v_sale_lines i join public.transactions t on t.id = i.transaction_id
         where t.status = 'completed' and (p_org is null or t.organization_id = p_org)
           and t.created_at >= p_from and t.created_at < p_to
         group by i.product_name, i.product_id is null order by sum(i.quantity) desc, i.product_name limit 20) b;

  select coalesce(jsonb_agg(jsonb_build_object('category', cat, 'qty', qty, 'revenue', revenue) order by revenue desc), '[]'::jsonb) into v_cat
  from (select coalesce(c.name, case when i.product_id is null then 'Paket Bundling' else 'Tanpa kategori' end) cat, sum(i.quantity) qty, sum(i.subtotal) revenue
          from public.v_sale_lines i
          join public.transactions t on t.id = i.transaction_id
          left join public.products p on p.id = i.product_id
          left join public.categories c on c.id = p.category_id
         where t.status = 'completed' and (p_org is null or t.organization_id = p_org)
           and t.created_at >= p_from and t.created_at < p_to group by 1) x;

  select coalesce(jsonb_agg(jsonb_build_object('receipt_no', receipt_no, 'total_amount', total_amount,
                            'void_reason', void_reason, 'voided_at', voided_at) order by voided_at desc), '[]'::jsonb) into v_voided
  from (select t.receipt_no, t.total_amount, t.void_reason, t.voided_at from public.transactions t
         where t.status = 'voided' and (p_org is null or t.organization_id = p_org)
           and t.created_at >= p_from and t.created_at < p_to order by t.voided_at desc limit 200) v;

  return jsonb_build_object('summary', v_summary, 'daily', v_daily, 'best_sellers', v_best,
                            'by_category', v_cat, 'voided', v_voided);
end;
$$;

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
           'items_sold', coalesce((select sum(i.quantity) from public.v_sale_lines i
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
            from public.v_sale_lines i
            join public.transactions t on t.id = i.transaction_id
           where t.status = 'completed'
             and (p_organization_id is null or t.organization_id = p_organization_id)
             and t.created_at >= p_from and t.created_at < p_to
           group by i.product_name, i.product_id is null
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

create or replace function public.public_overview(p_range text default 'today')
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
                      sum((select coalesce(sum(i.quantity), 0) from public.v_sale_lines i where i.transaction_id = t.id)) items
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

create or replace function public.public_sales_summary(p_org_code text default null, p_range text default 'today')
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
         coalesce(sum((select coalesce(sum(i.quantity), 0) from public.v_sale_lines i where i.transaction_id = t.id)), 0) items
    into r
    from public.transactions t
   where t.status = 'completed' and t.created_at >= v_from and (v_org is null or t.organization_id = v_org);
  return jsonb_build_object('available', true, 'updated_at', now(), 'total_sales', r.total, 'tx_count', r.n,
                            'items_sold', r.items, 'avg_per_tx', case when r.n > 0 then round(r.total / r.n, 2) else 0 end);
end;
$$;

create or replace function public.public_best_sellers(p_org_code text default null, p_range text default 'today')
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
            from public.v_sale_lines i join public.transactions t on t.id = i.transaction_id
           where t.status = 'completed' and t.created_at >= v_from and (v_org is null or t.organization_id = v_org)
           group by i.product_name, i.product_id is null order by sum(i.quantity) desc, i.product_name limit 10) x;
  return jsonb_build_object('available', true, 'updated_at', now(), 'items', v_items);
end;
$$;
