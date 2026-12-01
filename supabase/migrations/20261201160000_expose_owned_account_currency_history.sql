create or replace function public.get_my_account_currency_history(p_account_id uuid)
returns table (
  from_currency text,
  to_currency text,
  exchange_rate numeric,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Authentication required.';
  end if;

  if not exists (
    select 1
    from public.bank_accounts a
    where a.id = p_account_id
      and a.user_id = v_user
      and a.is_internal = false
  ) then
    raise exception 'Account not found.';
  end if;

  return query
  select
    btrim(h.from_currency::text),
    btrim(h.to_currency::text),
    h.exchange_rate,
    h.created_at
  from private.bank_account_currency_history h
  where h.account_id = p_account_id
    and h.user_id = v_user
  order by h.created_at asc, h.id asc;
end;
$function$;

revoke all on function public.get_my_account_currency_history(uuid) from public;
revoke all on function public.get_my_account_currency_history(uuid) from anon;
grant execute on function public.get_my_account_currency_history(uuid) to authenticated;
