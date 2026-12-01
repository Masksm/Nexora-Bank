alter table public.ledger_transactions drop constraint if exists ledger_transactions_transaction_type_check;
alter table public.ledger_transactions add constraint ledger_transactions_transaction_type_check
check (transaction_type = any (array[
  'transfer'::text,'deposit'::text,'withdrawal'::text,'fee'::text,'adjustment'::text,
  'reversal'::text,'savings_contribution'::text,'savings_withdrawal'::text,
  'currency_conversion'::text,'account_consolidation'::text
]));