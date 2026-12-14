-- Milestone 12: Dukungan sinkronisasi offline-first (timestamp klien/server, metadata master data,
-- deteksi konflik harga dan detail konflik stok, tetap 100% kompatibel dengan pemanggil lama).

-- ---------------------------------------------------------------------------
-- 1. Metadata updated_at untuk master data (organizations, categories)
-- ---------------------------------------------------------------------------
alter table public.organizations
  add column if not exists updated_at timestamptz not null default now();
create trigger organizations_set_updated_at
  before update on public.organizations
  for each row execute function public.set_updated_at();

alter table public.categories
  add column if not exists updated_at timestamptz not null default now();
create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Timestamp pembuatan offline & sinkronisasi pada transactions
-- ---------------------------------------------------------------------------
alter table public.transactions
  add column if not exists client_created_at timestamptz,
  add column if not exists synced_at timestamptz,
  add column if not exists device_id text;


alter table public.transactions
  add constraint transactions_device_id_len
    check (device_id is null or length(device_id) between 1 and 128);

-- View v_transactions: tambahkan kolom baru di akhir agar kompatibel dengan kueri lama.
create or replace view public.v_transactions with (security_invoker = true) as
select
    t.id, t.organization_id, t.cash_session_id, t.receipt_no, t.status, t.total_amount,
    t.amount_received, t.change_amount, t.has_oversell, t.oversell_reason,
    t.created_by, public.display_name(t.created_by) as created_by_name, t.created_at,
    t.voided_by, public.display_name(t.voided_by) as voided_by_name,
    t.voided_at, t.void_reason,
    coalesce((
        select sum(i.quantity)
        from public.transaction_items i
        where i.transaction_id = t.id
    ), 0)::integer as item_count,
    coalesce(t.client_created_at, t.created_at) as client_created_at,
    coalesce(t.synced_at, t.created_at) as synced_at,
    t.device_id
from public.transactions t;

-- ---------------------------------------------------------------------------
-- 3. Payload struk menyertakan client_created_at dan synced_at
-- ---------------------------------------------------------------------------
create or replace function public._sale_payload(
    p_transaction_id uuid,
    p_replayed boolean
)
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
        'created_by_name', (
            select p.full_name
            from public.profiles p
            where p.id = t.created_by
        ),
        'replayed', p_replayed,
        'items', coalesce((
            select jsonb_agg(
                jsonb_build_object(
                    'product_id', i.product_id,
                    'product_name', i.product_name,
                    'unit_price', i.unit_price,
                    'quantity', i.quantity,
                    'subtotal', i.subtotal
                )
                order by i.product_name
            )
            from public.transaction_items i
            where i.transaction_id = t.id
        ), '[]'::jsonb)
    )
    from public.transactions t
    where t.id = p_transaction_id;
$$;

-- ---------------------------------------------------------------------------
-- 4. RPC create_sale dengan dukungan timestamp offline & deteksi konflik harga/stok
--    Menghapus tanda tangan 5-argumen agar tidak terjadi ambiguitas PostgREST,
--    lalu membuat satu fungsi dengan parameter tambahan ber-DEFAULT.
-- ---------------------------------------------------------------------------
drop function if exists public.create_sale(uuid, uuid, jsonb, numeric, text);

create function public.create_sale(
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

  -- Kunci baris produk berurutan (cegah deadlock), lalu validasi dan ambil harga dari database.
  perform 1 from public.products where id = any (v_pids) order by id for update;

  select coalesce(array_agg(req_pid), '{}')
    into v_inactive_ids
    from unnest(v_pids) as req_pid
   where not exists (
     select 1 from public.products p
      where p.id = req_pid and p.organization_id = p_organization_id and p.is_active
   );
  if array_length(v_inactive_ids, 1) is not null then
    raise exception 'PRODUCT_INACTIVE'
      using errcode = 'PT409',
            detail = jsonb_build_object('inactive_product_ids', to_jsonb(v_inactive_ids))::text;
  end if;

  for i in 1 .. array_length(v_pids, 1) loop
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
    if v_product.stock_qty < v_qtys[i] then
      v_oversell := true;
      v_shortfalls := v_shortfalls || jsonb_build_object(
        'product_id', v_product.id,
        'product_name', v_product.name,
        'requested_qty', v_qtys[i],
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

  for i in 1 .. array_length(v_pids, 1) loop
    insert into public.transaction_items
      (transaction_id, organization_id, product_id, product_name, unit_price, quantity, subtotal)
    values
      (v_txn, p_organization_id, v_pids[i], v_names[i], v_prices[i], v_qtys[i], v_prices[i] * v_qtys[i]);

    update public.products set stock_qty = stock_qty - v_qtys[i]
     where id = v_pids[i]
    returning stock_qty into v_new_stock;

    insert into public.stock_movements
      (organization_id, product_id, movement_type, quantity_delta, balance_after, transaction_id, created_by)
    values
      (p_organization_id, v_pids[i], 'sale', -v_qtys[i], v_new_stock::integer, v_txn, v_uid);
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
                       'total_amount', v_total, 'item_count', array_length(v_pids, 1),
                       'has_oversell', v_oversell, 'oversell_reason', v_reason,
                       'client_created_at', v_client_ts, 'synced_at', v_synced_ts,
                       'device_id', v_device_id));

  return public._sale_payload(v_txn, false);
end;
$$;

revoke execute on function
  public.create_sale(uuid, uuid, jsonb, numeric, text, timestamptz, text, boolean),
  public._sale_payload(uuid, boolean)
  from public, anon;
grant execute on function
  public.create_sale(uuid, uuid, jsonb, numeric, text, timestamptz, text, boolean)
  to authenticated;
