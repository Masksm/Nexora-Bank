-- Admin pages read device and session records directly through the authenticated
-- Supabase client. RLS already limits both tables to staff admins and assigned
-- customers; grant SELECT so those policies can actually be evaluated.
grant select on table public.trusted_devices, public.user_sessions to authenticated;
