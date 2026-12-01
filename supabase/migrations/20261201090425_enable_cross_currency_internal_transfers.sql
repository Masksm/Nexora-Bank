
create or replace function private.lookup_internal_recipient(p_account_number text)
returns table(account_name text,currency text)
language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;
  if p_account_number is null or p_account_number !~ '^[0-9]{10}$' then
    raise exception 'Enter a valid 10-digit Nexora account number.';
  end if;
  return query
  select a.account_name,a.currency::text
  from public.bank_accounts a
  where a.account_number=p_account_number and a.status='active'
    and a.is_internal=false and a.account_type='checking'
  limit 1;
end;
$$;
revoke all on function private.lookup_internal_recipient(text) from public,anon;
grant execute on function private.lookup_internal_recipient(text) to authenticated;

create or replace function public.lookup_internal_recipient(p_account_number text)
returns table(account_name text,currency text)
language sql security invoker set search_path=''
as $$ select * from private.lookup_internal_recipient(p_account_number) $$;
revoke all on function public.lookup_internal_recipient(text) from public,anon;
grant execute on function public.lookup_internal_recipient(text) to authenticated;

create or replace function private.transfer_funds_fx(
  p_from_account_id uuid,p_recipient_account_number text,p_amount_minor bigint,
  p_description text,p_idempotency_key text,p_quote_id uuid
)
returns table(transaction_id uuid,reference text,status text,amount_minor bigint,currency text,
 destination_amount_minor bigint,destination_currency text,exchange_rate numeric,recipient_name text)
language plpgsql security definer set search_path=''
as $$
declare
  v_user_id uuid:=auth.uid();
  v_from public.bank_accounts%rowtype;
  v_to public.bank_accounts%rowtype;
  v_quote public.fx_rate_quotes%rowtype;
  v_balance bigint;
  v_destination_minor bigint;
  v_tx uuid;
  v_ref text;
  v_existing public.ledger_transactions%rowtype;
  v_source_clear uuid;
  v_destination_clear uuid;
