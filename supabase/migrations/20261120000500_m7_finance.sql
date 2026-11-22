-- Milestone 7: keuangan. Sesi kas (dasar), sumber dana, kategori pengeluaran, buku besar kas
-- (header + alokasi, append-only), RPC pencatatan, pembalikan, dan bucket nota.
-- Prinsip: modal bukan pendapatan (BR-1); total alokasi = nominal (FUND-4); saldo sumber dana
-- tidak boleh negatif (FUND-5); koreksi hanya lewat pembalikan (BR-7); dana bersama (D-002, D-012).

create type public.cash_session_status as enum ('open', 'closed');
create type public.fund_source_type as enum
  ('initial_capital', 'additional_funds', 'sales_proceeds', 'other_income', 'cash_variance');
create type public.cash_kind as enum
  ('income', 'expense', 'sale', 'sale_void', 'expense_reversal', 'income_reversal', 'count_adjustment');
create type public.cash_direction as enum ('in', 'out');

-- ---------------------------------------------------------------------------
-- Fungsi bantu otorisasi keuangan
-- finance.record mengimplikasikan hak lihat data keuangan organisasinya (perlu melihat saldo untuk mencatat).
-- ---------------------------------------------------------------------------
create function public.can_see_finance(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_perm(org, 'finance.view') or public.has_perm(org, 'finance.record');
$$;

create function public.can_see_shared_finance()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organizations o where o.is_active and public.can_see_finance(o.id)
  );
$$;

-- Dana bersama (Q-1): hanya Super Admin atau Admin dengan finance.record pada SEMUA organisasi aktif.
create function public.can_use_shared_funds()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_active_user()
    and not exists (
      select 1 from public.organizations o
      where o.is_active and not public.has_perm(o.id, 'finance.record')
    );
$$;

-- ---------------------------------------------------------------------------
-- cash_sessions
-- ---------------------------------------------------------------------------
create table public.cash_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  status public.cash_session_status not null default 'open',
  opening_balance numeric(14, 2) not null,
  opened_by uuid not null references public.profiles (id),
  opened_at timestamptz not null default now(),
  counted_cash numeric(14, 2),
  counted_by uuid references public.profiles (id),
  counted_at timestamptz,
  system_balance_at_close numeric(14, 2),
  difference numeric(14, 2),
  closed_by uuid references public.profiles (id),
  closed_at timestamptz,
  close_note text,
  constraint cash_sessions_id_org_key unique (id, organization_id),
  constraint cash_sessions_opening_nonneg check (opening_balance >= 0),
  constraint cash_sessions_counted_nonneg check (counted_cash is null or counted_cash >= 0),
  constraint cash_sessions_closed_complete check (
    status = 'open'
    or (counted_cash is not null and closed_by is not null and closed_at is not null
        and system_balance_at_close is not null and difference is not null)
  ),
  constraint cash_sessions_open_clean check (status = 'closed' or (closed_by is null and closed_at is null))
);
-- Satu sesi terbuka per organisasi.
create unique index cash_sessions_one_open_key on public.cash_sessions (organization_id) where status = 'open';
create index cash_sessions_org_opened_idx on public.cash_sessions (organization_id, opened_at desc);

-- ---------------------------------------------------------------------------
-- fund_sources dan expense_categories
-- ---------------------------------------------------------------------------
create table public.fund_sources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id), -- null = dana bersama
  source_type public.fund_source_type not null,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint fund_sources_name_valid check (length(trim(name)) between 1 and 80),
  constraint fund_sources_scope_valid check (
    organization_id is not null or source_type not in ('sales_proceeds', 'cash_variance')
  )
);
create unique index fund_sources_scope_type_key
  on public.fund_sources (organization_id, source_type) nulls not distinct;

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  constraint expense_categories_name_valid check (length(trim(name)) between 1 and 80)
);
create unique index expense_categories_name_key on public.expense_categories (lower(name));

