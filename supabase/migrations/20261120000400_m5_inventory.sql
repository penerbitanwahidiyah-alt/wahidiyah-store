-- Milestone 5: inventori. Buku besar stock_movements (append-only), RPC adjust_stock,
-- view status stok, dan fungsi nama tampilan penginput (INV-1..INV-7, D-015).
-- products.stock_qty hanya berubah lewat RPC (kolom tidak dapat ditulis klien, lihat M4).

-- Diperlukan agar stock_movements dapat memastikan produk berasal dari organisasi yang sama.
alter table public.products add constraint products_id_org_key unique (id, organization_id);

create type public.stock_move_type as enum ('stock_in', 'stock_out', 'adjustment', 'sale', 'void_return');

-- Pemblokir perubahan buku besar (dipakai juga oleh buku besar kas di Milestone 7).
create function public.forbid_ledger_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'LEDGER_IMMUTABLE' using errcode = 'PT403';
end;
$$;

-- ---------------------------------------------------------------------------
-- stock_movements (append-only)
-- ---------------------------------------------------------------------------
create table public.stock_movements (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id),
  product_id uuid not null,
  movement_type public.stock_move_type not null,
  quantity_delta integer not null,
  balance_after integer not null,
  reason text,
  -- FK ke transactions ditambahkan di Milestone 6 (tabel belum ada).
  transaction_id uuid,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint stock_movements_product_org_fk
    foreign key (product_id, organization_id) references public.products (id, organization_id),
  constraint stock_movements_delta_nonzero check (quantity_delta <> 0),
  constraint stock_movements_sign check (
    (movement_type in ('stock_in', 'void_return') and quantity_delta > 0)
    or (movement_type in ('stock_out', 'sale') and quantity_delta < 0)
    or movement_type = 'adjustment'
  ),
  constraint stock_movements_reason_required check (
    movement_type in ('sale', 'void_return')
    or (reason is not null and length(trim(reason)) between 3 and 500)
  ),
  constraint stock_movements_txn_required check (
    (movement_type in ('sale', 'void_return')) = (transaction_id is not null)
  )
);
create index stock_movements_product_idx on public.stock_movements (product_id, created_at desc, id desc);
create index stock_movements_org_idx on public.stock_movements (organization_id, created_at desc, id desc);
create index stock_movements_txn_idx on public.stock_movements (transaction_id) where transaction_id is not null;

create trigger stock_movements_no_update_delete
  before update or delete on public.stock_movements
  for each row execute function public.forbid_ledger_change();
create trigger stock_movements_no_truncate
  before truncate on public.stock_movements
  for each statement execute function public.forbid_ledger_change();

alter table public.stock_movements enable row level security;
alter table public.stock_movements force row level security;
create policy stock_movements_select on public.stock_movements
  for select to authenticated using (public.can_view_org(organization_id));

revoke all on public.stock_movements from public, anon, authenticated;
grant select on public.stock_movements to authenticated;

-- ---------------------------------------------------------------------------
-- Nama tampilan penginput. Admin biasa tidak dapat membaca profil orang lain (RLS profiles),
-- jadi nama dipetakan lewat fungsi sempit: hanya diri sendiri, Super Admin, atau anggota
-- organisasi yang sama; selalu menyertakan nama Super Admin.
-- ---------------------------------------------------------------------------
create function public.display_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.full_name
  from public.profiles p
  where p.id = p_user
    and public.is_active_user()
    and (
      p.id = (select auth.uid())
      or p.role = 'super_admin'
      or public.is_super_admin()
      or exists (
        select 1
        from public.organization_members a
        join public.organization_members b on b.organization_id = a.organization_id
        where a.user_id = (select auth.uid()) and b.user_id = p.id
      )
    );
$$;

