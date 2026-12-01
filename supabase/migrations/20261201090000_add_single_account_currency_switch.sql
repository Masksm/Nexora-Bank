-- Establish the first safe building block for Nexora's single-account currency model.
-- This migration does not consolidate existing customer accounts or change the UI.

create table if not exists private.bank_account_currency_history (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.bank_accounts(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  from_currency char(3) not null,
  to_currency char(3) not null,
  source_amount_minor bigint not null default 0 check (source_amount_minor >= 0),
  destination_amount_minor bigint not null default 0 check (destination_amount_minor >= 0),
  exchange_rate numeric(24,12) not null check (exchange_rate > 0),
  rate_source text not null,
  quote_id uuid not null references public.fx_rate_quotes(id) on delete restrict,
  ledger_transaction_id uuid unique references public.ledger_transactions(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint bank_account_currency_history_different_currency check (from_currency <> to_currency)
);

alter table private.bank_account_currency_history enable row level security;
revoke all on table private.bank_account_currency_history from public, anon, authenticated;
create index if not exists bank_account_currency_history_account_created_idx
  on private.bank_account_currency_history(account_id, created_at desc);

-- A posted account-currency switch has two currencies on the same customer account:
-- a debit in the former currency and a credit in the new currency. All other
-- posted transactions must still match the account's current currency.
create or replace function public.assert_posted_transaction_balanced()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer;
  v_currency_totals jsonb;
  v_entry_details jsonb;
  v_is_account_switch boolean := coalesce((new.metadata->>'account_currency_switch')::boolean, false);
  v_switch_account_id uuid;
  v_source_currency text;
  v_destination_currency text;
  v_source_amount bigint;
  v_destination_amount bigint;
begin
  select count(*) into v_count
  from public.ledger_entries
  where transaction_id = new.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'currency', currency,
    'entry_count', entry_count,
    'net_amount_minor', net_amount_minor
  ) order by currency), '[]'::jsonb)
  into v_currency_totals
  from (
    select currency, count(*) as entry_count, sum(amount_minor) as net_amount_minor
    from public.ledger_entries
    where transaction_id = new.id
    group by currency
  ) totals;

  select coalesce(jsonb_agg(jsonb_build_object(
    'account_id', e.account_id,
    'entry_currency', e.currency,
    'account_currency', a.currency,
    'amount_minor', e.amount_minor
  ) order by e.id), '[]'::jsonb)
  into v_entry_details
  from public.ledger_entries e
  left join public.bank_accounts a on a.id = e.account_id
  where e.transaction_id = new.id;

  if v_count < 2 then
    raise exception 'Ledger validation failed for transaction %: insufficient_entries; expected at least 2, found %. Entries: %',
      new.id, v_count, v_entry_details;
  end if;

  if exists (
    select 1
    from public.ledger_entries
    where transaction_id = new.id
    group by currency
    having sum(amount_minor) <> 0
  ) then
    raise exception 'Ledger validation failed for transaction %: currency_totals_not_zero. Per-currency totals: %. Entries: %',
      new.id, v_currency_totals, v_entry_details;
  end if;

  if v_is_account_switch then
    if new.transaction_type <> 'currency_conversion' then
      raise exception 'Invalid account currency switch transaction type.';
    end if;

    v_switch_account_id := nullif(new.metadata->>'account_id', '')::uuid;
    v_source_currency := new.metadata->>'source_currency';
    v_destination_currency := new.metadata->>'destination_currency';
    v_source_amount := nullif(new.metadata->>'source_amount_minor', '')::bigint;
    v_destination_amount := nullif(new.metadata->>'destination_amount_minor', '')::bigint;

    if v_switch_account_id is null
      or v_source_currency is null
      or v_destination_currency is null
      or v_source_currency = v_destination_currency
      or v_source_amount is null or v_source_amount <= 0
      or v_destination_amount is null or v_destination_amount <= 0
      or not exists (
        select 1 from public.bank_accounts a
        where a.id = v_switch_account_id
          and a.currency = v_destination_currency
          and a.is_internal = false
      )
      or not exists (
        select 1 from public.ledger_entries e
        where e.transaction_id = new.id
          and e.account_id = v_switch_account_id
          and e.currency = v_source_currency
          and e.amount_minor = -v_source_amount
      )
      or not exists (
        select 1 from public.ledger_entries e
        where e.transaction_id = new.id
          and e.account_id = v_switch_account_id
          and e.currency = v_destination_currency
          and e.amount_minor = v_destination_amount
      ) then
      raise exception 'Ledger validation failed: invalid account currency switch entries. Entries: %', v_entry_details;
    end if;

    if exists (
      select 1
      from public.ledger_entries e
      join public.bank_accounts a on a.id = e.account_id
      where e.transaction_id = new.id
        and e.currency <> a.currency
        and not (
          e.account_id = v_switch_account_id
          and e.currency = v_source_currency
          and e.amount_minor = -v_source_amount
        )
    ) then
      raise exception 'Ledger validation failed: unexpected currency/account mismatch. Entries: %', v_entry_details;
    end if;
  else
    if exists (
      select 1
      from public.ledger_entries e
      join public.bank_accounts a on a.id = e.account_id
      where e.transaction_id = new.id
        and e.currency <> a.currency
    ) then
      raise exception 'Ledger validation failed for transaction %: entry_currency_does_not_match_account_currency. Entries: %',
        new.id, v_entry_details;
    end if;
  end if;

  return null;
