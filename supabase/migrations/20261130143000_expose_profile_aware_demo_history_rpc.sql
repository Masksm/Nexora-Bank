-- Expose the profile-aware demo history generator through the public Data API.
-- Keep the original four-argument RPC for backward compatibility.
CREATE OR REPLACE FUNCTION public.admin_generate_demo_history(
  p_account_id uuid,
  p_age_group text,
  p_gender text,
  p_lifestyle text,
  p_pairs integer,
  p_start_year integer,
  p_target_balance_minor bigint
)
RETURNS TABLE(generated_transactions integer, final_balance_minor bigint, opening_reference text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_staff_admin() THEN
    RAISE EXCEPTION 'Administrator access required.';
  END IF;

  RETURN QUERY
  SELECT *
  FROM private.admin_generate_demo_history(
    p_account_id,
    p_target_balance_minor,
    p_start_year,
    p_pairs,
    p_gender,
    p_age_group,
    p_lifestyle
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_generate_demo_history(uuid, text, text, text, integer, integer, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_generate_demo_history(uuid, text, text, text, integer, integer, bigint) TO authenticated;

NOTIFY pgrst, 'reload schema';