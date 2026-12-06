CREATE OR REPLACE FUNCTION private.admin_adjust_balance(
  p_account_id uuid,
  p_direction text,
  p_amount_minor bigint,
  p_reason text
)
RETURNS TABLE(transaction_id uuid, reference text, status text, amount_minor bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'extensions'
AS $function$
DECLARE
  v_admin_id uuid := auth.uid();
  v_account public.bank_accounts%rowtype;
  v_treasury public.bank_accounts%rowtype;
  v_treasury_id uuid;
  v_tx_id uuid;
  v_reference text;
  v_reason text := nullif(trim(p_reason), '');
  v_old_balance bigint;
  v_new_balance bigint;
  v_net numeric;
  v_entry_count integer;
BEGIN
  IF v_admin_id IS NULL OR NOT private.is_staff_admin() THEN
    RAISE EXCEPTION 'Administrator access required.';
  END IF;

  SELECT * INTO v_account
  FROM public.bank_accounts
  WHERE id = p_account_id AND is_internal = false
  FOR UPDATE;

  IF NOT FOUND OR NOT private.can_access_customer(v_account.user_id) THEN
    RAISE EXCEPTION 'This customer account is not assigned to your administrator account.';
  END IF;
  IF v_account.status <> 'active' THEN
    RAISE EXCEPTION 'Active customer account not found.';
  END IF;
  IF p_direction IS NULL OR p_direction NOT IN ('credit','debit') THEN
    RAISE EXCEPTION 'Direction must be credit or debit.';
  END IF;
  IF p_amount_minor IS NULL OR p_amount_minor <= 0 OR p_amount_minor > 9000000000000000 THEN
    RAISE EXCEPTION 'Adjustment amount must be greater than zero and within the supported range.';
  END IF;
  IF v_reason IS NULL OR length(v_reason) < 8 OR length(v_reason) > 240 THEN
    RAISE EXCEPTION 'A clear reason between 8 and 240 characters is required.';
  END IF;

  v_treasury_id := private.ensure_fx_clearing_account(v_account.currency);
  SELECT * INTO v_treasury
  FROM public.bank_accounts
  WHERE id = v_treasury_id
  FOR UPDATE;

  IF NOT FOUND OR v_treasury.is_internal IS DISTINCT FROM true
     OR v_treasury.status <> 'active'
     OR v_treasury.currency <> v_account.currency THEN
    RAISE EXCEPTION 'A valid active Nexora treasury account for % is not configured.', v_account.currency;
  END IF;

  SELECT coalesce(sum(e.amount_minor), 0) INTO v_old_balance
  FROM public.ledger_entries AS e
  JOIN public.ledger_transactions AS t ON t.id = e.transaction_id
  WHERE e.account_id = v_account.id AND t.status = 'posted';

  IF p_direction = 'debit' AND v_old_balance < p_amount_minor THEN
    RAISE EXCEPTION 'Customer account has insufficient funds for this debit.';
  END IF;

  IF p_direction = 'credit' AND v_old_balance::numeric + p_amount_minor > 9000000000000000 THEN
    RAISE EXCEPTION 'The resulting account balance exceeds the supported range.';
  END IF;

  v_new_balance := CASE WHEN p_direction = 'credit'
    THEN v_old_balance + p_amount_minor ELSE v_old_balance - p_amount_minor END;

  v_reference := 'NX' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));

  INSERT INTO public.ledger_transactions(
    reference, transaction_type, status, description, initiated_by, metadata
  )
  VALUES (
    v_reference, 'adjustment', 'pending',
    'Admin balance ' || p_direction || ': ' || v_reason,
    v_admin_id,
    jsonb_build_object(
      'direction', p_direction, 'reason', v_reason,
      'customer_account', v_account.account_number,
      'amount_minor', p_amount_minor, 'currency', v_account.currency
    )
  )
  RETURNING id INTO v_tx_id;

  IF p_direction = 'credit' THEN
    INSERT INTO public.ledger_entries(transaction_id, account_id, amount_minor, currency)
    VALUES
      (v_tx_id, v_account.id, p_amount_minor, v_account.currency),
      (v_tx_id, v_treasury.id, -p_amount_minor, v_account.currency);
  ELSE
    INSERT INTO public.ledger_entries(transaction_id, account_id, amount_minor, currency)
    VALUES
      (v_tx_id, v_account.id, -p_amount_minor, v_account.currency),
      (v_tx_id, v_treasury.id, p_amount_minor, v_account.currency);
  END IF;

  SELECT count(*), coalesce(sum(e.amount_minor), 0)
  INTO v_entry_count, v_net
  FROM public.ledger_entries AS e
  WHERE e.transaction_id = v_tx_id
    AND e.currency = v_account.currency;

  IF v_entry_count <> 2 OR v_net <> 0 OR EXISTS (
    SELECT 1 FROM public.ledger_entries AS e
    WHERE e.transaction_id = v_tx_id AND e.currency <> v_account.currency
  ) THEN
    RAISE EXCEPTION 'Adjustment ledger validation failed for currency %; no adjustment was posted.', v_account.currency;
  END IF;

  UPDATE public.ledger_transactions AS lt
  SET status = 'posted', posted_at = now()
  WHERE lt.id = v_tx_id AND lt.status = 'pending';

  INSERT INTO public.admin_audit_logs(
    admin_user_id, action, entity_type, entity_id, reason, before_state, after_state
  )
  VALUES (
    v_admin_id, 'balance_' || p_direction, 'bank_account', v_account.id::text, v_reason,
    jsonb_build_object(
      'account_number', v_account.account_number,
      'currency', v_account.currency, 'balance_minor', v_old_balance
    ),
    jsonb_build_object(
      'balance_minor', v_new_balance, 'adjustment_minor', p_amount_minor,
      'currency', v_account.currency, 'transaction_id', v_tx_id, 'reference', v_reference
    )
  );

  RETURN QUERY SELECT v_tx_id, v_reference, 'posted'::text, p_amount_minor;
END;
$function$;