end;
$function$;

create or replace view public.account_balances as
select
  a.id as account_id,
  a.user_id,
  a.account_number,
  a.account_name,
  a.account_type,
  a.currency,
  a.status,
  coalesce(sum(e.amount_minor) filter (
    where t.status = 'posted' and e.currency = a.currency
  ), 0::numeric)::bigint as balance_minor,
  a.nickname
from public.bank_accounts a
left join public.ledger_entries e on e.account_id = a.id
left join public.ledger_transactions t on t.id = e.transaction_id
group by a.id, a.user_id, a.account_number, a.account_name, a.account_type, a.currency, a.status, a.nickname;

create or replace function public.switch_primary_currency(
  p_account_id uuid,
  p_quote_id uuid,
  p_pin text
)
returns table(
  transaction_id uuid,
  reference text,
  source_amount_minor bigint,
  destination_amount_minor bigint,
  rate numeric,
  fee_minor bigint,
  source_currency char(3),
  destination_currency char(3)
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_account public.bank_accounts%rowtype;
  v_quote public.fx_rate_quotes%rowtype;
  v_balance bigint;
  v_destination_amount bigint;
  v_source_clearing uuid;
  v_destination_clearing uuid;
  v_transaction_id uuid;
  v_reference text;
begin
  if v_user is null then
    raise exception 'Authentication required.';
  end if;

  if p_account_id is null or p_quote_id is null then
    raise exception 'Select an account and request a fresh exchange quote.';
  end if;

  if not private.check_transaction_pin(v_user, p_pin) then
    return;
  end if;

  select * into v_account
  from public.bank_accounts
  where id = p_account_id
    and user_id = v_user
    and is_internal = false
    and account_type = 'checking'
    and status = 'active'
  for update;

  if not found then
    raise exception 'The selected Nexora account is unavailable.';
  end if;

  select * into v_quote
  from public.fx_rate_quotes
  where id = p_quote_id
    and user_id = v_user
    and consumed_at is null
    and expires_at > now()
  for update;

  if not found then
    raise exception 'The exchange quote expired. Request a new quote.';
  end if;

  if v_quote.base_currency <> v_account.currency
    or v_quote.quote_currency = v_account.currency then
    raise exception 'The exchange quote no longer matches this account. Request a new quote.';
  end if;

  if exists (
    select 1
    from public.ledger_entries e
    join public.ledger_transactions t on t.id = e.transaction_id
    where e.account_id = v_account.id
      and t.status = 'pending'
  ) then
    raise exception 'This account has a transfer or transaction awaiting review. Resolve it before changing the account currency.';
  end if;

  select coalesce(sum(e.amount_minor), 0)::bigint into v_balance
  from public.ledger_entries e
  join public.ledger_transactions t on t.id = e.transaction_id
  where e.account_id = v_account.id
    and e.currency = v_account.currency
    and t.status = 'posted';

  if v_balance < 0 then
    raise exception 'The account balance is invalid. Currency change was stopped.';
  end if;

  v_destination_amount := floor((v_balance::numeric * v_quote.rate) + 0.5)::bigint;
  if v_balance > 0 and v_destination_amount <= 0 then
    raise exception 'The converted amount is too small. Currency change was stopped.';
  end if;

  if v_balance > 0 then
    v_source_clearing := private.ensure_fx_clearing_account(v_account.currency);
    v_destination_clearing := private.ensure_fx_clearing_account(v_quote.quote_currency);

    if v_source_clearing = v_destination_clearing then
      raise exception 'FX clearing accounts are not configured separately for both currencies.';
    end if;

    v_reference := 'NXCC' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 14));

    insert into public.ledger_transactions(
      reference, transaction_type, status, description, initiated_by, metadata
    )
    values (
      v_reference,
      'currency_conversion',
      'pending',
      'Primary account currency changed from ' || v_account.currency || ' to ' || v_quote.quote_currency,
      v_user,
      jsonb_build_object(
        'account_currency_switch', true,
        'account_id', v_account.id,
        'account_number', v_account.account_number,
        'fx_quote_id', v_quote.id,
        'rate', v_quote.rate,
        'rate_source', v_quote.source,
        'source_currency', v_account.currency,
        'destination_currency', v_quote.quote_currency,
        'source_amount_minor', v_balance,
        'destination_amount_minor', v_destination_amount,
        'fee_minor', 0
      )
    )
    returning id into v_transaction_id;

    insert into public.ledger_entries(transaction_id, account_id, amount_minor, currency)
    values
      (v_transaction_id, v_account.id, -v_balance, v_account.currency),
      (v_transaction_id, v_source_clearing, v_balance, v_account.currency),
      (v_transaction_id, v_destination_clearing, -v_destination_amount, v_quote.quote_currency),
      (v_transaction_id, v_account.id, v_destination_amount, v_quote.quote_currency);

    update public.bank_accounts
    set currency = v_quote.quote_currency, updated_at = now()
    where id = v_account.id and user_id = v_user;

    update public.ledger_transactions
    set status = 'posted', posted_at = now()
    where id = v_transaction_id;

    insert into private.bank_account_currency_history(
      account_id, user_id, from_currency, to_currency,
      source_amount_minor, destination_amount_minor, exchange_rate,
      rate_source, quote_id, ledger_transaction_id
    )
    values (
      v_account.id, v_user, v_account.currency, v_quote.quote_currency,
      v_balance, v_destination_amount, v_quote.rate,
      v_quote.source, v_quote.id, v_transaction_id
    );
  else
    update public.bank_accounts
    set currency = v_quote.quote_currency, updated_at = now()
    where id = v_account.id and user_id = v_user;

    insert into private.bank_account_currency_history(
      account_id, user_id, from_currency, to_currency,
      source_amount_minor, destination_amount_minor, exchange_rate,
      rate_source, quote_id, ledger_transaction_id
    )
    values (
      v_account.id, v_user, v_account.currency, v_quote.quote_currency,
      0, 0, v_quote.rate, v_quote.source, v_quote.id, null
    );
  end if;

  update public.fx_rate_quotes
  set consumed_at = now()
  where id = v_quote.id;

  return query select
    v_transaction_id,
    v_reference,
    v_balance,
    v_destination_amount,
    v_quote.rate,
    0::bigint,
    v_account.currency,
    v_quote.quote_currency;
end;
$function$;

revoke all on function public.switch_primary_currency(uuid, uuid, text) from public, anon;
grant execute on function public.switch_primary_currency(uuid, uuid, text) to authenticated;
