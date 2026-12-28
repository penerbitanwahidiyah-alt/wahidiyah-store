-- Gender pengguna (opsional) dan filter transaksi menurut gender pembuat.
-- Gender hanya atribut profil: tidak dipakai oleh izin apa pun.
-- profiles tetap tanpa hak UPDATE bagi klien; perubahan hanya lewat RPC (Super Admin) atau Edge Function.

alter table public.profiles
  add column gender text
  constraint profiles_gender_valid check (gender in ('male', 'female'));

create function public.set_user_gender(p_user_id uuid, p_gender text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  if (select auth.uid()) is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'PT401';
  end if;
  if not public.is_super_admin() then
    raise exception 'FORBIDDEN' using errcode = 'PT403';
  end if;
  if p_gender is not null and p_gender not in ('male', 'female') then
    raise exception 'VALIDATION_ERROR' using errcode = 'PT400', detail = 'gender';
  end if;

  select gender into v_old from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'PT404', detail = 'user';
  end if;

  if v_old is distinct from p_gender then
    update public.profiles set gender = p_gender where id = p_user_id;
    perform public.write_audit('user.gender', null, 'profile', p_user_id::text,
      jsonb_build_object('gender', v_old), jsonb_build_object('gender', p_gender));
  end if;
  return jsonb_build_object('user_id', p_user_id, 'gender', p_gender);
end;
$$;

revoke all on function public.set_user_gender(uuid, text) from public, anon;
grant execute on function public.set_user_gender(uuid, text) to authenticated;

-- Gender pembuat dibaca langsung dari profil saat ini (tidak disalin ke transaksi).
-- security_invoker: RLS profiles berlaku, jadi hanya Super Admin yang melihat gender orang lain.
-- LEFT JOIN: transaksi tetap tampil walau profil pembuat tidak dapat dibaca.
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
    t.sales_session_id,
    creator.gender as created_by_gender
from public.transactions t
left join public.profiles creator on creator.id = t.created_by;
