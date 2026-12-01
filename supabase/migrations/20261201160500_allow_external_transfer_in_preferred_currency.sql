create or replace function public.admin_review_external_transfer(
  p_request_id uuid,
  p_decision text,
  p_reason text
)
returns table(reference text, status text, ledger_transaction_id uuid)
language plpgsql
security definer
set search_path = 'pg_catalog', 'public', 'private'
as $function$
#variable_conflict use_column
declare
  v_admin uuid := auth.uid();
  v_request public.external_transfer_requests%rowtype;
  v_source public.bank_accounts%rowtype;
  v_treasury public.bank_accounts%rowtype;
  v_treasury_id uuid;
  v_balance bigint;
  v_tx_id uuid;
  v_tx_reference text;
  v_new_status text;
begin
  if v_admin is null or not private.is_staff_admin() then raise exception 'Administrator access required.'; end if;
  if p_decision not in ('approve','reject') then raise exception 'Decision must be approve or reject.'; end if;
  if length(trim(coalesce(p_reason,''))) > 240 then raise exception 'Review reason must be 240 characters or fewer.'; end if;

  select * into v_request from public.external_transfer_requests as etr where etr.id=p_request_id for update;
  if not found then raise exception 'International transfer request not found.'; end if;
  if v_request.status <> 'pending' then raise exception 'This international transfer has already been reviewed.'; end if;
  if not private.can_access_customer(v_request.user_id) then raise exception 'This customer is outside your assigned accounts.'; end if;

  if p_decision = 'approve' then
    select * into v_source from public.bank_accounts as ba
    where ba.id=v_request.source_account_id and ba.user_id=v_request.user_id for update;
    if not found or v_source.status <> 'active' or v_source.is_internal then raise exception 'The source account is no longer available.'; end if;
    if v_source.currency <> v_request.currency then raise exception 'The source account currency no longer matches this transfer. Submit a new request.'; end if;

    v_treasury_id := private.ensure_fx_clearing_account(v_request.currency);
    select * into v_treasury from public.bank_accounts as treasury
    where treasury.id=v_treasury_id and treasury.is_internal=true
      and treasury.status='active' and treasury.currency=v_request.currency for update;
    if not found then raise exception 'The internal settlement account for % is not configured.', v_request.currency; end if;

    select coalesce(sum(e.amount_minor),0)::bigint into v_balance
    from public.ledger_entries as e
    join public.ledger_transactions as lt on lt.id=e.transaction_id
    where e.account_id=v_source.id and e.currency=v_source.currency and lt.status='posted';
    if v_balance < v_request.amount_minor then raise exception 'Available balance is no longer sufficient. Transfer cannot be approved.'; end if;

    v_tx_reference := v_request.reference;
    insert into public.ledger_transactions(reference,transaction_type,status,description,initiated_by,metadata)
    values(v_tx_reference,'transfer','pending','International transfer to '||v_request.beneficiary_name,
      v_request.user_id,jsonb_build_object(
        'external_transfer_request_id',v_request.id,'external_transfer_reference',v_request.reference,
        'source_account_id',v_source.id,'source_account',v_source.account_number,
        'destination_country',v_request.destination_country,'beneficiary_name',v_request.beneficiary_name,
        'bank_name',v_request.bank_name,'destination_account_number',v_request.account_number,
        'routing_number',v_request.routing_number,'sort_code',v_request.sort_code,'iban',v_request.iban,
        'bic',v_request.bic,'amount_minor',v_request.amount_minor,'currency',v_request.currency,
        'external_execution','not_connected','review_required',false,'review_decision','approve',
        'review_reason',nullif(trim(coalesce(p_reason,'')),''),'reviewed_by',v_admin,'reviewed_at',now()
      )) returning id into v_tx_id;

    insert into public.ledger_entries(transaction_id,account_id,amount_minor,currency)
    values(v_tx_id,v_source.id,-v_request.amount_minor,v_request.currency),
      (v_tx_id,v_treasury.id,v_request.amount_minor,v_request.currency);
    update public.ledger_transactions as tx set status='posted',posted_at=now() where tx.id=v_tx_id;
    v_new_status := 'approved';

    update public.external_transfer_requests as etr
    set status=v_new_status,admin_reason=nullif(trim(coalesce(p_reason,'')),''),reviewed_by=v_admin,
      reviewed_at=now(),ledger_transaction_id=v_tx_id
    where etr.id=v_request.id;

    insert into public.notifications(user_id,title,body,category)
    values(v_request.user_id,'International transfer approved',
      'Your international transfer request has been approved and the amount has been debited from your account.','transactions');
  else
    v_new_status := 'rejected';
    update public.external_transfer_requests as etr
    set status=v_new_status,admin_reason=nullif(trim(coalesce(p_reason,'')),''),reviewed_by=v_admin,reviewed_at=now()
    where etr.id=v_request.id;
    insert into public.notifications(user_id,title,body,category)
    values(v_request.user_id,'International transfer declined',
      'Your international transfer request was declined after administrator review. No amount was debited from your account.','transactions');
  end if;

  insert into public.admin_audit_logs(admin_user_id,action,entity_type,entity_id,reason,before_state,after_state)
  values(v_admin,'external_transfer_'||p_decision,'external_transfer_request',v_request.id::text,
    nullif(trim(coalesce(p_reason,'')),''),jsonb_build_object('status',v_request.status,'reference',v_request.reference),
    jsonb_build_object('status',v_new_status,'ledger_transaction_id',v_tx_id,'ledger_posted',p_decision='approve'));

  return query select v_request.reference,v_new_status,v_tx_id;
end;
$function$;

revoke all on function public.admin_review_external_transfer(uuid,text,text) from public;
revoke all on function public.admin_review_external_transfer(uuid,text,text) from anon;
grant execute on function public.admin_review_external_transfer(uuid,text,text) to authenticated;
