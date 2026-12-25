-- Super admin controls for each admin (Quiz-WCIS): remove a package, switch off single features,
-- hide watermarks and branding on any package, and set limits that replace the package's own.
-- Builds on docs/sql/0025_premium_package.sql. Safe to re-run.

-- 1. The settings, kept with the admin so they outlast a package. -----------------------------------
-- blocked_features: must match FEATURES in src/lib/admin-controls.ts.
-- package_quiz_limit / package_student_limit: NULL = the package's own limit, 0 = no limit.
-- package_ai_limit: NULL = 300 a month. It has no "no limit", because every AI question costs money.
ALTER TABLE public.admins
  ADD COLUMN IF NOT EXISTS blocked_features text[] NOT NULL DEFAULT '{}'
    CHECK (blocked_features <@ ARRAY['logo', 'watermark', 'ai', 'bank', 'copy', 'analysis', 'marks', 'certificate']),
  ADD COLUMN IF NOT EXISTS hide_student_watermark boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hide_app_branding boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS package_quiz_limit int CHECK (package_quiz_limit BETWEEN 0 AND 100000),
  ADD COLUMN IF NOT EXISTS package_student_limit int CHECK (package_student_limit BETWEEN 0 AND 100000),
  ADD COLUMN IF NOT EXISTS package_ai_limit int CHECK (package_ai_limit BETWEEN 1 AND 5000);

CREATE OR REPLACE FUNCTION public.feature_blocked(p_email text, p_feature text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT exists (SELECT 1 FROM public.admins WHERE email = lower(p_email) AND p_feature = ANY (blocked_features)) $$;
REVOKE ALL ON FUNCTION public.feature_blocked(text, text) FROM PUBLIC;

-- 2. Limits. Everything that checks a limit reads it from here, so this is the only place to change. --
CREATE OR REPLACE FUNCTION public.open_package(p_email text) RETURNS SETOF public.package_payments
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT r.* FROM public.package_payments p
  LEFT JOIN public.admins a ON a.email = p.admin_email
  CROSS JOIN LATERAL jsonb_populate_record(p, jsonb_build_object(
    'quiz_limit', CASE WHEN a.package_quiz_limit IS NULL THEN p.quiz_limit ELSE nullif(a.package_quiz_limit, 0) END,
    'student_limit', CASE WHEN a.package_student_limit IS NULL THEN p.student_limit ELSE nullif(a.package_student_limit, 0) END
  )) r
  WHERE p.admin_email = lower(p_email) AND p.status = 'approved'
    AND p.starts_at <= now() AND p.ends_at > now()
  ORDER BY public.plan_rank(p.plan) DESC, p.ends_at DESC
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.open_package(text) FROM PUBLIC;

-- guard_quiz_package from 0024; only the message no longer says Basic.
CREATE OR REPLACE FUNCTION public.guard_quiz_package() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_pkg public.package_payments;
BEGIN
  IF NEW.status <> 'live' OR (TG_OP = 'UPDATE' AND OLD.status = 'live') THEN
    RETURN NEW;
  END IF;
  -- One start at a time per admin, so two tabs cannot both take the last quiz.
  PERFORM pg_advisory_xact_lock(hashtextextended('quiz_start:' || lower(NEW.admin_email), 0));
  SELECT * INTO v_pkg FROM public.open_package(NEW.admin_email);
  IF NOT public.is_super_admin() THEN
    IF v_pkg.id IS NULL THEN
      RAISE EXCEPTION 'Your package has expired. Buy a package to start a quiz.';
    END IF;
    IF v_pkg.quiz_limit IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.quiz_starts WHERE quiz_id = NEW.id)
       AND public.package_quizzes_used(NEW.admin_email, v_pkg.starts_at) >= v_pkg.quiz_limit THEN
      RAISE EXCEPTION 'You have used all % quizzes of your package this month. You can still restart quizzes you already started.', v_pkg.quiz_limit;
    END IF;
  END IF;
  -- The student limit is kept with the quiz, so it does not change if the package ends mid-quiz.
  INSERT INTO public.quiz_starts (quiz_id, admin_email, student_limit)
  VALUES (NEW.id, lower(NEW.admin_email), v_pkg.student_limit)
  ON CONFLICT (quiz_id) DO UPDATE SET student_limit = EXCLUDED.student_limit;
  RETURN NEW;
END
$$;

-- ai_quota from 0025, with the admin's own limit.
CREATE OR REPLACE FUNCTION public.ai_quota() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object('limit', coalesce((
    SELECT package_ai_limit FROM public.admins WHERE email = public.current_email()), 300), 'used', coalesce((
    SELECT sum(coalesce(u.made, u.requested)) FROM public.ai_usage u, public.open_package(public.current_email()) p
    WHERE u.admin_email = public.current_email() AND u.created_at >= p.starts_at), 0))
$$;

