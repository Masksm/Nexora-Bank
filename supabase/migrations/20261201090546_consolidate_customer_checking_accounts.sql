
create or replace function private.consolidate_customer_checking_accounts(
  p_primary_account_id uuid,p_quote_ids jsonb,p_pin text
)
returns table(primary_account_id uuid,primary_account_number text,primary_currency text,closed_accounts integer,converted_accounts integer)
language plpgsql security definer set search_path=''
as $$
declare
  v_user uuid:=auth.uid();
  v_primary public.bank_accounts%rowtype;
  v_secondary public.bank_accounts%rowtype;
  v_profile_account uuid;
  v_balance bigint;
  v_destination bigint;
  v_quote_id uuid;
  v_quote public.fx_rate_quotes%rowtype;
  v_source_clear uuid;
  v_destination_clear uuid;
  v_tx uuid;
  v_reference text;
  v_closed integer:=0;
  v_converted integer:=0;
  v_currency text;
begin
  if v_user is null then raise exception 'Authentication required.'; end if;
  if not private.check_transaction_pin(v_user,p_pin) then raise exception 'Incorrect transaction PIN.'; end if;
  select dashboard_account_id into v_profile_account from public.profiles where user_id=v_user for update;
  select * into v_primary from public.bank_accounts
  where id=p_primary_account_id and user_id=v_user and status='active'
    and is_internal=false and account_type='checking' for update;
  if not found then raise exception 'Choose one of your active checking accounts as the primary account.'; end if;
  if v_profile_account is not null and exists(
    select 1 from public.bank_accounts a where a.id=v_profile_account and a.user_id=v_user
      and a.status='active' and a.is_internal=false and a.account_type='checking'
  ) and v_profile_account<>p_primary_account_id then
    raise exception 'Your currently selected overview account must remain your primary account. Change the overview account first if you want a different primary account.';
  end if;

  if (select count(*) from public.bank_accounts a where a.user_id=v_user and a.status='active'
      and a.is_internal=false and a.account_type='checking')<2 then
    raise exception 'You already have only one active checking account.';
  end if;

  if exists(
    select 1 from public.ledger_entries e join public.ledger_transactions t on t.id=e.transaction_id
    join public.bank_accounts a on a.id=e.account_id
    where a.user_id=v_user and a.status='active' and a.is_internal=false and a.account_type='checking'
      and t.status='pending'
  ) then raise exception 'Resolve all pending transfers or transactions before consolidating your accounts.'; end if;

  if exists(
    select 1 from public.virtual_cards c join public.bank_accounts a on a.id=c.account_id
    where a.user_id=v_user and a.id<>v_primary.id and c.status in ('active','pending')
  ) then raise exception 'Freeze or cancel active cards linked to secondary accounts before consolidation.'; end if;

  if exists(
    select 1 from public.scheduled_transfers s join public.bank_accounts a on a.id=s.from_account_id
    where a.user_id=v_user and a.id<>v_primary.id and s.status in ('pending','active','scheduled')
  ) then raise exception 'Cancel or complete scheduled transfers linked to secondary accounts before consolidation.'; end if;

  if exists(
    select 1 from public.external_transfer_requests x join public.bank_accounts a on a.id=x.source_account_id
    where a.user_id=v_user and a.id<>v_primary.id and x.status='pending'
  ) then raise exception 'Resolve pending external transfer requests before consolidation.'; end if;

  for v_secondary in
    select * from public.bank_accounts a
    where a.user_id=v_user and a.status='active' and a.is_internal=false
      and a.account_type='checking' and a.id<>v_primary.id
    order by a.id for update
  loop
    select coalesce(sum(e.amount_minor),0)::bigint into v_balance
    from public.ledger_entries e join public.ledger_transactions t on t.id=e.transaction_id
    where e.account_id=v_secondary.id and e.currency=v_secondary.currency and t.status='posted';
    if v_balance<0 then raise exception 'A secondary account has a negative ledger balance. Contact support before consolidation.'; end if;

    if v_balance>0 then
      if v_secondary.currency=v_primary.currency then
        v_destination:=v_balance;
        v_tx:=pg_catalog.gen_random_uuid();
        v_reference:='NX'||upper(substr(replace(pg_catalog.gen_random_uuid()::text,'-',''),1,16));
        insert into public.ledger_transactions(id,reference,transaction_type,status,description,initiated_by,metadata)
        values(v_tx,v_reference,'account_consolidation','pending','Consolidation of Nexora checking accounts',v_user,
          jsonb_build_object('account_consolidation',true,'source_account_id',v_secondary.id,'destination_account_id',v_primary.id,
            'source_currency',v_secondary.currency,'destination_currency',v_primary.currency,
            'source_amount_minor',v_balance,'destination_amount_minor',v_destination,'exchange_rate',1));
        insert into public.ledger_entries(transaction_id,account_id,amount_minor,currency)
        values(v_tx,v_secondary.id,-v_balance,v_secondary.currency),(v_tx,v_primary.id,v_destination,v_primary.currency);
      else
        v_quote_id:=nullif(p_quote_ids->>v_secondary.id::text,'')::uuid;
        if v_quote_id is null then raise exception 'A fresh exchange quote is required to consolidate account %.',v_secondary.account_number; end if;
        select * into v_quote from public.fx_rate_quotes q
        where q.id=v_quote_id and q.user_id=v_user and q.base_currency=v_secondary.currency
          and q.quote_currency=v_primary.currency and q.consumed_at is null and q.expires_at>now()
        for update;
        if not found then raise exception 'An exchange quote expired or does not match account %.',v_secondary.account_number; end if;
        v_destination:=round(v_balance::numeric*v_quote.rate)::bigint;
        if v_destination<=0 then raise exception 'The converted balance for account % is too small.',v_secondary.account_number; end if;
        v_source_clear:=private.ensure_fx_clearing_account(v_secondary.currency);
        v_destination_clear:=private.ensure_fx_clearing_account(v_primary.currency);
        v_tx:=pg_catalog.gen_random_uuid();
        v_reference:='NX'||upper(substr(replace(pg_catalog.gen_random_uuid()::text,'-',''),1,16));
        insert into public.ledger_transactions(id,reference,transaction_type,status,description,initiated_by,metadata)
        values(v_tx,v_reference,'account_consolidation','pending','FX consolidation of Nexora checking accounts',v_user,
          jsonb_build_object('account_consolidation',true,'source_account_id',v_secondary.id,'destination_account_id',v_primary.id,
            'source_currency',v_secondary.currency,'destination_currency',v_primary.currency,
            'source_amount_minor',v_balance,'destination_amount_minor',v_destination,
            'exchange_rate',v_quote.rate,'fx_quote_id',v_quote.id,'fx_rate_source',v_quote.source,'conversion_fee_minor',0));
        insert into public.ledger_entries(transaction_id,account_id,amount_minor,currency)
        values
          (v_tx,v_secondary.id,-v_balance,v_secondary.currency),
          (v_tx,v_source_clear,v_balance,v_secondary.currency),
          (v_tx,v_destination_clear,-v_destination,v_primary.currency),
          (v_tx,v_primary.id,v_destination,v_primary.currency);
        update public.fx_rate_quotes set consumed_at=now() where id=v_quote.id and consumed_at is null;
      end if;
      update public.ledger_transactions set status='posted',posted_at=now() where id=v_tx;
      v_converted:=v_converted+1;
    end if;

    update public.bank_accounts set status='closed',updated_at=now() where id=v_secondary.id;
    v_closed:=v_closed+1;
  end loop;

  update public.profiles set dashboard_account_id=v_primary.id,updated_at=now() where user_id=v_user;
  return query select v_primary.id,v_primary.account_number,v_primary.currency::text,v_closed,v_converted;
