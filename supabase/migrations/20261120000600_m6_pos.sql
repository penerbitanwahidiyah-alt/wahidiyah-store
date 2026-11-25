-- Milestone 6: POS dan transaksi penjualan (POS-1..POS-14, BR-3, BR-9, BR-13, BR-15, D-004, D-005, D-013).
-- Penjualan tunai atomik: item, pengurangan stok, pembayaran, dan kas masuk (hasil penjualan) dalam satu transaksi.
-- Pembatalan: status berubah, stok kembali lewat pergerakan, kas dibalik; riwayat asli tetap ada.

create type public.tx_status as enum ('completed', 'voided');

-- Nomor struk per organisasi (baris dikunci lewat UPSERT: tanpa celah dan tanpa tabrakan).
create table public.receipt_counters (
  organization_id uuid primary key references public.organizations (id),
  last_no integer not null default 0
);
alter table public.receipt_counters enable row level security;
alter table public.receipt_counters force row level security;
revoke all on public.receipt_counters from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- transactions
-- ---------------------------------------------------------------------------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  cash_session_id uuid not null,
  receipt_no text not null,
  idempotency_key uuid not null,
  status public.tx_status not null default 'completed',
  total_amount numeric(14, 2) not null,
  amount_received numeric(14, 2) not null,
  change_amount numeric(14, 2) not null,
  has_oversell boolean not null default false,
  oversell_reason text,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  voided_by uuid references public.profiles (id),
  voided_at timestamptz,
  void_reason text,
  constraint transactions_id_org_key unique (id, organization_id),
  constraint transactions_receipt_key unique (organization_id, receipt_no),
  constraint transactions_idempotency_key unique (organization_id, idempotency_key),
  constraint transactions_session_org_fk
    foreign key (cash_session_id, organization_id) references public.cash_sessions (id, organization_id),
  constraint transactions_total_positive check (total_amount > 0),
  constraint transactions_received_enough check (amount_received >= total_amount),
  constraint transactions_change_exact check (change_amount = amount_received - total_amount),
  constraint transactions_oversell_reason check (
    (has_oversell and oversell_reason is not null and length(trim(oversell_reason)) between 3 and 500)
    or (not has_oversell and oversell_reason is null)
  ),
  constraint transactions_void_complete check (
    (status = 'voided' and voided_by is not null and voided_at is not null
       and void_reason is not null and length(trim(void_reason)) between 3 and 500)
    or (status = 'completed' and voided_by is null and voided_at is null and void_reason is null)
  )
);
create index transactions_org_created_idx on public.transactions (organization_id, created_at desc);
create index transactions_session_idx on public.transactions (cash_session_id);
create index transactions_oversell_idx on public.transactions (organization_id) where has_oversell;

-- Satu-satunya perubahan yang diizinkan: completed -> voided dengan kolom pembatalan terisi.
create function public.guard_transaction_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'completed' or new.status <> 'voided'
     or (to_jsonb(new) - 'status' - 'voided_by' - 'voided_at' - 'void_reason')
        is distinct from (to_jsonb(old) - 'status' - 'voided_by' - 'voided_at' - 'void_reason') then
    raise exception 'LEDGER_IMMUTABLE' using errcode = 'PT403';
  end if;
  return new;
end;
$$;
create trigger transactions_guard_update
  before update on public.transactions
  for each row execute function public.guard_transaction_update();
create trigger transactions_no_delete
  before delete on public.transactions
  for each row execute function public.forbid_ledger_change();
create trigger transactions_no_truncate
  before truncate on public.transactions
  for each statement execute function public.forbid_ledger_change();

-- ---------------------------------------------------------------------------
-- transaction_items (append-only; harga dan nama adalah snapshot saat transaksi, BR-15)
-- ---------------------------------------------------------------------------
create table public.transaction_items (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null,
  organization_id uuid not null,
  product_id uuid not null,
  product_name text not null,
  unit_price numeric(14, 2) not null,
  quantity integer not null,
  subtotal numeric(14, 2) not null,
  constraint transaction_items_transaction_fk
    foreign key (transaction_id, organization_id) references public.transactions (id, organization_id),
  constraint transaction_items_product_fk
    foreign key (product_id, organization_id) references public.products (id, organization_id),
  constraint transaction_items_unique_product unique (transaction_id, product_id),
  constraint transaction_items_price_nonneg check (unit_price >= 0),
  constraint transaction_items_quantity_positive check (quantity > 0),
  constraint transaction_items_subtotal_exact check (subtotal = unit_price * quantity)
);
create index transaction_items_product_idx on public.transaction_items (product_id);
create index transaction_items_txn_idx on public.transaction_items (transaction_id);
create trigger transaction_items_no_update_delete
  before update or delete on public.transaction_items
  for each row execute function public.forbid_ledger_change();
create trigger transaction_items_no_truncate
  before truncate on public.transaction_items
  for each statement execute function public.forbid_ledger_change();

-- Total transaksi harus sama dengan jumlah subtotal item (diperiksa saat commit, di kedua sisi).
create function public.check_transaction_total()
returns trigger
language plpgsql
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
  select coalesce(sum(subtotal), 0) into v_sum from public.transaction_items where transaction_id = v_id;
  if v_total is distinct from v_sum then
    raise exception 'TOTAL_MISMATCH' using errcode = 'PT400';
  end if;
  return null;
end;
$$;
create constraint trigger transactions_total_check
  after insert on public.transactions
  deferrable initially deferred
  for each row execute function public.check_transaction_total();
create constraint trigger transaction_items_total_check
  after insert on public.transaction_items
  deferrable initially deferred
  for each row execute function public.check_transaction_total();

