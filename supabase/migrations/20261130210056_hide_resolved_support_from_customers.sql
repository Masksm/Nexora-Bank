drop policy if exists support_conversations_select_scoped on public.support_conversations;
create policy support_conversations_select_scoped
on public.support_conversations
for select to authenticated
using (
  (user_id = (select auth.uid()) and status not in ('resolved','closed'))
  or private.can_access_customer(user_id)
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
        or private.can_access_customer(c.user_id)
      )
  )
);

drop policy if exists support_messages_insert_scoped on public.support_messages;
create policy support_messages_insert_scoped
on public.support_messages
for insert to authenticated
with check (
  sender_user_id = (select auth.uid())
  and (
    (
      sender_role = 'customer'
      and exists (
        select 1 from public.support_conversations c
        where c.id = support_messages.conversation_id
          and c.user_id = (select auth.uid())
          and c.status not in ('resolved','closed')
      )
    )
    or (
      sender_role = 'admin'
      and private.is_staff_admin()
      and exists (
        select 1 from public.support_conversations c
        where c.id = support_messages.conversation_id
          and private.can_access_customer(c.user_id)
      )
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
  or private.can_access_customer(customer_user_id)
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
  or private.can_access_customer(customer_user_id)
);

drop policy if exists support_payment_receipts_customer_insert on public.support_payment_receipts;
create policy support_payment_receipts_customer_insert
on public.support_payment_receipts
for insert to authenticated
with check (
  customer_user_id = (select auth.uid())
  and exists (
    select 1 from public.support_payment_procedures p
    where p.id = support_payment_receipts.procedure_id
      and p.customer_user_id = (select auth.uid())
      and p.conversation_id = support_payment_receipts.conversation_id
      and p.status = 'awaiting_payment'
  )
  and exists (
    select 1 from public.support_conversations c
    where c.id = support_payment_receipts.conversation_id
      and c.user_id = (select auth.uid())
      and c.status not in ('resolved','closed')
  )
);
