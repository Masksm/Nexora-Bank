-- The customer beneficiary form inserts directly through the authenticated
-- Supabase client. RLS already limits inserts to rows owned by auth.uid().
grant insert on table public.beneficiaries to authenticated;
