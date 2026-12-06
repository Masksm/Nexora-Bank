CREATE OR REPLACE FUNCTION private.admin_hide_account_history(p_account_id uuid, p_confirm_account_number text, p_reason text DEFAULT NULL::text)
 RETURNS TABLE(hidden_transactions integer, balance_minor bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
  v_admin_id uuid := auth.uid();
  v_account public.bank_accounts%rowtype;
  v_ids uuid[];
  v_count integer := 0;
  v_balance bigint := 0;
  v_reason text := nullif(trim(coalesce(p_reason,'')), '');
  v_external_count integer := 0;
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

  select array_agg(distinct e.transaction_id), count(distinct e.transaction_id),
         coalesce(sum(e.amount_minor) filter (where t.status = 'posted'),0)
  into v_ids, v_count, v_balance
  from public.ledger_entries e
  join public.ledger_transactions t on t.id = e.transaction_id
  where e.account_id = v_account.id
    and not coalesce(t.metadata->'customer_hidden_account_ids','[]'::jsonb) @> jsonb_build_array(v_account.id::text);

  update public.ledger_transactions t
  set metadata = jsonb_set(
    coalesce(t.metadata,'{}'::jsonb),
    '{customer_hidden_account_ids}',
    coalesce(t.metadata->'customer_hidden_account_ids','[]'::jsonb) || jsonb_build_array(v_account.id::text),
    true
  )
  where t.id = any(v_ids);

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

  if coalesce(v_count,0) + v_external_count = 0 then
    raise exception 'There is no visible account history to hide.';
  end if;

  insert into public.admin_audit_logs(
    admin_user_id,action,entity_type,entity_id,reason,before_state,after_state
  ) values (
    v_admin_id,'hide_account_history','bank_account',v_account.id::text,v_reason,
    jsonb_build_object('visible_transactions',v_count + v_external_count,'balance_minor',v_balance),
    jsonb_build_object('visible_transactions',0,'ledger_preserved',true,'balance_unchanged',true)
  );

  return query select v_count + v_external_count,v_balance;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.admin_hide_account_history(p_account_id uuid, p_confirm_account_number text, p_reason text DEFAULT NULL::text)
 RETURNS TABLE(hidden_transactions integer, balance_minor bigint)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$ SELECT * FROM private.admin_hide_account_history($1,$2,$3); $function$
;
revoke all on function private.admin_hide_account_history(uuid,text,text) from public,anon,authenticated;
revoke all on function public.admin_hide_account_history(uuid,text,text) from public,anon;
grant execute on function public.admin_hide_account_history(uuid,text,text) to authenticated;
