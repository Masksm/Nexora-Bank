-- Apply synthetic profile details at INSERT time. Posted ledger rows remain immutable.
CREATE OR REPLACE FUNCTION public.apply_synthetic_demo_profile_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_gender text := current_setting('nexora.demo_gender', true);
  v_age text := current_setting('nexora.demo_age_group', true);
  v_lifestyle text := current_setting('nexora.demo_lifestyle', true);
  v_credits text[];
  v_debits text[];
BEGIN
  IF coalesce((NEW.metadata->>'synthetic_demo')::boolean, false) IS NOT TRUE
     OR v_lifestyle IS NULL OR v_lifestyle = '' THEN
    RETURN NEW;
  END IF;

  IF NEW.metadata->>'event' = 'opening_balance' THEN
    NEW.metadata := NEW.metadata || jsonb_build_object('customer_profile', jsonb_build_object(
      'gender', v_gender, 'age_group', v_age, 'lifestyle', v_lifestyle));
    RETURN NEW;
  END IF;

  CASE v_lifestyle
    WHEN 'student' THEN
      v_credits := ARRAY['Student allowance','Scholarship payment','Part-time wages','Family support transfer','Internship stipend','Tutoring income','Education grant'];
      v_debits := ARRAY['Tuition payment','Textbooks and study materials','Campus accommodation','Mobile data bundle','Public transportation','Groceries and meals','Printing and stationery','Study software subscription'];
    WHEN 'early_career' THEN
      v_credits := ARRAY['Monthly salary','Payroll payment','Performance bonus','Freelance project payment','Expense reimbursement','Commission received'];
      v_debits := ARRAY['Residential rent','Public transportation','Ride-hailing payment','Grocery shopping','Restaurant payment','Mobile airtime and data','Gym membership','Professional course fee'];
    WHEN 'professional' THEN
      v_credits := ARRAY['Monthly salary','Executive bonus','Consulting fee received','Dividend payment','Investment distribution','Professional services income'];
      v_debits := ARRAY['Residential rent','Mortgage payment','Insurance premium','Restaurant payment','Flight booking','Hotel accommodation','Vehicle maintenance','Investment contribution'];
    WHEN 'business_owner' THEN
      v_credits := ARRAY['Business revenue','Client invoice settlement','Point of sale settlement','Marketplace payout','Contract milestone payment','Wholesale payment'];
      v_debits := ARRAY['Supplier invoice','Inventory purchase','Staff payroll','Commercial rent','Business utilities','Marketing campaign','Courier and delivery','Tax payment'];
    WHEN 'family' THEN
      v_credits := ARRAY['Monthly salary','Second household income','Business revenue','Family benefit payment','Rental income','Investment distribution'];
      v_debits := ARRAY['Grocery shopping','School fees','Residential rent','Electricity bill','Healthcare expenses','Pharmacy purchase','Family transportation','Home repairs'];
    WHEN 'retired' THEN
      v_credits := ARRAY['Pension payment','Retirement benefit','Dividend payment','Investment distribution','Rental income','Interest credit'];
      v_debits := ARRAY['Medical expenses','Pharmacy purchase','Grocery shopping','Utility payment','Residential maintenance','Insurance premium','Transportation fare','Home repairs'];
    ELSE
      v_credits := ARRAY['Salary payment','Monthly payroll','Business revenue','Client invoice settlement','Freelance project payment','Consulting fee received','Rental income','Investment distribution','Dividend payment','Interest credit','Online store payout','Commission received','Customer payment','Cash deposit','Transfer received','Bonus payment'];
      v_debits := ARRAY['Grocery shopping','Supermarket purchase','Electricity bill','Internet subscription','Mobile airtime and data','Residential rent','Fuel purchase','Transportation fare','Ride-hailing payment','Restaurant payment','Food delivery','Medical expenses','Pharmacy purchase','School fees','Online shopping','Clothing purchase','Insurance premium','Flight booking','Hotel accommodation','Vehicle maintenance','Software subscription','Gym membership','Card payment','Supplier invoice','Entertainment expense','Tax payment'];
  END CASE;

  IF v_age = '18_24' THEN
    v_credits := v_credits || ARRAY['Internship stipend','Student grant','Part-time wages'];
    v_debits := v_debits || ARRAY['Exam fees','Campus accommodation','Learning materials','Mobile data bundle'];
  ELSIF v_age = '25_34' THEN
    v_credits := v_credits || ARRAY['Career bonus','Freelance side income','Professional contract payment'];
    v_debits := v_debits || ARRAY['Career training','Gym membership','Travel booking','First home savings'];
  ELSIF v_age = '35_44' THEN
    v_credits := v_credits || ARRAY['Household second income','Business side income','Performance bonus'];
    v_debits := v_debits || ARRAY['Childcare payment','School fees','Mortgage payment','Family healthcare'];
  ELSIF v_age = '45_54' THEN
    v_credits := v_credits || ARRAY['Investment income','Annual performance bonus','Rental income'];
    v_debits := v_debits || ARRAY['University tuition','Life insurance premium','Home renovation','Investment contribution'];
  ELSIF v_age = '55_plus' THEN
    v_credits := v_credits || ARRAY['Pension payment','Retirement benefit','Investment distribution'];
    v_debits := v_debits || ARRAY['Medical expenses','Prescription and pharmacy','Retirement travel','Home maintenance'];
  END IF;

  IF NEW.metadata->>'direction' = 'credit' THEN
    NEW.description := v_credits[1 + floor(random() * array_length(v_credits, 1))::integer];
  ELSIF NEW.metadata->>'direction' = 'debit' THEN
    NEW.description := v_debits[1 + floor(random() * array_length(v_debits, 1))::integer];
  END IF;

  NEW.metadata := NEW.metadata || jsonb_build_object('customer_profile', jsonb_build_object(
    'gender', v_gender, 'age_group', v_age, 'lifestyle', v_lifestyle));
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_synthetic_demo_profile_before_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS apply_synthetic_demo_profile_before_insert ON public.ledger_transactions;
CREATE TRIGGER apply_synthetic_demo_profile_before_insert
BEFORE INSERT ON public.ledger_transactions
FOR EACH ROW EXECUTE FUNCTION public.apply_synthetic_demo_profile_before_insert();

