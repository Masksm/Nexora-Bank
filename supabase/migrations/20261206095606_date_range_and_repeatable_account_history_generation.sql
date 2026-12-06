CREATE OR REPLACE FUNCTION private.admin_generate_demo_history_range(p_account_id uuid, p_target_balance_minor bigint, p_start_date date, p_end_date date, p_pairs integer DEFAULT 24)
 RETURNS TABLE(generated_transactions integer, final_balance_minor bigint, opening_reference text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'extensions'
AS $function$
DECLARE
  v_admin_id uuid := auth.uid();
  v_account public.bank_accounts%rowtype;
  v_treasury public.bank_accounts%rowtype;
  v_treasury_id uuid;
  v_reference text;
  v_tx_id uuid;
  v_at timestamptz;
  v_start timestamptz;
  v_end timestamptz;
  v_amount bigint;
  v_i integer;
  v_credit_count integer;
  v_debit_count integer;
  v_pool bigint;
  v_total integer := 0;
  v_opening_reference text;
  v_old_balance bigint;
  v_credit_amounts bigint[];
  v_debit_amounts bigint[];
  v_credit_descriptions text[] := array[
    'Salary payment','Monthly payroll','Business revenue','Client invoice settlement',
    'Freelance project payment','Consulting fee received','Contract milestone payment',
    'Rental income','Investment distribution','Dividend payment','Interest credit',
    'Online store payout','Marketplace settlement','Commission received',
    'Professional services income','Retainer payment','Customer payment',
    'Service invoice paid','Product sales proceeds','Project completion payment',
    'Insurance reimbursement','Expense refund','Travel refund','Subscription refund',
    'Cash deposit','Transfer received','Vendor rebate','Affiliate earnings',
    'Licensing income','Partnership distribution','Bonus payment','Performance incentive',
    'Event revenue','Digital services payout','Property lease payment','Wholesale payment'
  ];
  v_debit_descriptions text[] := array[
    'Grocery shopping','Supermarket purchase','Electricity bill','Internet subscription',
    'Mobile airtime and data','Office rent','Residential rent','Fuel purchase',
    'Transportation fare','Ride-hailing payment','Restaurant payment','Food delivery',
    'Medical expenses','Pharmacy purchase','School fees','Tuition payment',
    'Online shopping','Electronics purchase','Clothing purchase','Insurance premium',
    'Flight booking','Hotel accommodation','Travel expenses','Vehicle maintenance',
    'Home repairs','Office supplies','Software subscription','Cloud services renewal',
    'Marketing campaign','Professional services','Equipment purchase','Utility payment',
    'Water bill','Waste collection','Gym membership','Streaming subscription',
    'Bank service charge','Card payment','Supplier invoice','Inventory purchase',
    'Courier and delivery','Security services','Cleaning services','Entertainment expense',
    'Event booking','Property maintenance','Tax payment','Charitable donation',
    'Business lunch','Parking fee','Toll payment','Furniture purchase'
  ];
BEGIN
  IF v_admin_id IS NULL OR NOT private.is_staff_admin() THEN
    RAISE EXCEPTION 'Administrator access required.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.bank_accounts a
    WHERE a.id = p_account_id
      AND a.is_internal = false
      AND private.can_access_customer(a.user_id)
  ) THEN
    RAISE EXCEPTION 'This customer account is not assigned to your administrator account.';
  END IF;

  IF p_target_balance_minor IS NULL OR p_target_balance_minor <= 0
     OR p_target_balance_minor > 9000000000000000 THEN
    RAISE EXCEPTION 'Target balance must be a positive supported amount.';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date < date '2019-01-01' OR p_start_date > p_end_date OR p_end_date >= current_date - 2 THEN
    RAISE EXCEPTION 'Choose a valid date range ending at least two days in the past.';
  END IF;
  IF p_pairs IS NULL OR p_pairs < 3 OR p_pairs > 400 THEN
    RAISE EXCEPTION 'Choose between 3 and 400 total transactions.';
  END IF;

  SELECT * INTO v_account
  FROM public.bank_accounts
  WHERE id = p_account_id AND is_internal = false
  FOR UPDATE;

  IF NOT FOUND OR v_account.status <> 'active' THEN
    RAISE EXCEPTION 'Active customer account not found.';
  END IF;

  -- Each generated transaction must balance against a treasury account
  -- denominated in the customer's actual account currency.
  v_treasury_id := private.ensure_fx_clearing_account(v_account.currency);
  SELECT * INTO v_treasury
  FROM public.bank_accounts
  WHERE id = v_treasury_id AND is_internal = true
    AND currency = v_account.currency AND status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A matching currency treasury account is not configured.';
  END IF;

  SELECT coalesce(sum(e.amount_minor), 0) INTO v_old_balance
  FROM public.ledger_entries e
  JOIN public.ledger_transactions t ON t.id = e.transaction_id
  WHERE e.account_id = v_account.id AND t.status = 'posted';

  v_credit_count := ceil((p_pairs - 1)::numeric / 2)::integer;
  v_debit_count := floor((p_pairs - 1)::numeric / 2)::integer;

  IF p_target_balance_minor < ceil(greatest(v_credit_count, v_debit_count)::numeric / 0.45)::bigint THEN
    RAISE EXCEPTION 'The target balance is too small for this transaction count. Increase the target balance or choose fewer transactions.';
  END IF;

  v_pool := greatest(
    greatest(v_credit_count, v_debit_count)::bigint,
    floor(p_target_balance_minor * (0.25 + random() * 0.20))::bigint
  );

  v_start := p_start_date::timestamp AT TIME ZONE 'UTC';
  v_end := (p_end_date + 1)::timestamp AT TIME ZONE 'UTC' - interval '1 microsecond';

  WITH weights AS (
    SELECT i, -ln(greatest(random(), 0.000001)) AS w
    FROM generate_series(1, v_credit_count) AS g(i)
  ), parts AS (
    SELECT i, floor((v_pool-v_credit_count)::numeric*w/sum(w) over())::bigint AS extra
    FROM weights
  ), totals AS (
    SELECT i, extra, sum(extra) over() AS allocated FROM parts
  )
  SELECT array_agg((1 + extra + CASE WHEN i=1 THEN v_pool-v_credit_count-allocated ELSE 0 END)::bigint ORDER BY i)
  INTO v_credit_amounts FROM totals;

  WITH weights AS (
    SELECT i, -ln(greatest(random(), 0.000001)) AS w
    FROM generate_series(1, v_debit_count) AS g(i)
  ), parts AS (
    SELECT i, floor((v_pool-v_debit_count)::numeric*w/sum(w) over())::bigint AS extra
    FROM weights
  ), totals AS (
    SELECT i, extra, sum(extra) over() AS allocated FROM parts
  )
  SELECT array_agg((1 + extra + CASE WHEN i=1 THEN v_pool-v_debit_count-allocated ELSE 0 END)::bigint ORDER BY i)
  INTO v_debit_amounts FROM totals;

  v_reference := 'NX'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
  INSERT INTO public.ledger_transactions(reference,transaction_type,status,description,initiated_by,metadata,created_at)
  VALUES (
    v_reference,'deposit','pending','Synthetic demo opening balance',v_admin_id,
    jsonb_build_object('synthetic_demo',true,'event','opening_balance',
      'target_balance_minor',p_target_balance_minor,'requested_transaction_count',p_pairs,
      'currency',v_account.currency),v_start
  ) RETURNING id INTO v_tx_id;

  INSERT INTO public.ledger_entries(transaction_id,account_id,amount_minor,currency,created_at)
  VALUES
    (v_tx_id,v_account.id,p_target_balance_minor,v_account.currency,v_start),
    (v_tx_id,v_treasury.id,-p_target_balance_minor,v_account.currency,v_start);

  IF (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=v_tx_id) <> 2
     OR EXISTS (
       SELECT 1 FROM public.ledger_entries
       WHERE transaction_id=v_tx_id
       GROUP BY currency HAVING sum(amount_minor) <> 0
     ) THEN
    RAISE EXCEPTION 'Generated transaction % failed per-currency ledger validation; nothing was posted.', v_tx_id;
  END IF;

  UPDATE public.ledger_transactions SET status='posted',posted_at=v_start WHERE id=v_tx_id;
  v_opening_reference := v_reference;
  v_total := 1;

  FOR v_i IN 1..v_credit_count LOOP
    v_amount := v_credit_amounts[v_i];
    v_at := v_start + random()*(v_end-v_start);
    v_reference := 'NX'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));

    INSERT INTO public.ledger_transactions(reference,transaction_type,status,description,initiated_by,metadata,created_at)
    VALUES (
      v_reference,'deposit','pending',
      v_credit_descriptions[1+floor(random()*array_length(v_credit_descriptions,1))::integer],
      v_admin_id,
      jsonb_build_object('synthetic_demo',true,'direction','credit','sequence',v_i,
        'amount_minor',v_amount,'requested_transaction_count',p_pairs,'currency',v_account.currency),
      v_at
    ) RETURNING id INTO v_tx_id;

    INSERT INTO public.ledger_entries(transaction_id,account_id,amount_minor,currency,created_at)
    VALUES
      (v_tx_id,v_account.id,v_amount,v_account.currency,v_at),
      (v_tx_id,v_treasury.id,-v_amount,v_account.currency,v_at);

    IF (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=v_tx_id) <> 2
     OR EXISTS (
       SELECT 1 FROM public.ledger_entries
       WHERE transaction_id=v_tx_id
       GROUP BY currency HAVING sum(amount_minor) <> 0
     ) THEN
    RAISE EXCEPTION 'Generated transaction % failed per-currency ledger validation; nothing was posted.', v_tx_id;
  END IF;

  UPDATE public.ledger_transactions SET status='posted',posted_at=v_at WHERE id=v_tx_id;
    v_total := v_total + 1;
  END LOOP;

  FOR v_i IN 1..v_debit_count LOOP
    v_amount := v_debit_amounts[v_i];
    v_at := v_start + random()*(v_end-v_start);
    v_reference := 'NX'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));

    INSERT INTO public.ledger_transactions(reference,transaction_type,status,description,initiated_by,metadata,created_at)
    VALUES (
      v_reference,'withdrawal','pending',
      v_debit_descriptions[1+floor(random()*array_length(v_debit_descriptions,1))::integer],
      v_admin_id,
      jsonb_build_object('synthetic_demo',true,'direction','debit','sequence',v_i,
        'amount_minor',v_amount,'requested_transaction_count',p_pairs,'currency',v_account.currency),
      v_at
    ) RETURNING id INTO v_tx_id;

    INSERT INTO public.ledger_entries(transaction_id,account_id,amount_minor,currency,created_at)
    VALUES
      (v_tx_id,v_account.id,-v_amount,v_account.currency,v_at),
      (v_tx_id,v_treasury.id,v_amount,v_account.currency,v_at);

    IF (SELECT count(*) FROM public.ledger_entries WHERE transaction_id=v_tx_id) <> 2
     OR EXISTS (
       SELECT 1 FROM public.ledger_entries
       WHERE transaction_id=v_tx_id
       GROUP BY currency HAVING sum(amount_minor) <> 0
     ) THEN
    RAISE EXCEPTION 'Generated transaction % failed per-currency ledger validation; nothing was posted.', v_tx_id;
  END IF;

  UPDATE public.ledger_transactions SET status='posted',posted_at=v_at WHERE id=v_tx_id;
    v_total := v_total + 1;
  END LOOP;

  INSERT INTO public.admin_audit_logs(
    admin_user_id,action,entity_type,entity_id,reason,before_state,after_state
  ) VALUES (
    v_admin_id,'generate_demo_history','bank_account',v_account.id::text,
    'Generated clearly labelled synthetic historical ledger activity in the account currency.',
    jsonb_build_object('balance_minor',v_old_balance),
    jsonb_build_object('balance_minor',p_target_balance_minor,'transactions_created',v_total,
      'start_date',p_start_date,'end_date',p_end_date,'synthetic_demo',true,'opening_reference',v_opening_reference,
      'credit_total_minor',v_pool,'debit_total_minor',v_pool,'currency',v_account.currency)
  );

  RETURN QUERY SELECT v_total,v_old_balance + p_target_balance_minor,v_opening_reference;