-- Seed konfigurasi (bukan data palsu): sumber dana per organisasi, dana bersama, kategori awal sesuai brief.
insert into public.fund_sources (organization_id, source_type, name)
select o.id, t.source_type::public.fund_source_type, t.label || ' ' || o.code
from public.organizations o
cross join (values
  ('initial_capital', 'Modal Awal'),
  ('additional_funds', 'Dana Tambahan'),
  ('sales_proceeds', 'Hasil Penjualan'),
  ('other_income', 'Pemasukan Lain'),
  ('cash_variance', 'Selisih Kas')
) as t (source_type, label)
on conflict do nothing;

insert into public.fund_sources (organization_id, source_type, name)
values
  (null, 'initial_capital', 'Modal Bersama'),
  (null, 'additional_funds', 'Dana Tambahan Bersama'),
  (null, 'other_income', 'Pemasukan Lain Bersama')
on conflict do nothing;

insert into public.expense_categories (name, sort_order) values
  ('Makan dan minum petugas kasir', 1),
  ('Transportasi', 2),
  ('Perlengkapan operasional', 3),
  ('Pembelian produk', 4),
  ('Peralatan', 5),
  ('Lainnya', 6)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- cash_transactions (append-only)
-- ---------------------------------------------------------------------------
create table public.cash_transactions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id), -- pemilik catatan dan pemegang kas (D-012)
  cash_session_id uuid not null,
  kind public.cash_kind not null,
  direction public.cash_direction not null,
  amount numeric(14, 2) not null,
  occurred_on date not null,
  expense_category_id uuid references public.expense_categories (id),
  description text,
  -- FK ke transactions ditambahkan di Milestone 6 (tabel belum ada).
  transaction_id uuid,
  reverses_id uuid references public.cash_transactions (id),
  receipt_path text,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint cash_transactions_session_org_fk
    foreign key (cash_session_id, organization_id) references public.cash_sessions (id, organization_id),
  constraint cash_transactions_amount_positive check (amount > 0),
  constraint cash_transactions_kind_direction check (
    (kind in ('income', 'sale', 'expense_reversal') and direction = 'in')
    or (kind in ('expense', 'sale_void', 'income_reversal') and direction = 'out')
    or kind = 'count_adjustment'
  ),
  constraint cash_transactions_category_required check ((kind = 'expense') = (expense_category_id is not null)),
  constraint cash_transactions_description_required check (
    kind in ('sale', 'sale_void') or (description is not null and length(trim(description)) between 3 and 500)
  ),
  constraint cash_transactions_txn_required check ((kind in ('sale', 'sale_void')) = (transaction_id is not null)),
  constraint cash_transactions_reverses_required check (
    (kind in ('sale_void', 'expense_reversal', 'income_reversal')) = (reverses_id is not null)
  ),
  constraint cash_transactions_receipt_only_expense check (kind = 'expense' or receipt_path is null),
  constraint cash_transactions_receipt_in_org_folder
    check (receipt_path is null or receipt_path like organization_id::text || '/%')
);
create unique index cash_transactions_reverses_key on public.cash_transactions (reverses_id) where reverses_id is not null;
create index cash_transactions_org_date_idx on public.cash_transactions (organization_id, occurred_on desc, created_at desc);
create index cash_transactions_session_idx on public.cash_transactions (cash_session_id);
create index cash_transactions_txn_idx on public.cash_transactions (transaction_id) where transaction_id is not null;

create table public.cash_transaction_allocations (
  id uuid primary key default gen_random_uuid(),
  cash_transaction_id uuid not null references public.cash_transactions (id) on delete restrict,
  fund_source_id uuid not null references public.fund_sources (id),
  amount numeric(14, 2) not null,
  constraint cash_allocations_amount_positive check (amount > 0),
  constraint cash_allocations_unique_fund unique (cash_transaction_id, fund_source_id)
);
create index cash_allocations_fund_idx on public.cash_transaction_allocations (fund_source_id);

