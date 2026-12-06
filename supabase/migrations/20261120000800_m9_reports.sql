-- Milestone 9: laporan (RPT-1..RPT-9). Semua fungsi baca-saja, SECURITY DEFINER dengan otorisasi eksplisit.
-- Akses: Super Admin (termasuk gabungan, p_org null) atau pemegang report.view di organisasi;
-- bagian keuangan juga butuh finance.view/finance.record. Rentang maksimum 366 hari.
-- Dana bersama dihitung sekali (pengeluaran milik organisasi pencatat; saldo dana bersama tampil sekali) [A-6, D-012].

create function public._report_scope(p_org uuid, p_need_finance boolean)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if p_org is null then
    if not public.is_super_admin() then
      raise exception 'FORBIDDEN' using errcode = 'PT403';
    end if;
    return;
  end if;
  if not public.can_view_org(p_org) then
    raise exception 'NOT_FOUND' using errcode = 'PT404';
  end if;
  if not public.has_perm(p_org, 'report.view') then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if p_need_finance and not public.can_see_finance(p_org) then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
end;
$$;

create function public._report_range_ok(p_from timestamptz, p_to timestamptz)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_from >= p_to or p_to - p_from > interval '366 days' then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'range';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Laporan penjualan [RPT-1]
-- ---------------------------------------------------------------------------
create function public.report_sales(p_org uuid, p_from timestamptz, p_to timestamptz)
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
    'items_sold', coalesce((select sum(i.quantity) from public.transaction_items i join public.transactions t2 on t2.id = i.transaction_id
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
          from public.transaction_items i join public.transactions t on t.id = i.transaction_id
         where t.status = 'completed' and (p_org is null or t.organization_id = p_org)
           and t.created_at >= p_from and t.created_at < p_to
         group by i.product_name order by sum(i.quantity) desc, i.product_name limit 20) b;

  select coalesce(jsonb_agg(jsonb_build_object('category', cat, 'qty', qty, 'revenue', revenue) order by revenue desc), '[]'::jsonb) into v_cat
  from (select coalesce(c.name, 'Tanpa kategori') cat, sum(i.quantity) qty, sum(i.subtotal) revenue
          from public.transaction_items i
          join public.transactions t on t.id = i.transaction_id
          join public.products p on p.id = i.product_id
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

-- ---------------------------------------------------------------------------
-- Laporan keuangan, pengeluaran, dan arus kas [RPT-2, RPT-3, RPT-4]
-- Periode memakai occurred_on (tanggal kalender WIB).
-- ---------------------------------------------------------------------------
create function public.report_finance(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_income jsonb; v_exp_cat jsonb; v_exp_fund jsonb; v_exp_list jsonb; v_funds jsonb; v_sessions jsonb;
  v_sales_net numeric; v_exp_net numeric; v_variance numeric;
begin
  perform public._report_scope(p_org, true);
  perform public._report_range_ok(p_from::timestamptz, (p_to + 1)::timestamptz);

  select coalesce(sum(case ct.kind when 'sale' then ct.amount when 'sale_void' then -ct.amount else 0 end), 0),
         coalesce(sum(case ct.kind when 'expense' then ct.amount when 'expense_reversal' then -ct.amount else 0 end), 0),
         coalesce(sum(case when ct.kind = 'count_adjustment' then case when ct.direction = 'in' then ct.amount else -ct.amount end else 0 end), 0)
    into v_sales_net, v_exp_net, v_variance
    from public.cash_transactions ct
   where (p_org is null or ct.organization_id = p_org) and ct.occurred_on between p_from and p_to;

  -- Pemasukan per jenis sumber dana (modal, dana tambahan, pemasukan lain) TERPISAH dari penjualan.
  select coalesce(jsonb_agg(jsonb_build_object('source_type', st, 'net', net) order by st), '[]'::jsonb) into v_income
  from (select f.source_type::text st,
               sum(case ct.kind when 'income' then a.amount when 'income_reversal' then -a.amount end) net
          from public.cash_transactions ct
          join public.cash_transaction_allocations a on a.cash_transaction_id = ct.id
          join public.fund_sources f on f.id = a.fund_source_id
         where ct.kind in ('income', 'income_reversal') and (p_org is null or ct.organization_id = p_org)
           and ct.occurred_on between p_from and p_to group by 1) x;

  select coalesce(jsonb_agg(jsonb_build_object('category', cat, 'net', net) order by net desc), '[]'::jsonb) into v_exp_cat
  from (select coalesce(ec.name, 'Tanpa kategori') cat,
               sum(case ct.kind when 'expense' then ct.amount else -ct.amount end) net
          from public.cash_transactions ct
          left join public.cash_transactions o on o.id = ct.reverses_id
          left join public.expense_categories ec on ec.id = coalesce(ct.expense_category_id, o.expense_category_id)
         where ct.kind in ('expense', 'expense_reversal') and (p_org is null or ct.organization_id = p_org)
           and ct.occurred_on between p_from and p_to group by 1) x;

  select coalesce(jsonb_agg(jsonb_build_object('fund', fund, 'source_type', st, 'net', net) order by net desc), '[]'::jsonb) into v_exp_fund
  from (select f.name fund, f.source_type::text st,
               sum(case ct.kind when 'expense' then a.amount else -a.amount end) net
          from public.cash_transactions ct
          join public.cash_transaction_allocations a on a.cash_transaction_id = ct.id
          join public.fund_sources f on f.id = a.fund_source_id
         where ct.kind in ('expense', 'expense_reversal') and (p_org is null or ct.organization_id = p_org)
           and ct.occurred_on between p_from and p_to group by 1, 2) x;

  select coalesce(jsonb_agg(jsonb_build_object('occurred_on', occurred_on, 'category', cat, 'description', description,
                            'amount', amount, 'reversed', reversed, 'created_by_name', who) order by occurred_on desc, created_at desc), '[]'::jsonb)
    into v_exp_list
  from (select ct.occurred_on, ct.created_at, ec.name cat, ct.description, ct.amount,
               exists (select 1 from public.cash_transactions r where r.reverses_id = ct.id) reversed,
               public.display_name(ct.created_by) who
          from public.cash_transactions ct left join public.expense_categories ec on ec.id = ct.expense_category_id
         where ct.kind = 'expense' and (p_org is null or ct.organization_id = p_org)
           and ct.occurred_on between p_from and p_to order by ct.occurred_on desc, ct.created_at desc limit 200) x;

  -- Saldo sumber dana saat ini; dana bersama muncul satu kali.
  select coalesce(jsonb_agg(jsonb_build_object('name', f.name, 'source_type', f.source_type, 'shared', f.organization_id is null,
                            'balance', public._fund_balance(f.id)) order by f.name), '[]'::jsonb) into v_funds
    from public.fund_sources f where p_org is null or f.organization_id = p_org or f.organization_id is null;

  select coalesce(jsonb_agg(jsonb_build_object('session_id', s.id, 'status', s.status, 'opened_at', s.opened_at,
                            'closed_at', s.closed_at, 'opening_balance', s.opening_balance,
                            'system_balance', coalesce(s.system_balance_at_close, public._session_balance(s.id)),
                            'counted_cash', s.counted_cash, 'difference', s.difference) order by s.opened_at desc), '[]'::jsonb)
    into v_sessions
    from (select * from public.cash_sessions x where (p_org is null or x.organization_id = p_org)
             -- Tanggal laporan adalah tanggal kalender WIB: batasnya harus tengah malam WIB, bukan UTC.
             and x.opened_at < ((p_to + 1)::timestamp at time zone 'Asia/Jakarta')
             and coalesce(x.closed_at, now()) >= (p_from::timestamp at time zone 'Asia/Jakarta')
           order by x.opened_at desc limit 100) s;

  return jsonb_build_object('sales_net', v_sales_net, 'expenses_net', v_exp_net,
    'operating_result', v_sales_net - v_exp_net, 'cash_variance', v_variance,
    'income_by_type', v_income, 'expenses_by_category', v_exp_cat, 'expenses_by_fund', v_exp_fund,
    'expenses', v_exp_list, 'fund_balances', v_funds, 'sessions', v_sessions);
end;
$$;

-- ---------------------------------------------------------------------------
-- Laporan inventori [RPT-5]
-- ---------------------------------------------------------------------------
create function public.report_inventory(p_org uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items jsonb; v_moves jsonb; v_deficit jsonb;
begin
  perform public._report_scope(p_org, false);
  perform public._report_range_ok(p_from, p_to);

  select coalesce(jsonb_agg(jsonb_build_object('product_name', name, 'organization', code, 'stock_qty', stock_qty,
                            'threshold', thr, 'status', status, 'is_active', is_active) order by code, name), '[]'::jsonb) into v_items
  from (select p.name, o.code, p.stock_qty, p.is_active,
               coalesce(p.low_stock_threshold, public.stock_threshold_default()) thr,
               case when p.stock_qty <= 0 then 'out'
                    when coalesce(p.low_stock_threshold, public.stock_threshold_default()) is not null
                         and p.stock_qty <= coalesce(p.low_stock_threshold, public.stock_threshold_default()) then 'low'
                    else 'available' end status
          from public.products p join public.organizations o on o.id = p.organization_id
         where p_org is null or p.organization_id = p_org) x;

  select coalesce(jsonb_agg(jsonb_build_object('movement_type', mt, 'qty', qty, 'count', n) order by mt), '[]'::jsonb) into v_moves
  from (select m.movement_type::text mt, sum(m.quantity_delta) qty, count(*) n
          from public.stock_movements m
         where (p_org is null or m.organization_id = p_org) and m.created_at >= p_from and m.created_at < p_to
         group by 1) x;

  select coalesce(jsonb_agg(jsonb_build_object('product_name', p.name, 'stock_qty', p.stock_qty)), '[]'::jsonb) into v_deficit
    from public.products p where (p_org is null or p.organization_id = p_org) and p.stock_qty < 0;

  return jsonb_build_object('items', v_items, 'movement_totals', v_moves, 'deficits', v_deficit);
end;
$$;

revoke execute on function
  public._report_scope(uuid, boolean), public._report_range_ok(timestamptz, timestamptz),
  public.report_sales(uuid, timestamptz, timestamptz), public.report_finance(uuid, date, date),
  public.report_inventory(uuid, timestamptz, timestamptz)
  from public, anon;
grant execute on function
  public.report_sales(uuid, timestamptz, timestamptz), public.report_finance(uuid, date, date),
  public.report_inventory(uuid, timestamptz, timestamptz)
  to authenticated;
