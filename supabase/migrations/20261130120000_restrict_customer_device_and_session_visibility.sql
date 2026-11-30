drop policy if exists user_sessions_select_scoped on public.user_sessions;
create policy user_sessions_select_admin_only on public.user_sessions
for select to authenticated
using (private.is_staff_admin() and private.can_access_customer(user_id));

drop policy if exists trusted_devices_select_scoped on public.trusted_devices;
create policy trusted_devices_select_admin_only on public.trusted_devices
for select to authenticated
using (private.is_staff_admin() and private.can_access_customer(user_id));

drop policy if exists login_history_select_scoped on public.login_history;
create policy login_history_select_admin_only on public.login_history
for select to authenticated
using (private.is_staff_admin() and private.can_access_customer(user_id));

create or replace function public.current_session_is_revoked()
returns boolean
language sql
stable
security definer
set search_path=''
as $$
  select exists (
    select 1
    from public.user_sessions s
    where s.user_id = (select auth.uid())
      and s.auth_session_id = nullif((select auth.jwt())->>'session_id','')::uuid
      and s.revoked_at is not null
  );
$$;

revoke all on function public.current_session_is_revoked() from public, anon;
grant execute on function public.current_session_is_revoked() to authenticated;

create or replace function public.revoke_other_user_sessions()
returns void
language sql
security definer
set search_path=''
as $$
  update public.user_sessions s
  set revoked_at = now()
  where s.user_id = (select auth.uid())
    and s.auth_session_id is distinct from nullif((select auth.jwt())->>'session_id','')::uuid
    and s.revoked_at is null;
$$;

revoke all on function public.revoke_other_user_sessions() from public, anon;
grant execute on function public.revoke_other_user_sessions() to authenticated;