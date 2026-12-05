-- Keep the unauthenticated failed-login telemetry endpoint callable by the
-- login form, but do not expose it to already-authenticated clients or PUBLIC.
-- The function writes only a generic event and has a global per-minute cap.
revoke all on function public.record_failed_signin() from public, anon, authenticated;
grant execute on function public.record_failed_signin() to anon;
