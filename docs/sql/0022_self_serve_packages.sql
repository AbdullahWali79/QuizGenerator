-- Anyone signed in with a verified email can buy a package (Quiz-WCIS).
-- A user who is not an admin yet sends a payment like an admin does; when the super admin
-- verifies it, the user is added to admins (or switched back on) and the month opens.
-- Builds on docs/sql/0021_admin_packages.sql.

-- Payments now belong to an email that may not be an admin yet, and history stays when an admin is deleted.
ALTER TABLE public.package_payments DROP CONSTRAINT IF EXISTS package_payments_admin_email_fkey;

CREATE OR REPLACE FUNCTION public.my_package() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'plan', public.active_plan(public.current_email()),
    'ends_at', (SELECT max(ends_at) FROM public.package_payments
                WHERE admin_email = public.current_email() AND status = 'approved' AND ends_at > now()),
    'pending', (SELECT jsonb_build_object('plan', plan, 'amount', amount, 'transaction_id', transaction_id, 'created_at', created_at)
                FROM public.package_payments WHERE admin_email = public.current_email() AND status = 'pending'),
    'last_rejected', (SELECT jsonb_build_object('plan', plan, 'transaction_id', transaction_id, 'review_note', review_note, 'reviewed_at', reviewed_at)
                      FROM public.package_payments WHERE admin_email = public.current_email() AND status = 'rejected'
                      AND reviewed_at > coalesce((SELECT max(created_at) FROM public.package_payments
                                                  WHERE admin_email = public.current_email() AND status <> 'rejected'), '-infinity')
                      ORDER BY reviewed_at DESC LIMIT 1),
    'logo', coalesce((SELECT logo FROM public.admins WHERE email = public.current_email()), ''),
    'bank', (SELECT jsonb_build_object('bank_name', pay_bank_name, 'account_title', pay_account_title,
                                       'account_number', pay_account_number, 'note', pay_note)
             FROM public.app_config WHERE id = 1)
  )
  WHERE public.current_email() <> ''
$$;
REVOKE ALL ON FUNCTION public.my_package() FROM public;
GRANT EXECUTE ON FUNCTION public.my_package() TO authenticated;

CREATE OR REPLACE FUNCTION public.request_package(p_plan text, p_transaction_id text, p_bank_name text, p_account_holder text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_email text := public.current_email();
  v_id uuid;
BEGIN
  IF v_email = '' THEN
    RAISE EXCEPTION 'Sign in with a verified Google account to buy a package';
  END IF;
  IF public.is_super_admin() THEN
    RAISE EXCEPTION 'The super admin does not need a package';
  END IF;
  IF public.plan_price(p_plan) IS NULL THEN
    RAISE EXCEPTION 'Choose a package';
  END IF;
  IF length(btrim(coalesce(p_transaction_id, ''))) < 3 THEN
    RAISE EXCEPTION 'Enter the transaction ID';
  END IF;
  IF length(btrim(coalesce(p_bank_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Enter the bank you sent the payment from';
  END IF;
  IF length(btrim(coalesce(p_account_holder, ''))) < 2 THEN
    RAISE EXCEPTION 'Enter the account holder name';
  END IF;
  IF EXISTS (SELECT 1 FROM public.package_payments WHERE admin_email = v_email AND status = 'pending') THEN
    RAISE EXCEPTION 'You already have a payment waiting for verification';
  END IF;
  IF EXISTS (SELECT 1 FROM public.package_payments
             WHERE lower(transaction_id) = lower(btrim(p_transaction_id)) AND status <> 'rejected') THEN
    RAISE EXCEPTION 'This transaction ID was already used';
  END IF;
  INSERT INTO public.package_payments (admin_email, plan, amount, transaction_id, bank_name, account_holder)
  VALUES (v_email, p_plan, public.plan_price(p_plan), btrim(p_transaction_id), btrim(p_bank_name), btrim(p_account_holder))
  RETURNING id INTO v_id;
  RETURN v_id;
END
$$;

-- Verifying a payment also makes the payer an active admin.
CREATE OR REPLACE FUNCTION public.review_package_payment(p_id uuid, p_approve boolean, p_note text DEFAULT '')
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_row public.package_payments;
  v_start timestamptz;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only the super admin can verify payments';
  END IF;
  SELECT * INTO v_row FROM public.package_payments WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_row.status <> 'pending' THEN
    RAISE EXCEPTION 'This payment is no longer waiting for verification';
  END IF;
  IF p_approve THEN
    INSERT INTO public.admins (email, display_name, active)
    VALUES (v_row.admin_email, v_row.account_holder, true)
    ON CONFLICT (email) DO UPDATE SET active = true;
    SELECT greatest(now(), coalesce(max(ends_at), now())) INTO v_start
    FROM public.package_payments
    WHERE admin_email = v_row.admin_email AND status = 'approved' AND ends_at > now();
    UPDATE public.package_payments
    SET status = 'approved', reviewed_at = now(), review_note = coalesce(p_note, ''),
        starts_at = v_start, ends_at = v_start + interval '1 month'
    WHERE id = p_id;
  ELSE
    UPDATE public.package_payments
    SET status = 'rejected', reviewed_at = now(), review_note = coalesce(p_note, '')
    WHERE id = p_id;
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';