-- Pembalikan harus menunjuk catatan asal yang sama organisasi, jenis berpasangan, dan nominal sama.
create function public.validate_cash_reversal()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_target public.cash_transactions;
  v_expected public.cash_kind;
begin
  if new.reverses_id is null then
    return new;
  end if;
  select * into v_target from public.cash_transactions where id = new.reverses_id;
  v_expected := case new.kind
    when 'sale_void' then 'sale'
    when 'expense_reversal' then 'expense'
    when 'income_reversal' then 'income'
  end;
  if not found or v_target.kind <> v_expected
     or v_target.organization_id <> new.organization_id
     or v_target.amount <> new.amount then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'reverses_id';
  end if;
  return new;
end;
$$;
create trigger cash_transactions_validate_reversal
  before insert on public.cash_transactions
  for each row execute function public.validate_cash_reversal();

-- Sumber dana harus sesuai cakupan dan jenis catatan.
create function public.validate_cash_allocation()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  h public.cash_transactions;
  f public.fund_sources;
  ok boolean;
begin
  select * into h from public.cash_transactions where id = new.cash_transaction_id;
  select * into f from public.fund_sources where id = new.fund_source_id;
  if h.id is null or f.id is null then
    raise exception 'FUND_NOT_ALLOWED' using errcode = 'PT400';
  end if;
  if f.organization_id is not null and f.organization_id <> h.organization_id then
    raise exception 'FUND_NOT_ALLOWED' using errcode = 'PT400', detail = 'other_organization';
  end if;
  ok := case h.kind
    when 'income' then f.source_type in ('initial_capital', 'additional_funds', 'other_income') and f.is_active
    when 'income_reversal' then f.source_type in ('initial_capital', 'additional_funds', 'other_income')
    when 'expense' then f.source_type <> 'cash_variance' and f.is_active
    when 'expense_reversal' then f.source_type <> 'cash_variance'
    when 'sale' then f.source_type = 'sales_proceeds'
    when 'sale_void' then f.source_type = 'sales_proceeds'
    when 'count_adjustment' then f.source_type = 'cash_variance'
  end;
  if not coalesce(ok, false) then
    raise exception 'FUND_NOT_ALLOWED' using errcode = 'PT400', detail = 'source_type';
  end if;
  return new;
end;
$$;
create trigger cash_allocations_validate
  before insert on public.cash_transaction_allocations
  for each row execute function public.validate_cash_allocation();

-- Total alokasi harus sama dengan nominal header (diperiksa saat commit, jadi urutan INSERT bebas).
create function public.check_cash_allocation_sum()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_amount numeric;
  v_sum numeric;
begin
  -- Rujukan field pada CASE akan gagal untuk tabel lain, jadi dipisah dengan IF.
  if tg_table_name = 'cash_transactions' then
    v_id := new.id;
  else
    v_id := new.cash_transaction_id;
  end if;
  select amount into v_amount from public.cash_transactions where id = v_id;
  select coalesce(sum(amount), 0) into v_sum
    from public.cash_transaction_allocations where cash_transaction_id = v_id;
  if v_amount is distinct from v_sum then
    raise exception 'ALLOCATION_MISMATCH' using errcode = 'PT400';
  end if;
  return null;
end;
$$;
create constraint trigger cash_transactions_sum_check
  after insert on public.cash_transactions
  deferrable initially deferred
  for each row execute function public.check_cash_allocation_sum();
create constraint trigger cash_allocations_sum_check
  after insert on public.cash_transaction_allocations
  deferrable initially deferred
  for each row execute function public.check_cash_allocation_sum();

create trigger cash_transactions_no_update_delete
  before update or delete on public.cash_transactions
  for each row execute function public.forbid_ledger_change();
create trigger cash_transactions_no_truncate
  before truncate on public.cash_transactions
  for each statement execute function public.forbid_ledger_change();
create trigger cash_allocations_no_update_delete
  before update or delete on public.cash_transaction_allocations
  for each row execute function public.forbid_ledger_change();
