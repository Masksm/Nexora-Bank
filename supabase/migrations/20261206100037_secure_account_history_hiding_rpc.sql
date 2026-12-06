CREATE OR REPLACE FUNCTION public.admin_hide_account_history(p_account_id uuid, p_confirm_account_number text, p_reason text DEFAULT NULL::text)
 RETURNS TABLE(hidden_transactions integer, balance_minor bigint)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$ SELECT * FROM private.admin_hide_account_history($1,$2,$3); $function$
;
REVOKE ALL ON FUNCTION public.admin_hide_account_history(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_hide_account_history(uuid,text,text) TO authenticated;