begin
  if v_user_id is null then raise exception 'Authentication required.'; end if;
  if p_amount_minor is null or p_amount_minor<=0 then raise exception 'Transfer amount must be greater than zero.'; end if;
  if p_recipient_account_number is null or p_recipient_account_number !~ '^[0-9]{10}$' then raise exception 'Enter a valid 10-digit Nexora account number.'; end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) not between 8 and 120 then raise exception 'Invalid idempotency key.'; end if;

  select * into v_from from public.bank_accounts
  where id=p_from_account_id and user_id=v_user_id and status='active' and is_internal=false and account_type='checking'
  for update;
  if not found then raise exception 'Source account is not available for transfers.'; end if;

  select * into v_to from public.bank_accounts
  where account_number=trim(p_recipient_account_number) and status='active' and is_internal=false and account_type='checking'
  for update;
  if not found then raise exception 'Recipient account not found or unavailable.'; end if;
  if v_to.id=v_from.id then raise exception 'You cannot transfer funds to the same account.'; end if;

  select * into v_existing from public.ledger_transactions t
  where t.initiated_by=v_user_id and t.idempotency_key=p_idempotency_key;
  if found then
    if v_existing.metadata->>'source_account_id'<>p_from_account_id::text
      or v_existing.metadata->>'destination_account_number'<>trim(p_recipient_account_number)
      or v_existing.metadata->>'amount_minor'<>p_amount_minor::text then
      raise exception 'This idempotency key was already used for a different transfer.';
    end if;
    return query select v_existing.id,v_existing.reference,
      case when coalesce((v_existing.metadata->>'review_required')::boolean,false) then 'review' else v_existing.status end,
      p_amount_minor,v_from.currency::text,
      coalesce((v_existing.metadata->>'destination_amount_minor')::bigint,p_amount_minor),
      coalesce(v_existing.metadata->>'destination_currency',v_from.currency::text),
      coalesce((v_existing.metadata->>'exchange_rate')::numeric,1),
      v_to.account_name;
    return;
  end if;

  if not exists(select 1 from public.admin_customer_assignments a where a.customer_user_id=v_user_id)
     and not private.is_super_admin() then
    raise exception 'A customer administrator has not yet been assigned to your profile. Contact Nexora support before sending a transfer.';
  end if;

  if v_from.currency=v_to.currency then
    if p_quote_id is not null then raise exception 'A currency quote is not required for a same-currency transfer.'; end if;
    v_destination_minor:=p_amount_minor;
  else
    if p_quote_id is null then raise exception 'A current exchange quote is required for this recipient currency.'; end if;
    select * into v_quote from public.fx_rate_quotes q
    where q.id=p_quote_id and q.user_id=v_user_id
      and q.base_currency=v_from.currency and q.quote_currency=v_to.currency
      and q.consumed_at is null and q.expires_at>now()
    for update;
    if not found then raise exception 'The exchange quote expired or is invalid. Request a fresh quote.'; end if;
    v_destination_minor:=round(p_amount_minor::numeric*v_quote.rate)::bigint;
    if v_destination_minor<=0 then raise exception 'The converted amount is too small to transfer.'; end if;
  end if;

  select coalesce(sum(e.amount_minor),0)::bigint into v_balance
  from public.ledger_entries e join public.ledger_transactions t on t.id=e.transaction_id
  where e.account_id=v_from.id and e.currency=v_from.currency and t.status='posted';
  if v_balance<p_amount_minor then raise exception 'Insufficient funds.'; end if;

  v_ref:='NX'||upper(substr(replace(pg_catalog.gen_random_uuid()::text,'-',''),1,16));
  insert into public.ledger_transactions(reference,transaction_type,status,description,initiated_by,idempotency_key,metadata)
  values(v_ref,'transfer','pending',coalesce(nullif(trim(p_description),''),'Nexora transfer'),
    v_user_id,p_idempotency_key,
    jsonb_build_object(
      'source_account_id',v_from.id,'source_account',v_from.account_number,
      'destination_account_number',v_to.account_number,'destination_account_id',v_to.id,
      'amount_minor',p_amount_minor,'currency',v_from.currency,
      'source_currency',v_from.currency,'destination_currency',v_to.currency,
      'destination_amount_minor',v_destination_minor,
      'exchange_rate',case when v_from.currency=v_to.currency then 1 else v_quote.rate end,
      'fx_quote_id',case when v_from.currency=v_to.currency then null else p_quote_id end,
      'fx_rate_source',case when v_from.currency=v_to.currency then null else v_quote.source end,
      'cross_currency_internal',v_from.currency<>v_to.currency,
      'review_required',true,'approval_required','assigned_admin'
    )
  ) returning id into v_tx;

  if v_from.currency=v_to.currency then
    insert into public.ledger_entries(transaction_id,account_id,amount_minor,currency)
    values(v_tx,v_from.id,-p_amount_minor,v_from.currency),(v_tx,v_to.id,p_amount_minor,v_to.currency);
  else
    v_source_clear:=private.ensure_fx_clearing_account(v_from.currency);
    v_destination_clear:=private.ensure_fx_clearing_account(v_to.currency);
    insert into public.ledger_entries(transaction_id,account_id,amount_minor,currency)
    values
      (v_tx,v_from.id,-p_amount_minor,v_from.currency),
      (v_tx,v_source_clear,p_amount_minor,v_from.currency),
      (v_tx,v_destination_clear,-v_destination_minor,v_to.currency),
      (v_tx,v_to.id,v_destination_minor,v_to.currency);
    update public.fx_rate_quotes set consumed_at=now() where id=p_quote_id and consumed_at is null;
  end if;

  insert into public.notifications(user_id,title,body,category)
  select a.admin_user_id,'Transfer awaiting approval',
    'A customer transfer is waiting for your review. Open Security reviews to approve or reject it.','security'
  from public.admin_customer_assignments a where a.customer_user_id=v_user_id;
  insert into public.notifications(user_id,title,body,category)
  select u.id,'Transfer awaiting administrator approval',
    'A customer transfer is waiting for review. Open Security reviews to approve or reject it.','security'
  from auth.users u where coalesce(u.raw_app_meta_data->>'role','')='super_admin';
  insert into public.notifications(user_id,title,body,category)
  values(v_user_id,'Transfer submitted for approval',
    'Your transfer is awaiting administrator approval. Account balances change only after approval.','transactions');

  return query select v_tx,v_ref,'review'::text,p_amount_minor,v_from.currency::text,
    v_destination_minor,v_to.currency::text,
    case when v_from.currency=v_to.currency then 1::numeric else v_quote.rate end,
    v_to.account_name;
end;
$$;
revoke all on function private.transfer_funds_fx(uuid,text,bigint,text,text,uuid) from public,anon;
grant execute on function private.transfer_funds_fx(uuid,text,bigint,text,text,uuid) to authenticated;

