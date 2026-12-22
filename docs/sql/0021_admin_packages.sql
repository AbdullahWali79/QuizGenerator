-- Paid monthly packages for admins (Quiz-WCIS).
-- Admins pay by bank transfer, send the transaction ID, their bank and the account holder name,
-- and the super admin verifies it. An approved payment opens the package for one month.
-- Plans: basic (Rs 1,000 / month) and pro (Rs 2,000 / month, adds the admin's own logo).
-- Without an active package an admin can still see old quizzes and results, end live quizzes and
-- delete files, but cannot create a quiz or start a draft. The super admin needs no package.

ALTER TABLE public.app_config
  ADD COLUMN IF NOT EXISTS pay_bank_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pay_account_title text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pay_account_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pay_note text NOT NULL DEFAULT '';

ALTER TABLE public.admins
  ADD COLUMN IF NOT EXISTS logo text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.package_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_email text NOT NULL REFERENCES public.admins(email) ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('basic', 'pro')),
  amount int NOT NULL CHECK (amount > 0),
  transaction_id text NOT NULL CHECK (length(transaction_id) BETWEEN 3 AND 100),
  bank_name text NOT NULL CHECK (length(bank_name) BETWEEN 2 AND 100),
  account_holder text NOT NULL CHECK (length(account_holder) BETWEEN 2 AND 100),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS package_payments_txn_idx
  ON public.package_payments (lower(transaction_id)) WHERE status <> 'rejected';
CREATE UNIQUE INDEX IF NOT EXISTS package_payments_one_pending_idx
  ON public.package_payments (admin_email) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS package_payments_admin_idx ON public.package_payments (admin_email, ends_at);

GRANT SELECT ON public.package_payments TO authenticated;
GRANT ALL ON public.package_payments TO service_role;
ALTER TABLE public.package_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "package payments select" ON public.package_payments;
CREATE POLICY "package payments select" ON public.package_payments FOR SELECT TO authenticated
USING ((SELECT public.is_super_admin()) OR admin_email = (SELECT public.current_email()));

CREATE OR REPLACE FUNCTION public.plan_price(p_plan text) RETURNS int
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$ SELECT CASE p_plan WHEN 'basic' THEN 1000 WHEN 'pro' THEN 2000 END $$;

-- The plan that is open right now for this admin, or NULL. Pro wins when both overlap.
CREATE OR REPLACE FUNCTION public.active_plan(p_email text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.plan FROM public.package_payments p
  WHERE p.admin_email = lower(p_email) AND p.status = 'approved'
    AND p.starts_at <= now() AND p.ends_at > now()
  ORDER BY (p.plan = 'pro') DESC, p.ends_at DESC
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.active_plan(text) FROM public;
GRANT EXECUTE ON FUNCTION public.active_plan(text) TO authenticated;

-- What the signed-in admin sees on their page.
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
  WHERE public.is_active_admin() OR public.is_super_admin()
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
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active admin can buy a package';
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
REVOKE ALL ON FUNCTION public.request_package(text, text, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.request_package(text, text, text, text) TO authenticated;

-- Super admin approves (opens one month, after any month still running) or rejects a payment.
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
REVOKE ALL ON FUNCTION public.review_package_payment(uuid, boolean, text) FROM public;
GRANT EXECUTE ON FUNCTION public.review_package_payment(uuid, boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_payment_info(p_bank_name text, p_account_title text, p_account_number text, p_note text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only the super admin can change the payment details';
  END IF;
  UPDATE public.app_config
  SET pay_bank_name = left(btrim(coalesce(p_bank_name, '')), 100),
      pay_account_title = left(btrim(coalesce(p_account_title, '')), 100),
      pay_account_number = left(btrim(coalesce(p_account_number, '')), 100),
      pay_note = left(btrim(coalesce(p_note, '')), 500)
  WHERE id = 1;
END
$$;
REVOKE ALL ON FUNCTION public.set_payment_info(text, text, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.set_payment_info(text, text, text, text) TO authenticated;

-- Pro admins set their own logo (a small browser-made image data URL); '' removes it.
CREATE OR REPLACE FUNCTION public.set_admin_logo(p_logo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active admin can set a logo';
  END IF;
  IF coalesce(p_logo, '') <> '' THEN
    IF public.active_plan(public.current_email()) IS DISTINCT FROM 'pro' THEN
      RAISE EXCEPTION 'Your own logo is part of the Pro package';
    END IF;
    IF p_logo !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' OR length(p_logo) > 400000 THEN
      RAISE EXCEPTION 'The logo must be a PNG, JPG or WebP image under 300 KB';
    END IF;
  END IF;
  UPDATE public.admins SET logo = coalesce(p_logo, '') WHERE email = public.current_email();
END
$$;
REVOKE ALL ON FUNCTION public.set_admin_logo(text) FROM public;
GRANT EXECUTE ON FUNCTION public.set_admin_logo(text) TO authenticated;

-- The logo students see on a quiz: the owner's, only while their Pro package is open.
CREATE OR REPLACE FUNCTION public.quiz_logo(p_quiz_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.active_plan(q.admin_email) = 'pro' THEN a.logo ELSE '' END
  FROM public.quizzes q JOIN public.admins a ON a.email = q.admin_email
  WHERE q.id = p_quiz_id
$$;
REVOKE ALL ON FUNCTION public.quiz_logo(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.quiz_logo(uuid) TO authenticated;

-- Creating a quiz needs an open package.
DROP POLICY IF EXISTS "quizzes insert" ON public.quizzes;
CREATE POLICY "quizzes insert" ON public.quizzes FOR INSERT TO authenticated
WITH CHECK (admin_email = (SELECT public.current_email()) AND (SELECT public.is_active_admin())
  AND (SELECT public.active_plan(public.current_email())) IS NOT NULL);

-- Starting a draft also needs an open package, unless the super admin starts it.
CREATE OR REPLACE FUNCTION public.guard_quiz_package() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'live' AND OLD.status IS DISTINCT FROM 'live'
     AND NOT public.is_super_admin() AND public.active_plan(NEW.admin_email) IS NULL THEN
    RAISE EXCEPTION 'Your package has expired. Buy a package to start a quiz.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS guard_quiz_package ON public.quizzes;
CREATE TRIGGER guard_quiz_package BEFORE UPDATE ON public.quizzes
FOR EACH ROW EXECUTE FUNCTION public.guard_quiz_package();

-- Super admin: delete the files of every quiz an admin owns that is not live. Results stay.
CREATE OR REPLACE FUNCTION public.delete_admin_quiz_files(p_admin_email text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_done int;
  v_live int;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only the super admin can do this';
  END IF;
  UPDATE public.quizzes
  SET status = 'ended', questions = '[]'::jsonb, answer_key = '[]'::jsonb, file_deleted = true
  WHERE admin_email = lower(p_admin_email) AND status <> 'live' AND NOT file_deleted;
  GET DIAGNOSTICS v_done = ROW_COUNT;
  SELECT count(*) INTO v_live FROM public.quizzes WHERE admin_email = lower(p_admin_email) AND status = 'live';
  RETURN jsonb_build_object('deleted', v_done, 'live_skipped', v_live);
END
$$;
REVOKE ALL ON FUNCTION public.delete_admin_quiz_files(text) FROM public;
GRANT EXECUTE ON FUNCTION public.delete_admin_quiz_files(text) TO authenticated;

DROP FUNCTION IF EXISTS public.debug_whoami();
NOTIFY pgrst, 'reload schema';