END;
$function$
;
CREATE OR REPLACE FUNCTION private.admin_generate_demo_history_profiled_range(p_account_id uuid, p_target_balance_minor bigint, p_start_date date, p_end_date date, p_pairs integer DEFAULT 24, p_gender text DEFAULT 'unspecified'::text, p_age_group text DEFAULT '25_34'::text, p_lifestyle text DEFAULT 'balanced'::text)
 RETURNS TABLE(generated_transactions integer, final_balance_minor bigint, opening_reference text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'extensions'
AS $function$
DECLARE
  v_result record;
  v_credit_descriptions text[];
  v_debit_descriptions text[];
BEGIN
  PERFORM set_config('nexora.demo_gender', p_gender, true);
  PERFORM set_config('nexora.demo_age_group', p_age_group, true);
  PERFORM set_config('nexora.demo_lifestyle', p_lifestyle, true);
  IF p_gender NOT IN ('male', 'female', 'unspecified') THEN
    RAISE EXCEPTION 'Choose a valid customer gender profile.';
  END IF;
  IF p_age_group NOT IN ('18_24', '25_34', '35_44', '45_54', '55_plus') THEN
    RAISE EXCEPTION 'Choose a valid customer age range.';
  END IF;
  IF p_lifestyle NOT IN ('student', 'early_career', 'professional', 'business_owner', 'family', 'retired', 'balanced') THEN
    RAISE EXCEPTION 'Choose a valid lifestyle profile.';
  END IF;

  SELECT * INTO v_result
  FROM private.admin_generate_demo_history_range(
    p_account_id, p_target_balance_minor, p_start_date, p_end_date, p_pairs
  );

  CASE p_lifestyle
    WHEN 'student' THEN
      v_credit_descriptions := ARRAY['Student allowance','Scholarship payment','Part-time wages','Freelance project payment','Family support transfer','Internship stipend','Tutoring income','Education grant'];
      v_debit_descriptions := ARRAY['Tuition payment','Textbooks and study materials','Campus accommodation','Mobile data bundle','Public transportation','Groceries and meals','Printing and stationery','Streaming subscription','Study software subscription','Coffee shop purchase'];
    WHEN 'early_career' THEN
      v_credit_descriptions := ARRAY['Monthly salary','Payroll payment','Performance bonus','Freelance project payment','Expense reimbursement','Consulting fee received','Commission received','Savings interest'];
      v_debit_descriptions := ARRAY['Residential rent','Public transportation','Ride-hailing payment','Grocery shopping','Restaurant payment','Mobile airtime and data','Gym membership','Streaming subscription','Clothing purchase','Professional course fee'];
    WHEN 'professional' THEN
      v_credit_descriptions := ARRAY['Monthly salary','Executive bonus','Consulting fee received','Dividend payment','Investment distribution','Professional services income','Expense reimbursement','Interest credit'];
      v_debit_descriptions := ARRAY['Residential rent','Mortgage payment','Insurance premium','Restaurant payment','Flight booking','Hotel accommodation','Vehicle maintenance','Investment contribution','Professional membership','Utility payment'];
    WHEN 'business_owner' THEN
      v_credit_descriptions := ARRAY['Business revenue','Client invoice settlement','Point of sale settlement','Marketplace payout','Contract milestone payment','Wholesale payment','Service invoice paid','Commercial rent received'];
      v_debit_descriptions := ARRAY['Supplier invoice','Inventory purchase','Staff payroll','Commercial rent','Business utilities','Marketing campaign','Courier and delivery','Tax payment','Equipment purchase','Business insurance premium'];
    WHEN 'family' THEN
      v_credit_descriptions := ARRAY['Monthly salary','Second household income','Business revenue','Family benefit payment','Rental income','Investment distribution','Expense reimbursement','Bonus payment'];
      v_debit_descriptions := ARRAY['Grocery shopping','School fees','Residential rent','Electricity bill','Water bill','Healthcare expenses','Pharmacy purchase','Family transportation','Insurance premium','Home repairs','Internet subscription'];
    WHEN 'retired' THEN
      v_credit_descriptions := ARRAY['Pension payment','Retirement benefit','Dividend payment','Investment distribution','Rental income','Interest credit','Insurance reimbursement','Family support transfer'];
      v_debit_descriptions := ARRAY['Medical expenses','Pharmacy purchase','Grocery shopping','Utility payment','Residential maintenance','Insurance premium','Transportation fare','Restaurant payment','Travel expenses','Home repairs'];
    ELSE
      v_credit_descriptions := ARRAY['Salary payment','Monthly payroll','Business revenue','Client invoice settlement','Freelance project payment','Consulting fee received','Rental income','Investment distribution','Dividend payment','Interest credit','Online store payout','Commission received','Customer payment','Cash deposit','Transfer received','Bonus payment'];
      v_debit_descriptions := ARRAY['Grocery shopping','Supermarket purchase','Electricity bill','Internet subscription','Mobile airtime and data','Residential rent','Fuel purchase','Transportation fare','Ride-hailing payment','Restaurant payment','Food delivery','Medical expenses','Pharmacy purchase','School fees','Online shopping','Clothing purchase','Insurance premium','Flight booking','Hotel accommodation','Vehicle maintenance','Software subscription','Gym membership','Streaming subscription','Card payment','Supplier invoice','Entertainment expense','Tax payment','Charitable donation'];
  END CASE;

  -- Age band adds relevant life-stage expenses and income patterns to the
  -- selected lifestyle pool. Gender is deliberately not used to stereotype spending.
  CASE p_age_group
    WHEN '18_24' THEN
      v_credit_descriptions := v_credit_descriptions || ARRAY['Internship stipend','Student grant','Part-time wages'];
      v_debit_descriptions := v_debit_descriptions || ARRAY['Exam fees','Campus accommodation','Learning materials','Mobile data bundle'];
    WHEN '25_34' THEN
      v_credit_descriptions := v_credit_descriptions || ARRAY['Career bonus','Freelance side income','Professional contract payment'];
      v_debit_descriptions := v_debit_descriptions || ARRAY['Career training','Gym membership','Travel booking','First home savings'];
    WHEN '35_44' THEN
      v_credit_descriptions := v_credit_descriptions || ARRAY['Household second income','Business side income','Performance bonus'];
      v_debit_descriptions := v_debit_descriptions || ARRAY['Childcare payment','School fees','Mortgage payment','Family healthcare'];
    WHEN '45_54' THEN
      v_credit_descriptions := v_credit_descriptions || ARRAY['Investment income','Annual performance bonus','Rental income'];
      v_debit_descriptions := v_debit_descriptions || ARRAY['University tuition','Life insurance premium','Home renovation','Investment contribution'];
    WHEN '55_plus' THEN
      v_credit_descriptions := v_credit_descriptions || ARRAY['Pension payment','Retirement benefit','Investment distribution'];
      v_debit_descriptions := v_debit_descriptions || ARRAY['Medical expenses','Prescription and pharmacy','Retirement travel','Home maintenance'];
  END CASE;

  INSERT INTO public.admin_audit_logs(
    admin_user_id, action, entity_type, entity_id, reason, before_state, after_state
  ) VALUES (
    auth.uid(), 'configure_demo_history_profile', 'bank_account', p_account_id::text,
    'Applied a selected synthetic customer profile to generated account history.',
    '{}'::jsonb,
    jsonb_build_object('gender', p_gender, 'age_group', p_age_group, 'lifestyle', p_lifestyle, 'synthetic_demo', true)
  );

  RETURN QUERY SELECT v_result.generated_transactions, v_result.final_balance_minor, v_result.opening_reference;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.admin_generate_demo_history_range(p_account_id uuid, p_target_balance_minor bigint, p_start_date date, p_end_date date, p_pairs integer, p_gender text, p_age_group text, p_lifestyle text)
 RETURNS TABLE(generated_transactions integer, final_balance_minor bigint, opening_reference text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT private.is_staff_admin() THEN RAISE EXCEPTION 'Administrator access required.'; END IF;
 RETURN QUERY SELECT * FROM private.admin_generate_demo_history_profiled_range(
  p_account_id,p_target_balance_minor,p_start_date,p_end_date,p_pairs,p_gender,p_age_group,p_lifestyle
 );
END;
$function$
;

REVOKE ALL ON FUNCTION private.admin_generate_demo_history_range(uuid,bigint,date,date,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.admin_generate_demo_history_profiled_range(uuid,bigint,date,date,integer,text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.admin_generate_demo_history_range(uuid,bigint,date,date,integer,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_generate_demo_history_range(uuid,bigint,date,date,integer,text,text,text) TO authenticated;