-- Ambang stok menipis global dibaca lewat fungsi (app_settings hanya terbaca Super Admin).
create function public.stock_threshold_default()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (s.value #>> '{}')::integer
  from public.app_settings s
  where s.key = 'low_stock_threshold_default';
$$;

-- ---------------------------------------------------------------------------
-- View (security_invoker: RLS pemanggil tetap berlaku)
-- ---------------------------------------------------------------------------
create view public.v_stock_status with (security_invoker = true) as
select
  p.id as product_id,
  p.organization_id,
  p.name,
  p.category_id,
  p.is_active,
  p.stock_qty,
  coalesce(p.low_stock_threshold, public.stock_threshold_default()) as threshold,
  case
    when p.stock_qty <= 0 then 'out'
    when coalesce(p.low_stock_threshold, public.stock_threshold_default()) is not null
         and p.stock_qty <= coalesce(p.low_stock_threshold, public.stock_threshold_default()) then 'low'
    else 'available'
  end as status,
  (p.stock_qty < 0) as has_deficit
from public.products p;

create view public.v_stock_movements with (security_invoker = true) as
select
  m.id,
  m.organization_id,
  m.product_id,
  p.name as product_name,
  m.movement_type,
  m.quantity_delta,
  m.balance_after,
  m.reason,
  m.transaction_id,
  m.created_by,
  public.display_name(m.created_by) as created_by_name,
  m.created_at
from public.stock_movements m
join public.products p on p.id = m.product_id;

revoke all on public.v_stock_status, public.v_stock_movements from public, anon, authenticated;
grant select on public.v_stock_status, public.v_stock_movements to authenticated;

-- ---------------------------------------------------------------------------
-- RPC adjust_stock [INV-2..INV-5]
-- ---------------------------------------------------------------------------
create function public.adjust_stock(
  p_product_id uuid,
  p_movement_type text,
  p_quantity integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
  v_product public.products;
  v_reason text;
  v_delta integer;
  v_new bigint;
  v_movement_id bigint;
  v_created_at timestamptz;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;

  -- Otorisasi sebelum mengunci baris: tanpa akses = NOT_FOUND (tidak membocorkan keberadaan produk).
  select organization_id into v_org from public.products where id = p_product_id;
  if v_org is null or not public.can_view_org(v_org) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if not public.has_perm(v_org, 'inventory.adjust') then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;

  if p_movement_type is null or p_movement_type not in ('stock_in', 'stock_out', 'adjustment') then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'movement_type';
  end if;
  if p_quantity is null
     or abs(p_quantity) > 1000000
     or (p_movement_type = 'adjustment' and p_quantity = 0)
     or (p_movement_type <> 'adjustment' and p_quantity < 1) then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'quantity';
  end if;
  v_reason := btrim(coalesce(p_reason, ''));
  if length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'reason';
  end if;

  v_delta := case p_movement_type
    when 'stock_in' then p_quantity
    when 'stock_out' then -p_quantity
    else p_quantity
  end;

  -- Kunci baris produk: serialisasi perubahan stok pada produk yang sama.
  select * into v_product from public.products where id = p_product_id for update;

  v_new := v_product.stock_qty::bigint + v_delta;
  if v_new > 2147483647 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'quantity';
  end if;
  -- Pengurangan tidak boleh membuat stok negatif; stok negatif hanya lahir dari oversell berizin (D-005).
  if v_delta < 0 and v_new < 0 then
    raise exception 'INSUFFICIENT_STOCK' using errcode = 'PT409', detail = v_product.stock_qty::text;
  end if;

  insert into public.stock_movements
    (organization_id, product_id, movement_type, quantity_delta, balance_after, reason, created_by)
  values
    (v_org, p_product_id, p_movement_type::public.stock_move_type, v_delta, v_new::integer, v_reason, v_uid)
  returning id, created_at into v_movement_id, v_created_at;

  update public.products set stock_qty = v_new::integer where id = p_product_id;

  perform public.write_audit(
    'stock.adjust', v_org, 'product', p_product_id::text,
    jsonb_build_object('stock_qty', v_product.stock_qty),
    jsonb_build_object('stock_qty', v_new, 'movement_type', p_movement_type,
                       'quantity_delta', v_delta, 'reason', v_reason)
  );

  return jsonb_build_object(
    'movement_id', v_movement_id,
    'product_id', p_product_id,
    'organization_id', v_org,
    'movement_type', p_movement_type,
    'quantity_delta', v_delta,
    'balance_after', v_new,
    'created_at', v_created_at
  );
end;
$$;

revoke execute on function
  public.adjust_stock(uuid, text, integer, text), public.display_name(uuid),
  public.stock_threshold_default(), public.forbid_ledger_change()
  from public, anon;
grant execute on function
  public.adjust_stock(uuid, text, integer, text), public.display_name(uuid),
  public.stock_threshold_default()
  to authenticated;
