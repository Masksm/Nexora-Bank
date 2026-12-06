alter table public.bank_accounts add column if not exists closed_at timestamptz;
create or replace function private.set_bank_account_closed_at()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
 if new.status='closed' and (tg_op='INSERT' or old.status is distinct from 'closed') then new.closed_at:=coalesce(new.closed_at,now());
 elsif new.status<>'closed' then new.closed_at:=null; end if;
 return new;
end; $$;
drop trigger if exists bank_accounts_set_closed_at on public.bank_accounts;
create trigger bank_accounts_set_closed_at before insert or update of status on public.bank_accounts for each row execute function private.set_bank_account_closed_at();
update public.bank_accounts set closed_at=coalesce(closed_at,updated_at,created_at) where status='closed' and closed_at is null;
CREATE OR REPLACE FUNCTION private.admin_set_account_status(p_account_id uuid, p_status text, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
  v_admin_id uuid := auth.uid();
  v_account public.bank_accounts%rowtype;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if v_admin_id is null or not private.is_staff_admin() then
    raise exception 'Administrator access required.';
  end if;
  if p_status not in ('active','frozen','blocked') then
    raise exception 'Status must be active, frozen, or blocked.';
  end if;
  if length(coalesce(v_reason,'')) > 240 then
    raise exception 'Reason must be 240 characters or fewer.';
  end if;
  if not exists (
    select 1 from public.bank_accounts a
    where a.id = p_account_id and a.is_internal = false
      and private.can_access_customer(a.user_id)
  ) then
    raise exception 'This customer account is not assigned to your administrator account.';
  end if;
  select * into v_account
  from public.bank_accounts
  where id = p_account_id and is_internal = false
  for update;
  if not found then raise exception 'Customer account not found.'; end if;

  update public.bank_accounts
  set status = p_status, updated_at = now()
  where id = p_account_id;

  if v_account.user_id is not null then
    insert into public.notifications(user_id,title,body,category)
    values (
      v_account.user_id,
      case when p_status = 'active' then 'Account access restored' else 'Account restricted' end,
      case when p_status = 'active'
        then 'Your Nexora account is active again. Contact customer care if you need clarification.'
        else 'Your Nexora account has been ' || p_status || '. Contact customer care for assistance.' end,
      'security'
    );
  end if;

  insert into public.admin_audit_logs(
    admin_user_id,action,entity_type,entity_id,reason,before_state,after_state
  ) values (
    v_admin_id,'account_status_change','bank_account',p_account_id::text,v_reason,
    jsonb_build_object('status',v_account.status),
    jsonb_build_object('status',p_status,'account_number',v_account.account_number)
  );
end;
$function$
;