end;
$$;
revoke all on function private.consolidate_customer_checking_accounts(uuid,jsonb,text) from public,anon;
grant execute on function private.consolidate_customer_checking_accounts(uuid,jsonb,text) to authenticated;

create or replace function public.consolidate_customer_checking_accounts(
  p_primary_account_id uuid,p_quote_ids jsonb,p_pin text
)
returns table(primary_account_id uuid,primary_account_number text,primary_currency text,closed_accounts integer,converted_accounts integer)
language sql security invoker set search_path=''
as $$ select * from private.consolidate_customer_checking_accounts($1,$2,$3) $$;
revoke all on function public.consolidate_customer_checking_accounts(uuid,jsonb,text) from public,anon;
grant execute on function public.consolidate_customer_checking_accounts(uuid,jsonb,text) to authenticated;

create or replace function private.prevent_multiple_active_checking_accounts()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.status='active' and new.account_type='checking' and new.is_internal=false and new.user_id is not null
     and exists(select 1 from public.bank_accounts a where a.user_id=new.user_id and a.status='active'
       and a.account_type='checking' and a.is_internal=false and a.id is distinct from new.id) then
    raise exception 'Nexora supports one active checking account per customer. Use primary currency switching instead.';
  end if;
  return new;
end;
$$;
drop trigger if exists prevent_multiple_active_checking_accounts on public.bank_accounts;
create trigger prevent_multiple_active_checking_accounts
before insert or update of status,currency,account_type,is_internal,user_id on public.bank_accounts
for each row execute function private.prevent_multiple_active_checking_accounts();