create trigger cash_allocations_no_truncate
  before truncate on public.cash_transaction_allocations
  for each statement execute function public.forbid_ledger_change();

-- ---------------------------------------------------------------------------
-- Fungsi saldo, status sesi, dan helper internal
-- ---------------------------------------------------------------------------
-- Saldo internal (tanpa otorisasi): hanya untuk fungsi SECURITY DEFINER lain.
create function public._fund_balance(p_fund uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case when ct.direction = 'in' then a.amount else -a.amount end), 0)
  from public.cash_transaction_allocations a
  join public.cash_transactions ct on ct.id = a.cash_transaction_id
  where a.fund_source_id = p_fund;
$$;

-- Saldo untuk klien: null bila pemanggil tidak berhak melihat sumber dana itu.
-- Dana bersama dipakai lintas organisasi, jadi saldonya dihitung dari seluruh alokasi (bukan hanya yang terlihat RLS).
create function public.fund_balance(p_fund uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from public.fund_sources where id = p_fund;
  if not found then
    return null;
  end if;
  if not (case when v_org is null then public.can_see_shared_finance() else public.can_see_finance(v_org) end) then
    return null;
  end if;
  return public._fund_balance(p_fund);
end;
$$;

-- Status sesi kas untuk semua anggota organisasi (kasir perlu tahu, tanpa melihat saldo).
create function public.current_session_status(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions;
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
    return jsonb_build_object('status', 'closed', 'session_id', null, 'opened_at', null);
  end if;
  return jsonb_build_object('status', 'open', 'session_id', v_session.id, 'opened_at', v_session.opened_at);
end;
$$;

create function public._valid_money(p_amount numeric)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_amount is not null and p_amount > 0 and p_amount = round(p_amount, 2)
    and p_amount <= 999999999999.99;
$$;

-- Memastikan pemanggil boleh menulis keuangan di organisasi; mengembalikan id sesi terbuka (dikunci FOR SHARE).
create function public._finance_write_session(p_org uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.can_view_org(p_org) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if not public.has_perm(p_org, 'finance.record') then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  select id into v_session from public.cash_sessions
   where organization_id = p_org and status = 'open' for share;
  if v_session is null then
    raise exception 'SESSION_CLOSED' using errcode = 'PT409';
  end if;
  return v_session;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS dan hak akses tabel
-- ---------------------------------------------------------------------------
alter table public.cash_sessions enable row level security;
alter table public.cash_sessions force row level security;
alter table public.fund_sources enable row level security;
alter table public.fund_sources force row level security;
alter table public.expense_categories enable row level security;
alter table public.expense_categories force row level security;
alter table public.cash_transactions enable row level security;
alter table public.cash_transactions force row level security;
alter table public.cash_transaction_allocations enable row level security;
alter table public.cash_transaction_allocations force row level security;

create policy cash_sessions_select on public.cash_sessions
  for select to authenticated
  using (public.can_see_finance(organization_id) or public.has_perm(organization_id, 'cash.count'));

create policy fund_sources_select on public.fund_sources
  for select to authenticated
  using (case when organization_id is null then public.can_see_shared_finance()
              else public.can_see_finance(organization_id) end);

create policy expense_categories_select on public.expense_categories
  for select to authenticated using (public.is_active_user());
create policy expense_categories_insert on public.expense_categories
  for insert to authenticated with check (public.is_super_admin());
create policy expense_categories_update on public.expense_categories
  for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy cash_transactions_select on public.cash_transactions
  for select to authenticated using (public.can_see_finance(organization_id));

create policy cash_allocations_select on public.cash_transaction_allocations
  for select to authenticated
  using (exists (select 1 from public.cash_transactions ct where ct.id = cash_transaction_id));

revoke all on public.cash_sessions, public.fund_sources, public.expense_categories,
  public.cash_transactions, public.cash_transaction_allocations from public, anon, authenticated;
grant select on public.cash_sessions, public.fund_sources, public.expense_categories,
  public.cash_transactions, public.cash_transaction_allocations to authenticated;
grant insert (name, sort_order) on public.expense_categories to authenticated;
grant update (name, is_active, sort_order) on public.expense_categories to authenticated;

-- Audit perubahan kategori pengeluaran
create function public.audit_expense_categories_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('expense_category.create', null, 'expense_category', new.id::text, null,
      jsonb_build_object('name', new.name, 'is_active', new.is_active, 'sort_order', new.sort_order));
  elsif new.name is distinct from old.name or new.is_active is distinct from old.is_active
     or new.sort_order is distinct from old.sort_order then
    perform public.write_audit('expense_category.update', null, 'expense_category', new.id::text,
      jsonb_build_object('name', old.name, 'is_active', old.is_active, 'sort_order', old.sort_order),
      jsonb_build_object('name', new.name, 'is_active', new.is_active, 'sort_order', new.sort_order));
  end if;
  return new;
end;
$$;
create trigger expense_categories_audit
  after insert or update on public.expense_categories
  for each row execute function public.audit_expense_categories_change();

-- ---------------------------------------------------------------------------
-- View (security_invoker)
-- ---------------------------------------------------------------------------
create view public.v_fund_balances with (security_invoker = true) as
select fs.id as fund_source_id, fs.organization_id, fs.source_type, fs.name, fs.is_active,
       public.fund_balance(fs.id) as balance
from public.fund_sources fs;

create view public.v_cash_transactions with (security_invoker = true) as
select ct.id, ct.organization_id, ct.cash_session_id, ct.kind, ct.direction, ct.amount, ct.occurred_on,
       ct.expense_category_id, ec.name as expense_category_name, ct.description, ct.transaction_id,
       ct.reverses_id, ct.receipt_path, ct.created_by,
       public.display_name(ct.created_by) as created_by_name, ct.created_at,
       exists (select 1 from public.cash_transactions r where r.reverses_id = ct.id) as is_reversed
from public.cash_transactions ct
left join public.expense_categories ec on ec.id = ct.expense_category_id;

revoke all on public.v_fund_balances, public.v_cash_transactions from public, anon, authenticated;
grant select on public.v_fund_balances, public.v_cash_transactions to authenticated;

-- ---------------------------------------------------------------------------
-- RPC open_cash_session (hanya Super Admin) [CASH-3, D-009]
-- ---------------------------------------------------------------------------
create function public.open_cash_session(p_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_opening numeric(14, 2);
  v_row public.cash_sessions;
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

  select coalesce((
    select s.counted_cash from public.cash_sessions s
     where s.organization_id = p_organization_id and s.status = 'closed'
     order by s.closed_at desc, s.opened_at desc limit 1
  ), 0) into v_opening;

  begin
    insert into public.cash_sessions (organization_id, opening_balance, opened_by)
    values (p_organization_id, v_opening, v_uid)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'SESSION_ALREADY_OPEN' using errcode = 'PT409';
  end;

  perform public.write_audit('cash.open', p_organization_id, 'cash_session', v_row.id::text, null,
    jsonb_build_object('opening_balance', v_row.opening_balance));

  return jsonb_build_object('session_id', v_row.id, 'organization_id', v_row.organization_id,
                            'opening_balance', v_row.opening_balance, 'opened_at', v_row.opened_at);
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC record_income [FIN-1, FIN-3]
-- ---------------------------------------------------------------------------
create function public.record_income(
  p_organization_id uuid,
  p_fund_source_id uuid,
  p_amount numeric,
  p_occurred_on date,
  p_description text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_session uuid;
  v_fund public.fund_sources;
  v_desc text := btrim(coalesce(p_description, ''));
  v_ct uuid;
begin
  v_session := public._finance_write_session(p_organization_id);

  if not public._valid_money(p_amount) then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'amount';
  end if;
  if p_occurred_on is null or p_occurred_on > ((now() at time zone 'Asia/Jakarta')::date + 1) then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'occurred_on';
  end if;
  if length(v_desc) < 3 or length(v_desc) > 500 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'description';
  end if;

  select * into v_fund from public.fund_sources where id = p_fund_source_id for update;
  if not found
     or not v_fund.is_active
     or v_fund.source_type not in ('initial_capital', 'additional_funds', 'other_income')
     or (v_fund.organization_id is not null and v_fund.organization_id <> p_organization_id) then
    raise exception 'FUND_NOT_ALLOWED' using errcode = 'PT400';
  end if;
  if v_fund.organization_id is null and not public.can_use_shared_funds() then
    raise exception 'FORBIDDEN' using errcode = 'PT403', detail = 'shared_fund';
  end if;

  insert into public.cash_transactions
    (organization_id, cash_session_id, kind, direction, amount, occurred_on, description, created_by)
  values
    (p_organization_id, v_session, 'income', 'in', p_amount, p_occurred_on, v_desc, v_uid)
  returning id into v_ct;
  insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount)
  values (v_ct, p_fund_source_id, p_amount);

  perform public.write_audit('finance.income', p_organization_id, 'cash_transaction', v_ct::text, null,
    jsonb_build_object('fund_source_id', p_fund_source_id, 'source_type', v_fund.source_type,
                       'amount', p_amount, 'occurred_on', p_occurred_on, 'description', v_desc));

  return jsonb_build_object('cash_transaction_id', v_ct, 'fund_source_id', p_fund_source_id,
                            'amount', p_amount, 'fund_balance_after', public._fund_balance(p_fund_source_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC record_expense: multi sumber dana, atomik [FIN-5, FUND-3..FUND-6]
-- ---------------------------------------------------------------------------
create function public.record_expense(
  p_organization_id uuid,
  p_occurred_on date,
  p_expense_category_id uuid,
  p_description text,
  p_amount numeric,
  p_allocations jsonb,
  p_receipt_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_session uuid;
  v_desc text := btrim(coalesce(p_description, ''));
  v_item jsonb;
  v_ids uuid[] := '{}';
  v_amounts numeric[] := '{}';
  v_fid uuid;
  v_amt numeric;
  v_sum numeric := 0;
  v_fund public.fund_sources;
  v_ct uuid;
  v_shared boolean := false;
  v_out jsonb := '[]'::jsonb;
  i integer;
begin
  v_session := public._finance_write_session(p_organization_id);

  if not public._valid_money(p_amount) then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'amount';
  end if;
  if p_occurred_on is null or p_occurred_on > ((now() at time zone 'Asia/Jakarta')::date + 1) then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'occurred_on';
  end if;
  if length(v_desc) < 3 or length(v_desc) > 500 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'description';
  end if;
  if not exists (select 1 from public.expense_categories c where c.id = p_expense_category_id and c.is_active) then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'expense_category_id';
  end if;
  if p_receipt_path is not null and (p_receipt_path not like p_organization_id::text || '/%' or length(p_receipt_path) > 300) then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'receipt_path';
  end if;

  -- Parsing alokasi (tanpa cast liar yang bocor sebagai error teknis).
  if p_allocations is null or jsonb_typeof(p_allocations) <> 'array'
     or jsonb_array_length(p_allocations) < 1 or jsonb_array_length(p_allocations) > 10 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'allocations';
  end if;
  for v_item in select * from jsonb_array_elements(p_allocations) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'allocations';
    end if;
    begin
      v_fid := (v_item ->> 'fund_source_id')::uuid;
      v_amt := (v_item ->> 'amount')::numeric;
    exception when others then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'allocations';
    end;
    if v_fid is null or not public._valid_money(v_amt) or v_fid = any (v_ids) then
      raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'allocations';
    end if;
    v_ids := v_ids || v_fid;
    v_amounts := v_amounts || v_amt;
    v_sum := v_sum + v_amt;
  end loop;

  if v_sum <> p_amount then
    raise exception 'ALLOCATION_MISMATCH' using errcode = 'PT400';
  end if;

  -- Kunci seluruh sumber dana berurutan (cegah deadlock) sebelum membaca saldo.
  perform 1 from public.fund_sources where id = any (v_ids) order by id for update;
  if (select count(*) from public.fund_sources where id = any (v_ids)) <> array_length(v_ids, 1) then
    raise exception 'FUND_NOT_ALLOWED' using errcode = 'PT400';
  end if;

  for i in 1 .. array_length(v_ids, 1) loop
    select * into v_fund from public.fund_sources where id = v_ids[i];
    if not v_fund.is_active
       or v_fund.source_type = 'cash_variance'
       or (v_fund.organization_id is not null and v_fund.organization_id <> p_organization_id) then
      raise exception 'FUND_NOT_ALLOWED' using errcode = 'PT400';
    end if;
    if v_fund.organization_id is null then
      v_shared := true;
    end if;
    if public._fund_balance(v_ids[i]) < v_amounts[i] then
      raise exception 'INSUFFICIENT_FUND' using errcode = 'PT409', detail = v_ids[i]::text;
    end if;
  end loop;
  if v_shared and not public.can_use_shared_funds() then
    raise exception 'FORBIDDEN' using errcode = 'PT403', detail = 'shared_fund';
  end if;

  insert into public.cash_transactions
    (organization_id, cash_session_id, kind, direction, amount, occurred_on, expense_category_id,
     description, receipt_path, created_by)
  values
    (p_organization_id, v_session, 'expense', 'out', p_amount, p_occurred_on, p_expense_category_id,
     v_desc, p_receipt_path, v_uid)
  returning id into v_ct;

  for i in 1 .. array_length(v_ids, 1) loop
    insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount)
    values (v_ct, v_ids[i], v_amounts[i]);
    v_out := v_out || jsonb_build_object('fund_source_id', v_ids[i], 'amount', v_amounts[i],
                                         'fund_balance_after', public._fund_balance(v_ids[i]));
  end loop;

  perform public.write_audit('finance.expense', p_organization_id, 'cash_transaction', v_ct::text, null,
    jsonb_build_object('amount', p_amount, 'occurred_on', p_occurred_on,
                       'expense_category_id', p_expense_category_id, 'description', v_desc,
                       'allocations', (select jsonb_agg(jsonb_build_object('fund_source_id', f, 'amount', a))
                                       from unnest(v_ids, v_amounts) as t (f, a))));

  return jsonb_build_object('cash_transaction_id', v_ct, 'amount', p_amount, 'allocations', v_out);
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC reverse_cash_transaction (income atau expense) [FIN-9, BR-7]
-- ---------------------------------------------------------------------------
create function public.reverse_cash_transaction(p_cash_transaction_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target public.cash_transactions;
  v_session uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_kind public.cash_kind;
  v_direction public.cash_direction;
  v_alloc record;
  v_shared boolean;
  v_new uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  select * into v_target from public.cash_transactions where id = p_cash_transaction_id;
  if not found or not public.can_view_org(v_target.organization_id) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if not public.has_perm(v_target.organization_id, 'finance.record') then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if v_target.kind not in ('income', 'expense') then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'kind';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'reason';
  end if;
  if exists (select 1 from public.cash_transactions r where r.reverses_id = v_target.id) then
    raise exception 'ALREADY_REVERSED' using errcode = 'PT409';
  end if;

  select id into v_session from public.cash_sessions
   where organization_id = v_target.organization_id and status = 'open' for share;
  if v_session is null then
    raise exception 'SESSION_CLOSED' using errcode = 'PT409';
  end if;

  -- Kunci sumber dana terkait berurutan, lalu periksa hak dana bersama dan saldo.
  perform 1 from public.fund_sources
   where id in (select fund_source_id from public.cash_transaction_allocations where cash_transaction_id = v_target.id)
   order by id for update;
  select bool_or(f.organization_id is null) into v_shared
    from public.cash_transaction_allocations a join public.fund_sources f on f.id = a.fund_source_id
   where a.cash_transaction_id = v_target.id;
  if coalesce(v_shared, false) and not public.can_use_shared_funds() then
    raise exception 'FORBIDDEN' using errcode = 'PT403', detail = 'shared_fund';
  end if;

  if v_target.kind = 'income' then
    -- Membalik pemasukan mengurangi saldo; tidak boleh membuatnya negatif.
    for v_alloc in
      select a.fund_source_id, a.amount from public.cash_transaction_allocations a
       where a.cash_transaction_id = v_target.id
    loop
      if public._fund_balance(v_alloc.fund_source_id) < v_alloc.amount then
        raise exception 'INSUFFICIENT_FUND' using errcode = 'PT409', detail = v_alloc.fund_source_id::text;
      end if;
    end loop;
    v_kind := 'income_reversal';
    v_direction := 'out';
  else
    v_kind := 'expense_reversal';
    v_direction := 'in';
  end if;

  begin
    insert into public.cash_transactions
      (organization_id, cash_session_id, kind, direction, amount, occurred_on, description, reverses_id, created_by)
    values
      (v_target.organization_id, v_session, v_kind, v_direction, v_target.amount,
       (now() at time zone 'Asia/Jakarta')::date, v_reason, v_target.id, v_uid)
    returning id into v_new;
  exception when unique_violation then
    raise exception 'ALREADY_REVERSED' using errcode = 'PT409';
  end;

  insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount)
  select v_new, a.fund_source_id, a.amount
    from public.cash_transaction_allocations a where a.cash_transaction_id = v_target.id;

  perform public.write_audit('finance.reverse', v_target.organization_id, 'cash_transaction', v_new::text,
    jsonb_build_object('reverses_id', v_target.id, 'kind', v_target.kind, 'amount', v_target.amount),
    jsonb_build_object('kind', v_kind, 'reason', v_reason));

  return jsonb_build_object('reversal_id', v_new, 'reverses_id', v_target.id, 'amount', v_target.amount);
end;
$$;

-- ---------------------------------------------------------------------------
-- Storage: bucket privat receipts (nota). Bukti tidak dapat diubah atau dihapus klien.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy receipts_select on storage.objects
  for select to authenticated
  using (bucket_id = 'receipts' and public.can_see_finance(public.path_org(name)));

create policy receipts_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
    and public.path_org(name) is not null
    and public.has_perm(public.path_org(name), 'finance.record')
  );

-- ---------------------------------------------------------------------------
-- Hak eksekusi fungsi
-- ---------------------------------------------------------------------------
revoke execute on function
  public.can_see_finance(uuid), public.can_see_shared_finance(), public.can_use_shared_funds(),
  public.fund_balance(uuid), public.current_session_status(uuid),
  public.open_cash_session(uuid), public.record_income(uuid, uuid, numeric, date, text),
  public.record_expense(uuid, date, uuid, text, numeric, jsonb, text),
  public.reverse_cash_transaction(uuid, text),
  public._fund_balance(uuid), public._valid_money(numeric), public._finance_write_session(uuid),
  public.validate_cash_reversal(), public.validate_cash_allocation(), public.check_cash_allocation_sum(),
  public.audit_expense_categories_change()
  from public, anon;
-- Fungsi bantu dipanggil dalam kebijakan RLS dan RPC: perlu hak authenticated.
grant execute on function
  public.can_see_finance(uuid), public.can_see_shared_finance(), public.can_use_shared_funds(),
  public.fund_balance(uuid), public.current_session_status(uuid),
  public.open_cash_session(uuid), public.record_income(uuid, uuid, numeric, date, text),
  public.record_expense(uuid, date, uuid, text, numeric, jsonb, text),
  public.reverse_cash_transaction(uuid, text)
  to authenticated;