-- 3. Features. ---------------------------------------------------------------------------------------
-- The labels are the ones copy_quiz, bank_save and ai_begin pass.
CREATE OR REPLACE FUNCTION public.require_premium(p_feature text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_active_admin() OR public.active_plan(public.current_email()) IS DISTINCT FROM 'premium' THEN
    RAISE EXCEPTION '% is part of the Premium package.', p_feature;
  END IF;
  IF public.feature_blocked(public.current_email(),
       CASE p_feature WHEN 'Quiz copy' THEN 'copy' WHEN 'The question bank' THEN 'bank' WHEN 'AI questions' THEN 'ai' END) THEN
    RAISE EXCEPTION 'The super admin has switched this off for you: %.', p_feature;
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.require_premium(text) FROM PUBLIC;

-- guard_quiz_marking from 0025, checking marks and certificates separately.
CREATE OR REPLACE FUNCTION public.guard_quiz_marking() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_old jsonb := '[]'::jsonb;
  v_marks boolean := false;
  v_cert boolean := false;
  e jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_old := OLD.questions;
    IF NEW.negative_marks IS DISTINCT FROM OLD.negative_marks THEN
      IF OLD.status <> 'draft' THEN
        RAISE EXCEPTION 'Negative marking can only change before the quiz starts.';
      END IF;
      v_marks := NEW.negative_marks > 0;
    END IF;
    IF NEW.certificate_percent IS DISTINCT FROM OLD.certificate_percent AND NEW.certificate_percent IS NOT NULL THEN
      v_cert := true;
    END IF;
  ELSE
    v_marks := NEW.negative_marks > 0;
    v_cert := NEW.certificate_percent IS NOT NULL;
  END IF;
  IF NEW.questions IS DISTINCT FROM v_old AND jsonb_typeof(NEW.questions) = 'array' THEN
    FOR e IN SELECT value FROM jsonb_array_elements(NEW.questions) WHERE value ? 'marks' LOOP
      IF jsonb_typeof(e->'marks') <> 'number' OR (e->>'marks')::numeric <= 0 OR (e->>'marks')::numeric > 100 THEN
        RAISE EXCEPTION 'Marks for a question must be more than 0 and at most 100.';
      END IF;
      -- Questions that already had these marks may stay after the package ends.
      IF NOT v_marks AND NOT v_old @> jsonb_build_array(e) THEN
        v_marks := true;
      END IF;
    END LOOP;
  END IF;
  IF (v_marks OR v_cert) AND NOT public.is_super_admin() THEN
    IF public.active_plan(NEW.admin_email) IS DISTINCT FROM 'premium' THEN
      RAISE EXCEPTION 'Marks per question, negative marking and certificates are part of the Premium package.';
    END IF;
    IF v_marks AND public.feature_blocked(NEW.admin_email, 'marks') THEN
      RAISE EXCEPTION 'The super admin has switched off marks per question and negative marking for you.';
    END IF;
    IF v_cert AND public.feature_blocked(NEW.admin_email, 'certificate') THEN
      RAISE EXCEPTION 'The super admin has switched off certificates for you.';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- 4. Watermarks and branding. ------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_admin_logo(p_logo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active admin can set a logo';
  END IF;
  IF coalesce(p_logo, '') <> '' THEN
    IF coalesce(public.active_plan(public.current_email()), '') NOT IN ('pro', 'premium') THEN
      RAISE EXCEPTION 'Your own logo is part of the Pro and Premium packages';
    END IF;
    IF public.feature_blocked(public.current_email(), 'logo') THEN
      RAISE EXCEPTION 'The super admin has switched off your own logo';
    END IF;
    IF p_logo !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' OR length(p_logo) > 400000 THEN
      RAISE EXCEPTION 'The logo must be a PNG, JPG or WebP image under 300 KB';
    END IF;
  END IF;
  UPDATE public.admins SET logo = coalesce(p_logo, '') WHERE email = public.current_email();
END
$$;

CREATE OR REPLACE FUNCTION public.set_admin_watermark(p_text text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_text text := btrim(regexp_replace(coalesce(p_text, ''), '[[:cntrl:]]+', ' ', 'g'));
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active admin can set a watermark';
  END IF;
  IF v_text <> '' AND coalesce(public.active_plan(public.current_email()), '') NOT IN ('pro', 'premium') THEN
    RAISE EXCEPTION 'Your own watermark is part of the Pro and Premium packages';
  END IF;
  IF v_text <> '' AND public.feature_blocked(public.current_email(), 'watermark') THEN
    RAISE EXCEPTION 'The super admin has switched off your own watermark';
  END IF;
  IF length(v_text) > 40 THEN
    RAISE EXCEPTION 'The watermark can be at most 40 characters';
  END IF;
  UPDATE public.admins SET watermark = v_text WHERE email = public.current_email();
END
$$;

CREATE OR REPLACE FUNCTION public.quiz_logo(p_quiz_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.active_plan(q.admin_email) IN ('pro', 'premium')
    AND NOT public.feature_blocked(q.admin_email, 'logo') THEN a.logo ELSE '' END
  FROM public.quizzes q JOIN public.admins a ON a.email = q.admin_email
  WHERE q.id = p_quiz_id
$$;

CREATE OR REPLACE FUNCTION public.quiz_watermark(p_quiz_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.active_plan(q.admin_email) IN ('pro', 'premium')
    AND NOT public.feature_blocked(q.admin_email, 'watermark') THEN a.watermark ELSE '' END
  FROM public.quizzes q JOIN public.admins a ON a.email = q.admin_email
  WHERE q.id = p_quiz_id
$$;

-- What to leave out on the quiz page and in the PDFs, on any package or none.
CREATE OR REPLACE FUNCTION public.quiz_branding(p_quiz_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object('hide_student_watermark', a.hide_student_watermark, 'hide_app_branding', a.hide_app_branding)
  FROM public.quizzes q JOIN public.admins a ON a.email = q.admin_email
  WHERE q.id = p_quiz_id AND auth.uid() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.quiz_branding(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.quiz_branding(uuid) TO authenticated;

-- my_package from 0024, plus the switched-off features.
CREATE OR REPLACE FUNCTION public.my_package() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'plan', public.active_plan(public.current_email()),
    'ends_at', (SELECT max(ends_at) FROM public.package_payments
                WHERE admin_email = public.current_email() AND status = 'approved' AND ends_at > now()),
    'quiz_limit', (SELECT quiz_limit FROM public.open_package(public.current_email())),
    'student_limit', (SELECT student_limit FROM public.open_package(public.current_email())),
    'quizzes_used', coalesce((SELECT public.package_quizzes_used(public.current_email(), starts_at)
                              FROM public.open_package(public.current_email())), 0),
    'pending', (SELECT jsonb_build_object('plan', plan, 'amount', amount, 'transaction_id', transaction_id, 'created_at', created_at)
                FROM public.package_payments WHERE admin_email = public.current_email() AND status = 'pending'),
    'last_rejected', (SELECT jsonb_build_object('plan', plan, 'transaction_id', transaction_id, 'review_note', review_note, 'reviewed_at', reviewed_at)
                      FROM public.package_payments WHERE admin_email = public.current_email() AND status = 'rejected'
                      AND reviewed_at > coalesce((SELECT max(created_at) FROM public.package_payments
                                                  WHERE admin_email = public.current_email() AND status <> 'rejected'), '-infinity')
                      ORDER BY reviewed_at DESC LIMIT 1),
    'blocked', coalesce((SELECT to_jsonb(blocked_features) FROM public.admins WHERE email = public.current_email()), '[]'::jsonb),
    'hide_app_branding', coalesce((SELECT hide_app_branding FROM public.admins WHERE email = public.current_email()), false),
    'logo', coalesce((SELECT logo FROM public.admins WHERE email = public.current_email()), ''),
    'watermark', coalesce((SELECT watermark FROM public.admins WHERE email = public.current_email()), ''),
    'bank', (SELECT jsonb_build_object('bank_name', pay_bank_name, 'account_title', pay_account_title,
                                       'account_number', pay_account_number, 'note', pay_note)
             FROM public.app_config WHERE id = 1)
  )
  WHERE public.current_email() <> ''
$$;

-- 5. What the super admin calls. ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_admin_controls(
  p_email text, p_blocked text[], p_hide_student_watermark boolean, p_hide_app_branding boolean,
  p_quiz_limit int, p_student_limit int, p_ai_limit int
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only the super admin can do this';
  END IF;
  UPDATE public.admins
  SET blocked_features = coalesce(p_blocked, '{}'),
      hide_student_watermark = coalesce(p_hide_student_watermark, false),
      hide_app_branding = coalesce(p_hide_app_branding, false),
      package_quiz_limit = p_quiz_limit,
      package_student_limit = p_student_limit,
      package_ai_limit = p_ai_limit
  WHERE email = lower(p_email);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This admin no longer exists';
  END IF;
  -- A live quiz keeps the limit it started with, so give it the new one. Students already in it stay.
  UPDATE public.quiz_starts s SET student_limit = p.student_limit
  FROM public.quizzes q, public.open_package(p_email) p
  WHERE q.id = s.quiz_id AND q.status = 'live' AND q.admin_email = lower(p_email);
END
$$;
REVOKE ALL ON FUNCTION public.set_admin_controls(text, text[], boolean, boolean, int, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_admin_controls(text, text[], boolean, boolean, int, int, int) TO authenticated;

-- Ends every open and already paid future month now. The payments stay in the history, a live quiz
-- runs on, and quizzes and results are kept. Returns how many months were ended.
CREATE OR REPLACE FUNCTION public.remove_admin_package(p_email text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_done int;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only the super admin can do this';
  END IF;
  UPDATE public.package_payments
  SET starts_at = least(starts_at, now()), ends_at = now(), review_note = 'Package removed by the super admin'
  WHERE admin_email = lower(p_email) AND status = 'approved' AND ends_at > now();
  GET DIAGNOSTICS v_done = ROW_COUNT;
  RETURN v_done;
END
$$;
REVOKE ALL ON FUNCTION public.remove_admin_package(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_admin_package(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
