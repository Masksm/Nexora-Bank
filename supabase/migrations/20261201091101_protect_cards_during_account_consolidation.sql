create or replace function private.prevent_multiple_active_checking_accounts()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.status='active' and new.account_type='checking' and new.is_internal=false and new.user_id is not null
     and exists(select 1 from public.bank_accounts a where a.user_id=new.user_id and a.status='active'
       and a.account_type='checking' and a.is_internal=false and a.id is distinct from new.id) then
    raise exception 'Nexora supports one active checking account per customer. Use primary currency switching instead.';
  end if;
  if tg_op='UPDATE' and new.status='closed' and old.status<>'closed'
     and exists(select 1 from public.virtual_cards c where c.account_id=new.id
       and c.status not in ('cancelled','canceled','closed','expired','terminated')) then
    raise exception 'Cancel all virtual cards linked to this secondary account before closing it.';
  end if;
  return new;
end;
$$;