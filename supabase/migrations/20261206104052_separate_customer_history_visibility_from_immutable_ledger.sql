create table if not exists public.account_history_hidden_transactions (
  account_id uuid not null references public.bank_accounts(id) on delete cascade,
  transaction_id uuid not null references public.ledger_transactions(id) on delete cascade,
  hidden_by uuid not null references auth.users(id),
  hidden_at timestamptz not null default now(),
  reason text,
  primary key (account_id, transaction_id)
);

create index if not exists account_history_hidden_transactions_transaction_idx
  on public.account_history_hidden_transactions(transaction_id);

alter table public.account_history_hidden_transactions enable row level security;
revoke all on public.account_history_hidden_transactions from anon, authenticated;
grant select on public.account_history_hidden_transactions to authenticated;

drop policy if exists "Customers can read hidden history markers for their accounts"
  on public.account_history_hidden_transactions;
create policy "Customers can read hidden history markers for their accounts"
  on public.account_history_hidden_transactions
  for select to authenticated
  using (
    exists (
      select 1 from public.bank_accounts a
      where a.id = account_history_hidden_transactions.account_id
        and a.user_id = (select auth.uid())
    )
  );

create or replace function private.admin_hide_account_history(
  p_account_id uuid,
  p_confirm_account_number text,
  p_reason text default null
)
returns table(hidden_transactions integer, balance_minor bigint)
language plpgsql
security definer
set search_path = 'pg_catalog', 'public', 'private'
as $function$
declare
  v_admin_id uuid := auth.uid();
  v_account public.bank_accounts%rowtype;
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
$function$;
