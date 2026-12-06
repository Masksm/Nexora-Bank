create or replace function private.admin_hide_account_history(
  p_account_id uuid,
  p_confirm_account_number text,
  p_reason text default null
)
returns table(hidden_transactions integer, balance_minor bigint)
language plpgsql
security definer
set search_path = 'pg_catalog', 'public', 'private', 'extensions'
as $function$
declare
  v_admin_id uuid := auth.uid();
  v_account public.bank_accounts%rowtype;
  v_clearing public.bank_accounts%rowtype;
  v_clearing_id uuid;
  v_count integer := 0;
  v_external_count integer := 0;
  v_reset_hidden integer := 0;
  v_balance bigint := 0;
  v_adjustment_minor bigint := 0;
  v_entry_count integer := 0;
  v_net numeric := 0;
  v_reset_tx_id uuid;
  v_reset_reference text;
  v_reason text := nullif(trim(coalesce(p_reason,'')), '');
  v_hidden_total integer := 0;
begin
  if v_admin_id is null or not private.is_staff_admin() then
    raise exception 'Administrator access required.';
  end if;

  if not exists (
    select 1 from public.bank_accounts a
    where a.id = p_account_id and a.is_internal = false
      and private.can_access_customer(a.user_id)
  ) then
    raise exception 'This customer account is not assigned to your administrator account.';
  end if;

  select * into v_account from public.bank_accounts
  where id = p_account_id and is_internal = false for update;
  if not found then raise exception 'Customer account not found.'; end if;

  if p_confirm_account_number is distinct from v_account.account_number then
    raise exception 'Confirmation failed. Enter the exact account number to continue.';
  end if;
  if length(coalesce(v_reason,'')) > 240 then
    raise exception 'Reason must be 240 characters or fewer.';
  end if;

  select coalesce(sum(e.amount_minor) filter (where t.status = 'posted'),0)
    into v_balance
  from public.ledger_entries e
  join public.ledger_transactions t on t.id = e.transaction_id
  where e.account_id = v_account.id;

  insert into public.account_history_hidden_transactions(account_id, transaction_id, hidden_by, reason)
  select v_account.id, e.transaction_id, v_admin_id, v_reason
  from public.ledger_entries e
  join public.ledger_transactions t on t.id = e.transaction_id
  where e.account_id = v_account.id
  on conflict (account_id, transaction_id) do nothing;
  get diagnostics v_count = row_count;

  update public.external_transfer_requests r
  set metadata = jsonb_set(
    coalesce(r.metadata,'{}'::jsonb),
    '{customer_hidden_account_ids}',
    coalesce(r.metadata->'customer_hidden_account_ids','[]'::jsonb) || jsonb_build_array(v_account.id::text),
    true
  )
  where r.source_account_id = v_account.id
    and not coalesce(r.metadata->'customer_hidden_account_ids','[]'::jsonb) @> jsonb_build_array(v_account.id::text);
  get diagnostics v_external_count = row_count;

  if coalesce(v_count,0) + v_external_count = 0 and v_balance = 0 then
    raise exception 'There is no visible account history or remaining balance to reset.';
  end if;

  -- Clear any remaining customer balance with a balanced ledger adjustment.
  -- Existing posted ledger rows remain immutable and are never deleted or edited.
  if v_balance <> 0 then
    v_clearing_id := private.ensure_fx_clearing_account(v_account.currency);
    select * into v_clearing from public.bank_accounts
    where id = v_clearing_id for update;

    if not found or v_clearing.is_internal is distinct from true
       or v_clearing.status <> 'active' or v_clearing.currency <> v_account.currency then
      raise exception 'A valid active Nexora clearing account for % is not configured.', v_account.currency;
    end if;

    v_adjustment_minor := abs(v_balance);
    v_reset_reference := 'NX' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));

    insert into public.ledger_transactions(
      reference, transaction_type, status, description, initiated_by, metadata
    ) values (
      v_reset_reference, 'adjustment', 'pending',
      'Account balance cleared during history reset',
      v_admin_id,
      jsonb_build_object(
        'system_operation','account_history_reset',
        'reason',coalesce(v_reason,'Account history reset'),
        'customer_account',v_account.account_number,
        'amount_minor',v_adjustment_minor,
        'currency',v_account.currency,
        'balance_before_minor',v_balance,
        'balance_after_minor',0
      )
    ) returning id into v_reset_tx_id;

    insert into public.ledger_entries(transaction_id,account_id,amount_minor,currency)
    values
      (v_reset_tx_id,v_account.id,-v_balance,v_account.currency),
      (v_reset_tx_id,v_clearing.id,v_balance,v_account.currency);

    select count(*),coalesce(sum(e.amount_minor),0)
      into v_entry_count,v_net
    from public.ledger_entries e
    where e.transaction_id = v_reset_tx_id and e.currency = v_account.currency;

    if v_entry_count <> 2 or v_net <> 0 or exists (
      select 1 from public.ledger_entries e
      where e.transaction_id = v_reset_tx_id and e.currency <> v_account.currency
    ) then
      raise exception 'Balance reset ledger validation failed for currency %.',v_account.currency;
    end if;

    update public.ledger_transactions
    set status='posted',posted_at=now()
    where id=v_reset_tx_id and status='pending';

    insert into public.account_history_hidden_transactions(account_id,transaction_id,hidden_by,reason)
    values (v_account.id,v_reset_tx_id,v_admin_id,coalesce(v_reason,'Account history reset'));
    get diagnostics v_reset_hidden = row_count;
    v_balance := 0;
  end if;

  v_hidden_total := coalesce(v_count,0) + coalesce(v_external_count,0) + coalesce(v_reset_hidden,0);

  insert into public.admin_audit_logs(
    admin_user_id,action,entity_type,entity_id,reason,before_state,after_state
  ) values (
    v_admin_id,'reset_account_history_and_balance','bank_account',v_account.id::text,v_reason,
    jsonb_build_object('visible_transactions',v_count + v_external_count,'balance_minor',case when v_reset_tx_id is null then v_balance else (select coalesce(sum(e.amount_minor),0) from public.ledger_entries e join public.ledger_transactions t on t.id=e.transaction_id where e.account_id=v_account.id and t.status='posted' and t.id<>v_reset_tx_id) end),
    jsonb_build_object(
      'visible_transactions',0,
      'balance_minor',0,
      'ledger_rows_deleted',false,
      'offsetting_transaction_id',v_reset_tx_id,
      'balance_cleared',true
    )
  );

  return query select v_hidden_total,0::bigint;
end;
$function$;
