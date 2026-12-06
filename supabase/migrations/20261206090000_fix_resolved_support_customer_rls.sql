-- Keep resolved/closed support records visible to scoped staff, but not to customers.
-- private.can_access_customer() intentionally returns true for a user's own records;
-- staff-only branches must therefore also require private.is_staff_admin().

drop policy if exists support_conversations_select_scoped on public.support_conversations;
create policy support_conversations_select_scoped
on public.support_conversations
for select to authenticated
using (
  (user_id = (select auth.uid()) and status not in ('resolved','closed'))
  or (private.is_staff_admin() and private.can_access_customer(user_id))
);

drop policy if exists support_messages_select_scoped on public.support_messages;
create policy support_messages_select_scoped
on public.support_messages
for select to authenticated
using (
  exists (
    select 1
    from public.support_conversations c
    where c.id = support_messages.conversation_id
      and (
        (c.user_id = (select auth.uid()) and c.status not in ('resolved','closed'))
        or (private.is_staff_admin() and private.can_access_customer(c.user_id))
      )
  )
);

drop policy if exists support_payment_procedures_scoped_read on public.support_payment_procedures;
create policy support_payment_procedures_scoped_read
on public.support_payment_procedures
for select to authenticated
using (
  (
    customer_user_id = (select auth.uid())
    and exists (
      select 1 from public.support_conversations c
      where c.id = support_payment_procedures.conversation_id
        and c.status not in ('resolved','closed')
    )
  )
  or (private.is_staff_admin() and private.can_access_customer(customer_user_id))
);

drop policy if exists support_payment_receipts_scoped_read on public.support_payment_receipts;
create policy support_payment_receipts_scoped_read
on public.support_payment_receipts
for select to authenticated
using (
  (
    customer_user_id = (select auth.uid())
    and exists (
      select 1 from public.support_conversations c
      where c.id = support_payment_receipts.conversation_id
        and c.status not in ('resolved','closed')
    )
  )
  or (private.is_staff_admin() and private.can_access_customer(customer_user_id))
);
