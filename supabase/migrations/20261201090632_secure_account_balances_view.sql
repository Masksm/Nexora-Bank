create or replace view public.account_balances with (security_invoker=true) as
select a.id as account_id,a.user_id,a.account_number,a.account_name,a.account_type,a.currency,a.status,
coalesce(sum(e.amount_minor) filter(where t.status='posted' and e.currency=a.currency),0::numeric)::bigint as balance_minor,
a.nickname
from public.bank_accounts a
left join public.ledger_entries e on e.account_id=a.id
left join public.ledger_transactions t on t.id=e.transaction_id
group by a.id,a.user_id,a.account_number,a.account_name,a.account_type,a.currency,a.status,a.nickname;