DO $migration$
DECLARE
  v_def text;
  v_old text := $old$  UPDATE public.ledger_transactions t
  SET
    description = CASE
      WHEN t.metadata->>'event' = 'opening_balance' THEN t.description
      WHEN t.metadata->>'direction' = 'credit' THEN v_credit_descriptions[1 + floor(random() * array_length(v_credit_descriptions, 1))::integer]
      WHEN t.metadata->>'direction' = 'debit' THEN v_debit_descriptions[1 + floor(random() * array_length(v_debit_descriptions, 1))::integer]
      ELSE t.description
    END,
    metadata = t.metadata || jsonb_build_object('customer_profile', jsonb_build_object(
      'gender', p_gender, 'age_group', p_age_group, 'lifestyle', p_lifestyle
    ))
  FROM (
    SELECT DISTINCT le.transaction_id FROM public.ledger_entries le
    WHERE le.account_id = p_account_id
  ) generated
  WHERE t.id = generated.transaction_id
    AND coalesce((t.metadata->>'synthetic_demo')::boolean, false) = true;

$old$;
BEGIN
  v_def := pg_get_functiondef('private.admin_generate_demo_history_profiled(uuid,bigint,integer,integer,text,text,text)'::regprocedure);
  IF position(v_old in v_def) = 0 THEN
    RAISE EXCEPTION 'Expected post-generation UPDATE block was not found; refusing to rewrite function.';
  END IF;
  v_def := replace(v_def, v_old, '');
  v_def := replace(v_def,
    'BEGIN' || chr(10) || '  IF p_gender NOT IN',
    'BEGIN' || chr(10) ||
    '  PERFORM set_config(''nexora.demo_gender'', p_gender, true);' || chr(10) ||
    '  PERFORM set_config(''nexora.demo_age_group'', p_age_group, true);' || chr(10) ||
    '  PERFORM set_config(''nexora.demo_lifestyle'', p_lifestyle, true);' || chr(10) ||
    '  IF p_gender NOT IN');
  EXECUTE v_def;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
