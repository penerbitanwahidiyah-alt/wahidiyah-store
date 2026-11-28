-- Milestone 8: tutup kas, hitung uang fisik, arus kas, dashboard (CASH-1..CASH-10, D-009, D-011, A-1, A-2).
-- Selisih kas fisik dicatat sebagai count_adjustment ke sumber dana sistem cash_variance (D-011).

-- Saldo sistem sebuah sesi = saldo awal + masuk - keluar (semua mutasi sesi itu, milik organisasi sesi).
create function public._session_balance(p_session uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select s.opening_balance + coalesce((
    select sum(case when ct.direction = 'in' then ct.amount else -ct.amount end)
    from public.cash_transactions ct
    where ct.cash_session_id = s.id and ct.organization_id = s.organization_id), 0)
  from public.cash_sessions s where s.id = p_session;
$$;

-- View sesi dengan nama pelaku (display_name hanya membuka nama yang boleh dilihat pemanggil).
create view public.v_cash_sessions with (security_invoker = true) as
select s.id, s.organization_id, s.status, s.opening_balance, s.opened_at,
       public.display_name(s.opened_by) as opened_by_name,
       s.counted_cash, s.counted_at, public.display_name(s.counted_by) as counted_by_name,
       s.system_balance_at_close, s.difference, s.closed_at,
       public.display_name(s.closed_by) as closed_by_name, s.close_note
from public.cash_sessions s;
revoke all on public.v_cash_sessions from public, anon, authenticated;
grant select on public.v_cash_sessions to authenticated;

-- ---------------------------------------------------------------------------
-- submit_cash_count [CASH-5, A-1]: petugas berizin cash.count (atau Super Admin) mengirim uang fisik.
-- ---------------------------------------------------------------------------
create function public.submit_cash_count(p_session_id uuid, p_counted_cash numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_session public.cash_sessions;
  v_system numeric;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  select * into v_session from public.cash_sessions where id = p_session_id;
  if not found or not public.can_view_org(v_session.organization_id) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if not (public.is_super_admin() or public.has_perm(v_session.organization_id, 'cash.count')) then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if p_counted_cash is null or p_counted_cash < 0 or p_counted_cash <> round(p_counted_cash, 2)
     or p_counted_cash > 999999999999.99 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'counted_cash';
  end if;

  select * into v_session from public.cash_sessions where id = p_session_id for update;
  if v_session.status <> 'open' then
    raise exception 'SESSION_CLOSED' using errcode = 'PT409';
  end if;

  update public.cash_sessions
     set counted_cash = p_counted_cash, counted_by = v_uid, counted_at = now()
   where id = p_session_id;
  v_system := public._session_balance(p_session_id);

  perform public.write_audit('cash.count', v_session.organization_id, 'cash_session', p_session_id::text,
    jsonb_build_object('counted_cash', v_session.counted_cash),
    jsonb_build_object('counted_cash', p_counted_cash, 'system_balance', v_system));

  return jsonb_build_object('session_id', p_session_id, 'counted_cash', p_counted_cash,
                            'system_balance', v_system, 'difference_preview', p_counted_cash - v_system);
end;
$$;

-- ---------------------------------------------------------------------------
-- close_cash_session (hanya Super Admin) [CASH-3, CASH-5, CASH-6, D-009]
-- ---------------------------------------------------------------------------
create function public.close_cash_session(p_session_id uuid, p_close_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_session public.cash_sessions;
  v_note text := nullif(btrim(coalesce(p_close_note, '')), '');
  v_system numeric;
  v_diff numeric;
  v_fund uuid;
  v_ct uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.is_super_admin() then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'close_note';
  end if;

  -- FOR UPDATE menunggu penjualan dan pencatatan yang sedang berjalan (mereka menahan FOR SHARE).
  select * into v_session from public.cash_sessions where id = p_session_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if v_session.status <> 'open' then
    raise exception 'SESSION_CLOSED' using errcode = 'PT409', detail = 'already_closed';
  end if;
  if v_session.counted_cash is null then
    raise exception 'COUNT_REQUIRED' using errcode = 'PT409';
  end if;

  v_system := public._session_balance(v_session.id);
  v_diff := v_session.counted_cash - v_system;

  if v_diff <> 0 then
    select id into v_fund from public.fund_sources
     where organization_id = v_session.organization_id and source_type = 'cash_variance';
    insert into public.cash_transactions
      (organization_id, cash_session_id, kind, direction, amount, occurred_on, description, created_by)
    values
      (v_session.organization_id, v_session.id, 'count_adjustment',
       case when v_diff > 0 then 'in'::public.cash_direction else 'out'::public.cash_direction end,
       abs(v_diff), (now() at time zone 'Asia/Jakarta')::date,
       'Selisih kas saat tutup kas' || coalesce(': ' || v_note, ''), v_uid)
    returning id into v_ct;
    insert into public.cash_transaction_allocations (cash_transaction_id, fund_source_id, amount)
    values (v_ct, v_fund, abs(v_diff));
  end if;

  update public.cash_sessions
     set status = 'closed', system_balance_at_close = v_system, difference = v_diff,
         closed_by = v_uid, closed_at = now(), close_note = v_note
   where id = v_session.id;

  perform public.write_audit('cash.close', v_session.organization_id, 'cash_session', v_session.id::text, null,
    jsonb_build_object('system_balance', v_system, 'counted_cash', v_session.counted_cash,
                       'difference', v_diff, 'close_note', v_note));

  return jsonb_build_object('session_id', v_session.id, 'system_balance', v_system,
                            'counted_cash', v_session.counted_cash, 'difference', v_diff,
                            'adjustment_cash_transaction_id', v_ct, 'closed_at', now());
end;
$$;

-- ---------------------------------------------------------------------------
-- cash_flow_summary [CASH-1, CASH-2, CASH-10]: arus kas satu sesi (default: sesi terbuka, atau terakhir).
-- Hasil operasional = penjualan bersih - pengeluaran bersih; modal, dana tambahan, pemasukan lain,
-- dan selisih kas TIDAK termasuk.
-- ---------------------------------------------------------------------------
create function public.cash_flow_summary(p_organization_id uuid, p_session_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions;
  v_by jsonb;
  v_in numeric := 0;
  v_out numeric := 0;
  v_sale numeric; v_sale_void numeric; v_expense numeric; v_expense_rev numeric;
  v_income numeric; v_income_rev numeric; v_adj_in numeric; v_adj_out numeric;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.can_view_org(p_organization_id) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if not public.can_see_finance(p_organization_id) then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;

  if p_session_id is not null then
    select * into v_session from public.cash_sessions
     where id = p_session_id and organization_id = p_organization_id;
  else
    select * into v_session from public.cash_sessions
     where organization_id = p_organization_id
     order by (status = 'open') desc, opened_at desc limit 1;
  end if;
  if not found then
    return null;
  end if;

  select coalesce(jsonb_object_agg(k, total), '{}'::jsonb) into v_by from (
    select ct.kind::text || ':' || ct.direction::text as k, sum(ct.amount) as total
    from public.cash_transactions ct
    where ct.cash_session_id = v_session.id and ct.organization_id = v_session.organization_id
    group by ct.kind, ct.direction) t;

  v_sale := coalesce((v_by ->> 'sale:in')::numeric, 0);
  v_sale_void := coalesce((v_by ->> 'sale_void:out')::numeric, 0);
  v_expense := coalesce((v_by ->> 'expense:out')::numeric, 0);
  v_expense_rev := coalesce((v_by ->> 'expense_reversal:in')::numeric, 0);
  v_income := coalesce((v_by ->> 'income:in')::numeric, 0);
  v_income_rev := coalesce((v_by ->> 'income_reversal:out')::numeric, 0);
  v_adj_in := coalesce((v_by ->> 'count_adjustment:in')::numeric, 0);
  v_adj_out := coalesce((v_by ->> 'count_adjustment:out')::numeric, 0);
  v_in := v_sale + v_expense_rev + v_income + v_adj_in;
  v_out := v_expense + v_sale_void + v_income_rev + v_adj_out;

  return jsonb_build_object(
    'session', jsonb_build_object(
      'id', v_session.id, 'status', v_session.status, 'opened_at', v_session.opened_at,
      'closed_at', v_session.closed_at, 'opening_balance', v_session.opening_balance,
      'counted_cash', v_session.counted_cash, 'system_balance_at_close', v_session.system_balance_at_close,
      'difference', v_session.difference),
    'inflow', jsonb_build_object('sales', v_sale, 'income', v_income,
                                 'expense_reversal', v_expense_rev, 'count_adjustment', v_adj_in, 'total', v_in),
    'outflow', jsonb_build_object('expense', v_expense, 'sale_void', v_sale_void,
                                  'income_reversal', v_income_rev, 'count_adjustment', v_adj_out, 'total', v_out),
    'ending_balance', v_session.opening_balance + v_in - v_out,
    'net_sales', v_sale - v_sale_void,
    'net_expenses', v_expense - v_expense_rev,
    'net_other_income', v_income - v_income_rev,
    'operating_result', (v_sale - v_sale_void) - (v_expense - v_expense_rev)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- dashboard_summary [DASH-1..DASH-7]: invoker, sehingga RLS menentukan data yang terlihat.
-- p_organization_id null = gabungan (hanya Super Admin).
-- ---------------------------------------------------------------------------
create function public.dashboard_summary(p_organization_id uuid, p_from timestamptz, p_to timestamptz)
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
    if not public.is_super_admin() then
      raise exception 'FORBIDDEN' using errcode = 'PT403';
    end if;
    v_finance := true;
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

revoke execute on function
  public._session_balance(uuid), public.submit_cash_count(uuid, numeric),
  public.close_cash_session(uuid, text), public.cash_flow_summary(uuid, uuid),
  public.dashboard_summary(uuid, timestamptz, timestamptz)
  from public, anon;
grant execute on function
  public.submit_cash_count(uuid, numeric), public.close_cash_session(uuid, text),
  public.cash_flow_summary(uuid, uuid), public.dashboard_summary(uuid, timestamptz, timestamptz)
  to authenticated;