create or replace function public.transfer_funds_with_pin_fx(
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
revoke all on function public.transfer_funds_with_pin_fx(uuid,text,bigint,text,text,text,uuid) from public,anon;
grant execute on function public.transfer_funds_with_pin_fx(uuid,text,bigint,text,text,text,uuid) to authenticated;

create or replace function private.admin_review_transfer(p_transaction_id uuid,p_decision text,p_reason text)
returns text language plpgsql security definer set search_path=''
as $$
declare
  v_admin uuid:=auth.uid();
  v_tx public.ledger_transactions%rowtype;
  v_source public.bank_accounts%rowtype;
  v_destination public.bank_accounts%rowtype;
  v_available bigint;
  v_amount bigint;
  v_new_status text;
begin
  if v_admin is null or not private.is_staff_admin() then raise exception 'Administrator access required.'; end if;
  if p_decision not in ('approve','reject') then raise exception 'Decision must be approve or reject.'; end if;
  if length(trim(coalesce(p_reason,'')))>240 then raise exception 'Review reason must be 240 characters or fewer.'; end if;
  select * into v_tx from public.ledger_transactions where id=p_transaction_id for update;
  if not found or v_tx.transaction_type<>'transfer' or v_tx.status<>'pending'
    or coalesce((v_tx.metadata->>'review_required')::boolean,true) is not true then
    raise exception 'Transfer is not awaiting security review.';
  end if;

  select * into v_source from public.bank_accounts where id=(v_tx.metadata->>'source_account_id')::uuid;
  select * into v_destination from public.bank_accounts where id=(v_tx.metadata->>'destination_account_id')::uuid;
  if v_source.id is null then
    select a.* into v_source from public.ledger_entries e join public.bank_accounts a on a.id=e.account_id
      where e.transaction_id=v_tx.id and e.amount_minor<0 and a.is_internal=false limit 1;
  end if;
  if v_destination.id is null then
    select a.* into v_destination from public.ledger_entries e join public.bank_accounts a on a.id=e.account_id
      where e.transaction_id=v_tx.id and e.amount_minor>0 and a.is_internal=false limit 1;
  end if;
  if v_source.id is null or not private.can_access_customer(v_source.user_id) then
    raise exception 'This transfer includes a customer outside your assigned accounts.';
  end if;
  if p_decision='approve' and (v_source.status<>'active' or v_destination.status<>'active') then
    raise exception 'Source or recipient account is no longer active. Transfer cannot be approved.';
  end if;
  if p_decision='approve' then
    perform 1 from public.bank_accounts where id=v_source.id for update;
    v_amount:=coalesce((v_tx.metadata->>'amount_minor')::bigint,
      (select abs(e.amount_minor) from public.ledger_entries e where e.transaction_id=v_tx.id and e.account_id=v_source.id and e.amount_minor<0 limit 1));
    select coalesce(sum(e.amount_minor),0)::bigint into v_available
    from public.ledger_entries e join public.ledger_transactions t on t.id=e.transaction_id
    where e.account_id=v_source.id and e.currency=v_source.currency and t.status='posted';
    if v_available<v_amount then raise exception 'Available balance is no longer sufficient. Transfer cannot be approved.'; end if;
  end if;

  v_new_status:=case when p_decision='approve' then 'posted' else 'failed' end;
  update public.ledger_transactions set status=v_new_status,
    posted_at=case when p_decision='approve' then now() else null end,
    metadata=metadata||jsonb_build_object('review_required',false,'review_decision',p_decision,
      'review_reason',nullif(trim(coalesce(p_reason,'')),''),'reviewed_by',v_admin,'reviewed_at',now())
  where id=v_tx.id;

  insert into public.notifications(user_id,title,body,category)
  values(v_source.user_id,case when p_decision='approve' then 'Transfer approved' else 'Transfer declined' end,
    case when p_decision='approve' then 'Your transfer passed security review and was posted.'
      else 'Your transfer was declined. No funds were moved.' end,'security');
  if p_decision='approve' and v_destination.user_id is not null then
    insert into public.notifications(user_id,title,body,category)
    values(v_destination.user_id,'Incoming transfer','A transfer has been posted to your Nexora account.','transactions');
  end if;
  insert into public.admin_audit_logs(admin_user_id,action,entity_type,entity_id,reason,before_state,after_state)
  values(v_admin,'transfer_'||p_decision,'ledger_transaction',v_tx.id::text,
    nullif(trim(coalesce(p_reason,'')),''),jsonb_build_object('status',v_tx.status,'reference',v_tx.reference),
    jsonb_build_object('status',v_new_status,'review_decision',p_decision));
  return v_new_status;
end;
$$;

create or replace function public.open_currency_account(p_currency character)
returns uuid language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  raise exception 'Nexora uses one checking account per customer. Change your primary currency from Accounts instead of opening another currency account.';
end;
$$;
revoke all on function public.open_currency_account(character) from public,anon;
grant execute on function public.open_currency_account(character) to authenticated;
