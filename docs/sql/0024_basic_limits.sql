-- Basic package limits (Quiz-WCIS): 4 quizzes a month and 40 students in each quiz.
-- Limits are stamped on a payment when it is sent, so packages paid for (or waiting for
-- verification) before this file was applied stay unlimited. Pro stays unlimited.
-- A quiz counts once, the first time it is started: drafts and restarts are free, and deleting
-- a quiz does not give the count back. Every student who joins a quiz takes one place.
-- Builds on docs/sql/0023_admin_watermark.sql. Safe to re-run.

-- NULL means no limit.
ALTER TABLE public.package_payments
  ADD COLUMN IF NOT EXISTS quiz_limit int CHECK (quiz_limit > 0),
  ADD COLUMN IF NOT EXISTS student_limit int CHECK (student_limit > 0);

-- These numbers must match PLANS in src/lib/packages.ts.
CREATE OR REPLACE FUNCTION public.stamp_package_limits() RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  NEW.quiz_limit := CASE NEW.plan WHEN 'basic' THEN 4 END;
  NEW.student_limit := CASE NEW.plan WHEN 'basic' THEN 40 END;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS stamp_package_limits ON public.package_payments;
CREATE TRIGGER stamp_package_limits BEFORE INSERT ON public.package_payments
FOR EACH ROW EXECUTE FUNCTION public.stamp_package_limits();

-- First start of every quiz. No foreign key: the row must outlive a deleted quiz.
CREATE TABLE IF NOT EXISTS public.quiz_starts (
  quiz_id uuid PRIMARY KEY,
  admin_email text NOT NULL,
  first_started_at timestamptz NOT NULL DEFAULT now(),
  student_limit int
);
CREATE INDEX IF NOT EXISTS quiz_starts_admin_idx ON public.quiz_starts (admin_email, first_started_at);
ALTER TABLE public.quiz_starts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quiz_starts FROM PUBLIC, authenticated;
GRANT ALL ON public.quiz_starts TO service_role;

-- Quizzes started before this file: known, unlimited, and free to restart.
INSERT INTO public.quiz_starts (quiz_id, admin_email, first_started_at)
SELECT id, lower(admin_email), started_at FROM public.quizzes WHERE started_at IS NOT NULL
ON CONFLICT (quiz_id) DO NOTHING;

-- The payment behind active_plan(): same rows, same order.
CREATE OR REPLACE FUNCTION public.open_package(p_email text) RETURNS SETOF public.package_payments
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.* FROM public.package_payments p
  WHERE p.admin_email = lower(p_email) AND p.status = 'approved'
    AND p.starts_at <= now() AND p.ends_at > now()
  ORDER BY (p.plan = 'pro') DESC, p.ends_at DESC
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.open_package(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.package_quizzes_used(p_email text, p_from timestamptz) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT count(*)::int FROM public.quiz_starts
  WHERE admin_email = lower(p_email) AND first_started_at >= p_from
$$;
REVOKE ALL ON FUNCTION public.package_quizzes_used(text, timestamptz) FROM PUBLIC;

-- Starting a quiz needs an open package with a quiz left in it, unless the super admin starts it.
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
      RAISE EXCEPTION 'You have used all % quizzes of your Basic package this month. You can still restart quizzes you already started.', v_pkg.quiz_limit;
    END IF;
  END IF;
  -- The student limit is kept with the quiz, so it does not change if the package ends mid-quiz.
  INSERT INTO public.quiz_starts (quiz_id, admin_email, student_limit)
  VALUES (NEW.id, lower(NEW.admin_email), v_pkg.student_limit)
  ON CONFLICT (quiz_id) DO UPDATE SET student_limit = EXCLUDED.student_limit;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS guard_quiz_package ON public.quizzes;
CREATE TRIGGER guard_quiz_package BEFORE INSERT OR UPDATE ON public.quizzes
FOR EACH ROW EXECUTE FUNCTION public.guard_quiz_package();

-- A new student needs a free place. Students already in the quiz (retakes, reloads) always pass.
CREATE OR REPLACE FUNCTION public.guard_quiz_student_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_quiz public.quizzes;
  v_limit int;
BEGIN
  SELECT * INTO v_quiz FROM public.quizzes WHERE id = NEW.quiz_id;
  IF v_quiz.status = 'draft' THEN
    -- Waiting for the start: the limit of the package that is open now.
    SELECT student_limit INTO v_limit FROM public.open_package(v_quiz.admin_email);
  ELSE
    SELECT student_limit INTO v_limit FROM public.quiz_starts WHERE quiz_id = NEW.quiz_id;
  END IF;
  IF v_limit IS NULL THEN
    RETURN NEW;
  END IF;
  -- One join at a time per quiz, so two students cannot both take the last place.
  PERFORM pg_advisory_xact_lock(hashtextextended('quiz_join:' || NEW.quiz_id::text, 0));
  -- INSERT ... ON CONFLICT also comes through here for a student who already joined.
  IF EXISTS (SELECT 1 FROM public.quiz_student_sessions WHERE quiz_id = NEW.quiz_id AND user_id = NEW.user_id) THEN
    RETURN NEW;
  END IF;
  IF (SELECT count(*) FROM public.quiz_student_sessions WHERE quiz_id = NEW.quiz_id) >= v_limit THEN
    RAISE EXCEPTION 'This quiz is full (% students). Tell your teacher.', v_limit;
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS guard_quiz_student_limit ON public.quiz_student_sessions;
CREATE TRIGGER guard_quiz_student_limit BEFORE INSERT ON public.quiz_student_sessions
FOR EACH ROW EXECUTE FUNCTION public.guard_quiz_student_limit();

-- my_package from 0023, plus the limits of the open package and the quizzes used in it.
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
    'logo', coalesce((SELECT logo FROM public.admins WHERE email = public.current_email()), ''),
    'watermark', coalesce((SELECT watermark FROM public.admins WHERE email = public.current_email()), ''),
    'bank', (SELECT jsonb_build_object('bank_name', pay_bank_name, 'account_title', pay_account_title,
                                       'account_number', pay_account_number, 'note', pay_note)
             FROM public.app_config WHERE id = 1)
  )
  WHERE public.current_email() <> ''
$$;
REVOKE ALL ON FUNCTION public.my_package() FROM public;
GRANT EXECUTE ON FUNCTION public.my_package() TO authenticated;

NOTIFY pgrst, 'reload schema';
