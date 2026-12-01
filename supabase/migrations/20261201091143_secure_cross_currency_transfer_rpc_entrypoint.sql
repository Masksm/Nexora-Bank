create or replace function private.transfer_funds_with_pin_fx(
  p_from_account_id uuid,p_recipient_account_number text,p_amount_minor bigint,
  p_description text,p_idempotency_key text,p_pin text,p_quote_id uuid default null
)
returns table(transaction_id uuid,reference text,status text,amount_minor bigint,currency text,
 destination_amount_minor bigint,destination_currency text,exchange_rate numeric,recipient_name text)
language plpgsql security definer set search_path=''
as $$
declare
  v_user_id uuid:=auth.uid();
  v_session_id uuid:=nullif(auth.jwt()->>'session_id','')::uuid;
  v_fingerprint text;
  v_device_trusted boolean;
  v_locked boolean:=false;
begin
  if v_user_id is null then raise exception 'Authentication required.'; end if;
  if length(coalesce(p_description,''))>160 then raise exception 'Transfer description is too long.'; end if;
  if not private.check_transaction_pin(v_user_id,p_pin) then
    select coalesce(locked_until>now(),false) into v_locked from public.transaction_pins where user_id=v_user_id;
    return query select null::uuid,null::text,case when v_locked then 'pin_locked' else 'pin_invalid' end,
      0::bigint,''::text,0::bigint,''::text,0::numeric,''::text;
    return;
  end if;
  select s.device_fingerprint,d.is_trusted into v_fingerprint,v_device_trusted
  from public.user_sessions s join public.trusted_devices d
    on d.user_id=s.user_id and d.fingerprint=s.device_fingerprint
  where s.user_id=v_user_id and s.auth_session_id=v_session_id
    and s.revoked_at is null and d.is_blocked=false limit 1;
  if not found then raise exception 'This device session is blocked or could not be verified.'; end if;
  return query select * from private.transfer_funds_fx(
    p_from_account_id,p_recipient_account_number,p_amount_minor,p_description,p_idempotency_key,p_quote_id
  );
end;
$$;
revoke all on function private.transfer_funds_with_pin_fx(uuid,text,bigint,text,text,text,uuid) from public,anon;
grant execute on function private.transfer_funds_with_pin_fx(uuid,text,bigint,text,text,text,uuid) to authenticated;

create or replace function public.transfer_funds_with_pin_fx(
  p_from_account_id uuid,p_recipient_account_number text,p_amount_minor bigint,
  p_description text,p_idempotency_key text,p_pin text,p_quote_id uuid default null
)
returns table(transaction_id uuid,reference text,status text,amount_minor bigint,currency text,
 destination_amount_minor bigint,destination_currency text,exchange_rate numeric,recipient_name text)
language sql security invoker set search_path=''
as $$ select * from private.transfer_funds_with_pin_fx($1,$2,$3,$4,$5,$6,$7) $$;
revoke all on function public.transfer_funds_with_pin_fx(uuid,text,bigint,text,text,text,uuid) from public,anon;
grant execute on function public.transfer_funds_with_pin_fx(uuid,text,bigint,text,text,text,uuid) to authenticated;

create or replace function public.open_currency_account(p_currency character)
returns uuid language plpgsql security invoker set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  raise exception 'Nexora uses one checking account per customer. Change your primary currency from Accounts instead of opening another currency account.';
end;
$$;
revoke all on function public.open_currency_account(character) from public,anon;
grant execute on function public.open_currency_account(character) to authenticated;