-- FK yang tertunda dari Milestone 5 dan 7 (tabel transactions kini ada).
alter table public.stock_movements
  add constraint stock_movements_transaction_fk foreign key (transaction_id) references public.transactions (id);
alter table public.cash_transactions
  add constraint cash_transactions_transaction_fk foreign key (transaction_id) references public.transactions (id);

-- ---------------------------------------------------------------------------
-- RLS, hak akses, dan view
-- ---------------------------------------------------------------------------
alter table public.transactions enable row level security;
alter table public.transactions force row level security;
alter table public.transaction_items enable row level security;
alter table public.transaction_items force row level security;
create policy transactions_select on public.transactions
  for select to authenticated using (public.can_view_org(organization_id));
create policy transaction_items_select on public.transaction_items
  for select to authenticated using (public.can_view_org(organization_id));
revoke all on public.transactions, public.transaction_items from public, anon, authenticated;
grant select on public.transactions, public.transaction_items to authenticated;

create view public.v_transactions with (security_invoker = true) as
select t.id, t.organization_id, t.cash_session_id, t.receipt_no, t.status, t.total_amount,
       t.amount_received, t.change_amount, t.has_oversell, t.oversell_reason,
       t.created_by, public.display_name(t.created_by) as created_by_name, t.created_at,
       t.voided_by, public.display_name(t.voided_by) as voided_by_name, t.voided_at, t.void_reason,
       coalesce((select sum(i.quantity) from public.transaction_items i where i.transaction_id = t.id), 0)::integer as item_count
from public.transactions t;
revoke all on public.v_transactions from public, anon, authenticated;
grant select on public.v_transactions to authenticated;

-- ---------------------------------------------------------------------------
-- Payload struk (dipakai create_sale dan pemutaran ulang idempotent)
-- ---------------------------------------------------------------------------
create function public._sale_payload(p_transaction_id uuid, p_replayed boolean)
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
    'created_by_name', (select p.full_name from public.profiles p where p.id = t.created_by),
    'replayed', p_replayed,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'product_name', i.product_name,
                                          'unit_price', i.unit_price, 'quantity', i.quantity,
                                          'subtotal', i.subtotal) order by i.product_name)
      from public.transaction_items i where i.transaction_id = t.id), '[]'::jsonb)
  )
  from public.transactions t where t.id = p_transaction_id;
$$;

-- ---------------------------------------------------------------------------
-- RPC create_sale [POS-5..POS-11]
-- ---------------------------------------------------------------------------
create function public.create_sale(
  p_organization_id uuid,
  p_idempotency_key uuid,
  p_items jsonb,
  p_amount_received numeric,
  p_oversell_reason text default null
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
  v_pid uuid;
  v_qty integer;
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
    exception when others then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
    end;
    if v_pid is null or v_qty is null or v_qty < 1 or v_qty > 9999 then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
    end if;
    v_idx := array_position(v_pids, v_pid);
    if v_idx is null then
      v_pids := v_pids || v_pid;
      v_qtys := v_qtys || v_qty;
    else
      v_qtys[v_idx] := v_qtys[v_idx] + v_qty;
      if v_qtys[v_idx] > 9999 then
        raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'items';
      end if;
    end if;
  end loop;

  -- Kunci baris produk berurutan (cegah deadlock), lalu validasi dan ambil harga dari database.
  perform 1 from public.products where id = any (v_pids) order by id for update;
  if (select count(*) from public.products p
       where p.id = any (v_pids) and p.organization_id = p_organization_id and p.is_active) <> array_length(v_pids, 1) then
    raise exception 'PRODUCT_INACTIVE' using errcode = 'PT409';
  end if;

  for i in 1 .. array_length(v_pids, 1) loop
    select * into v_product from public.products where id = v_pids[i];
    v_prices := v_prices || v_product.price;
    v_names := v_names || v_product.name;
    v_total := v_total + v_product.price * v_qtys[i];
    if v_product.stock_qty < v_qtys[i] then
      v_oversell := true;
    end if;
  end loop;
  if v_total <= 0 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'total';
  end if;

  -- Stok kurang: hanya Admin berizin pos.oversell dengan alasan (D-005).
  if v_oversell then
    if not public.has_perm(p_organization_id, 'pos.oversell') then
      raise exception 'INSUFFICIENT_STOCK' using errcode = 'PT409';
    end if;
    if v_reason is null or length(v_reason) < 3 or length(v_reason) > 500 then
      raise exception 'OVERSELL_REASON_REQUIRED' using errcode = 'PT400';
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
     change_amount, has_oversell, oversell_reason, created_by)
  values
    (p_organization_id, v_session, v_org.code || '-' || lpad(v_receipt_no::text, 5, '0'), p_idempotency_key,
     v_total, p_amount_received, v_change, v_oversell, v_reason, v_uid)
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
                       'has_oversell', v_oversell, 'oversell_reason', v_reason));

  return public._sale_payload(v_txn, false);
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC void_sale [POS-13, BR-13, A-4, Q-3, D-013]
-- ---------------------------------------------------------------------------
create function public.void_sale(p_transaction_id uuid, p_reason text)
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
   where id in (select i.product_id from public.transaction_items i where i.transaction_id = v_tx.id)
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
    select i.product_id, i.quantity from public.transaction_items i
     where i.transaction_id = v_tx.id order by i.product_id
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

revoke execute on function
  public.create_sale(uuid, uuid, jsonb, numeric, text), public.void_sale(uuid, text),
  public._sale_payload(uuid, boolean), public.guard_transaction_update(),
  public.check_transaction_total()
  from public, anon;
grant execute on function
  public.create_sale(uuid, uuid, jsonb, numeric, text), public.void_sale(uuid, text)
  to authenticated;
