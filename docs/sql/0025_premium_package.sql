-- Premium package, Rs 3,000 a month (Quiz-WCIS): everything in Pro, plus AI questions, question bank,
-- quiz copy, question analysis, negative marking, marks per question and certificates.
-- Builds on docs/sql/0024_basic_limits.sql. Safe to re-run.

-- 1. The plan itself. ------------------------------------------------------------------------------
ALTER TABLE public.package_payments DROP CONSTRAINT IF EXISTS package_payments_plan_check;
ALTER TABLE public.package_payments ADD CONSTRAINT package_payments_plan_check
  CHECK (plan IN ('basic', 'pro', 'premium'));

CREATE OR REPLACE FUNCTION public.plan_price(p_plan text) RETURNS int
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$ SELECT CASE p_plan WHEN 'basic' THEN 1000 WHEN 'pro' THEN 2000 WHEN 'premium' THEN 3000 END $$;

CREATE OR REPLACE FUNCTION public.plan_rank(p_plan text) RETURNS int
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$ SELECT CASE p_plan WHEN 'premium' THEN 3 WHEN 'pro' THEN 2 ELSE 1 END $$;

-- The best plan wins when two overlap. open_package and active_plan must keep the same order.
CREATE OR REPLACE FUNCTION public.open_package(p_email text) RETURNS SETOF public.package_payments
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.* FROM public.package_payments p
  WHERE p.admin_email = lower(p_email) AND p.status = 'approved'
    AND p.starts_at <= now() AND p.ends_at > now()
  ORDER BY public.plan_rank(p.plan) DESC, p.ends_at DESC
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.open_package(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.active_plan(p_email text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT plan FROM public.open_package(p_email) $$;
REVOKE ALL ON FUNCTION public.active_plan(text) FROM public;
GRANT EXECUTE ON FUNCTION public.active_plan(text) TO authenticated;

-- Raises unless the signed-in user is an active admin with an open Premium package.
CREATE OR REPLACE FUNCTION public.require_premium(p_feature text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_active_admin() OR public.active_plan(public.current_email()) IS DISTINCT FROM 'premium' THEN
    RAISE EXCEPTION '% is part of the Premium package.', p_feature;
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.require_premium(text) FROM PUBLIC;

-- 2. Premium includes the Pro logo and watermark (0021 and 0023 allowed only 'pro'). ----------------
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
  IF length(v_text) > 40 THEN
    RAISE EXCEPTION 'The watermark can be at most 40 characters';
  END IF;
  UPDATE public.admins SET watermark = v_text WHERE email = public.current_email();
END
$$;

CREATE OR REPLACE FUNCTION public.quiz_logo(p_quiz_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.active_plan(q.admin_email) IN ('pro', 'premium') THEN a.logo ELSE '' END
  FROM public.quizzes q JOIN public.admins a ON a.email = q.admin_email
  WHERE q.id = p_quiz_id
$$;

CREATE OR REPLACE FUNCTION public.quiz_watermark(p_quiz_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.active_plan(q.admin_email) IN ('pro', 'premium') THEN a.watermark ELSE '' END
  FROM public.quizzes q JOIN public.admins a ON a.email = q.admin_email
  WHERE q.id = p_quiz_id
$$;

-- 3. Marks. ----------------------------------------------------------------------------------------
-- Marks of one question live in the questions JSON ("marks", missing = 1), so they stay with the question.
-- certificate_percent: students who reach it can download a certificate; NULL = no certificates.
ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS negative_marks numeric(5,2) NOT NULL DEFAULT 0 CHECK (negative_marks BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS certificate_percent int CHECK (certificate_percent BETWEEN 1 AND 100);
-- NULL = the quiz had plain marking; attempts.score / total stay the number of correct answers and questions.
ALTER TABLE public.attempts
  ADD COLUMN IF NOT EXISTS marks numeric(9,2),
  ADD COLUMN IF NOT EXISTS max_marks numeric(9,2);

CREATE OR REPLACE FUNCTION public.guard_quiz_marking() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_old jsonb := '[]'::jsonb;
  v_needs boolean := false;
  e jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_old := OLD.questions;
    IF NEW.negative_marks IS DISTINCT FROM OLD.negative_marks THEN
      IF OLD.status <> 'draft' THEN
        RAISE EXCEPTION 'Negative marking can only change before the quiz starts.';
      END IF;
      v_needs := NEW.negative_marks > 0;
    END IF;
    IF NEW.certificate_percent IS DISTINCT FROM OLD.certificate_percent AND NEW.certificate_percent IS NOT NULL THEN
      v_needs := true;
    END IF;
  ELSE
    v_needs := NEW.negative_marks > 0 OR NEW.certificate_percent IS NOT NULL;
  END IF;
  IF NEW.questions IS DISTINCT FROM v_old AND jsonb_typeof(NEW.questions) = 'array' THEN
    FOR e IN SELECT value FROM jsonb_array_elements(NEW.questions) WHERE value ? 'marks' LOOP
      IF jsonb_typeof(e->'marks') <> 'number' OR (e->>'marks')::numeric <= 0 OR (e->>'marks')::numeric > 100 THEN
        RAISE EXCEPTION 'Marks for a question must be more than 0 and at most 100.';
      END IF;
      -- Questions that already had these marks may stay after the package ends.
      IF NOT v_needs AND NOT v_old @> jsonb_build_array(e) THEN
        v_needs := true;
      END IF;
    END LOOP;
  END IF;
  IF v_needs AND NOT public.is_super_admin() AND public.active_plan(NEW.admin_email) IS DISTINCT FROM 'premium' THEN
    RAISE EXCEPTION 'Marks per question, negative marking and certificates are part of the Premium package.';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS guard_quiz_marking ON public.quizzes;
CREATE TRIGGER guard_quiz_marking BEFORE INSERT OR UPDATE ON public.quizzes
FOR EACH ROW EXECUTE FUNCTION public.guard_quiz_marking();

-- Works for submit_attempt and finalize_quiz_attempts alike, so neither has to change.
-- answers are in the order of the student's own questions (quiz_student_sessions.question_indices).
CREATE OR REPLACE FUNCTION public.stamp_attempt_marks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  q public.quizzes;
  v_idx jsonb;
  v_got numeric := 0;
  v_max numeric := 0;
  v_marks numeric;
  v_bank int;
  i int;
BEGIN
  NEW.marks := NULL;
  NEW.max_marks := NULL;
  SELECT * INTO q FROM public.quizzes WHERE id = NEW.quiz_id;
  IF q.negative_marks = 0 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(q.questions) WHERE value ? 'marks') THEN
    RETURN NEW;
  END IF;
  SELECT question_indices INTO v_idx FROM public.quiz_student_sessions
  WHERE quiz_id = NEW.quiz_id AND user_id = NEW.user_id;
  IF coalesce(jsonb_array_length(v_idx), 0) = 0 THEN
    SELECT coalesce(jsonb_agg(g ORDER BY g), '[]'::jsonb) INTO v_idx
    FROM generate_series(0, jsonb_array_length(q.answer_key) - 1) AS g;
  END IF;
  FOR i IN 0 .. jsonb_array_length(v_idx) - 1 LOOP
    v_bank := (v_idx->>i)::int;
    v_marks := coalesce((q.questions->v_bank->>'marks')::numeric, 1);
    v_max := v_max + v_marks;
    IF jsonb_typeof(NEW.answers->i) = 'number' AND (NEW.answers->>i)::numeric >= 0 THEN
      IF (NEW.answers->>i)::numeric = (q.answer_key->>v_bank)::numeric THEN
        v_got := v_got + v_marks;
      ELSE
        v_got := v_got - q.negative_marks;
      END IF;
    END IF;
  END LOOP;
  -- Negative marking never takes the whole quiz below zero.
  NEW.marks := greatest(v_got, 0);
  NEW.max_marks := v_max;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS stamp_attempt_marks ON public.attempts;
CREATE TRIGGER stamp_attempt_marks BEFORE INSERT ON public.attempts
FOR EACH ROW EXECUTE FUNCTION public.stamp_attempt_marks();

-- What the quiz page needs beyond student_get_quiz: marking rules, and the signed-in student's own
-- result and certificate. Never contains questions or answers.
CREATE OR REPLACE FUNCTION public.quiz_extras(p_quiz_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'negative_marks', q.negative_marks,
    'certificate_percent', q.certificate_percent,
    'issuer', coalesce((SELECT display_name FROM public.admins WHERE email = q.admin_email), ''),
    'attempt', (
      SELECT jsonb_build_object(
        'student_name', a.student_name, 'roll_number', a.roll_number, 'submitted_at', a.submitted_at,
        'marks', coalesce(a.marks, a.score), 'max_marks', coalesce(a.max_marks, a.total),
        'certificate', q.certificate_percent IS NOT NULL
          AND coalesce(a.max_marks, a.total) > 0
          AND coalesce(a.marks, a.score) * 100 >= q.certificate_percent * coalesce(a.max_marks, a.total)
          AND NOT EXISTS (SELECT 1 FROM public.quiz_student_sessions s
                          WHERE s.quiz_id = a.quiz_id AND s.user_id = a.user_id AND s.disabled_reason IS NOT NULL))
      FROM public.attempts a WHERE a.quiz_id = q.id AND a.user_id = auth.uid())
  )
  FROM public.quizzes q
  WHERE q.id = p_quiz_id AND auth.uid() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.quiz_extras(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.quiz_extras(uuid) TO authenticated;

-- 4. Quiz copy: a new draft with the same questions and settings. -----------------------------------
CREATE OR REPLACE FUNCTION public.copy_quiz(p_quiz_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM public.require_premium('Quiz copy');
  INSERT INTO public.quizzes (admin_email, title, questions, answer_key, question_count, duration_minutes,
    question_seconds, questions_per_attempt, requires_justification, min_justification_words, shuffle_questions,
    shuffle_options, review_mode, min_submit_minutes, negative_marks, certificate_percent)
  SELECT admin_email, title || ' (copy)', questions, answer_key, question_count, duration_minutes,
    question_seconds, questions_per_attempt, requires_justification, min_justification_words, shuffle_questions,
    shuffle_options, review_mode, min_submit_minutes, negative_marks, certificate_percent
  FROM public.quizzes
  WHERE id = p_quiz_id AND admin_email = public.current_email() AND NOT file_deleted
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'This quiz cannot be copied. Its questions may have been deleted.';
  END IF;
  RETURN v_id;
END
$$;
REVOKE ALL ON FUNCTION public.copy_quiz(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.copy_quiz(uuid) TO authenticated;

-- 5. Question bank: each admin's own, written only through bank_save. -------------------------------
CREATE TABLE IF NOT EXISTS public.question_bank (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_email text NOT NULL,
  subject text NOT NULL,
  chapter text NOT NULL DEFAULT '',
  question jsonb NOT NULL,
  answer int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS question_bank_no_repeat_idx
  ON public.question_bank (admin_email, subject, chapter, md5(question::text));
ALTER TABLE public.question_bank ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.question_bank FROM PUBLIC, authenticated;
GRANT SELECT, DELETE ON public.question_bank TO authenticated;
GRANT ALL ON public.question_bank TO service_role;
DROP POLICY IF EXISTS "question bank select" ON public.question_bank;
CREATE POLICY "question bank select" ON public.question_bank FOR SELECT TO authenticated
USING (admin_email = (SELECT public.current_email()) AND (SELECT public.is_active_admin()));
DROP POLICY IF EXISTS "question bank delete" ON public.question_bank;
CREATE POLICY "question bank delete" ON public.question_bank FOR DELETE TO authenticated
USING (admin_email = (SELECT public.current_email()) AND (SELECT public.is_active_admin()));

-- p_items: [{"question": {"q", "options", "image"?, "marks"?}, "answer": 0}]. Returns how many were new.
CREATE OR REPLACE FUNCTION public.bank_save(p_subject text, p_chapter text, p_items jsonb) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_email text := public.current_email();
  v_subject text := btrim(coalesce(p_subject, ''));
  v_chapter text := btrim(coalesce(p_chapter, ''));
  v_added int := 0;
  v_rows int;
  v_item jsonb;
  v_q jsonb;
BEGIN
  PERFORM public.require_premium('The question bank');
  IF length(v_subject) NOT BETWEEN 1 AND 80 OR length(v_chapter) > 80 THEN
    RAISE EXCEPTION 'Enter a subject. Subject and chapter can be at most 80 characters.';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Choose at least one question.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('question_bank:' || v_email, 0));
  IF (SELECT count(*) FROM public.question_bank WHERE admin_email = v_email) + jsonb_array_length(p_items) > 3000 THEN
    RAISE EXCEPTION 'Your question bank can hold 3000 questions. Delete some first.';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_q := v_item->'question';
    IF jsonb_typeof(v_q->'q') IS DISTINCT FROM 'string' OR length(v_q->>'q') NOT BETWEEN 1 AND 5000
       OR jsonb_typeof(v_q->'options') IS DISTINCT FROM 'array' OR jsonb_typeof(v_item->'answer') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'A question could not be saved: it has no text, options or answer.';
    END IF;
    IF jsonb_array_length(v_q->'options') < 2 OR (v_item->>'answer')::numeric NOT BETWEEN 0 AND jsonb_array_length(v_q->'options') - 1
       OR length(v_q::text) > 700000 THEN
      RAISE EXCEPTION 'A question could not be saved: its options or answer are not valid.';
    END IF;
    INSERT INTO public.question_bank (admin_email, subject, chapter, question, answer)
    VALUES (v_email, v_subject, v_chapter,
      (SELECT jsonb_object_agg(key, value) FROM jsonb_each(v_q) WHERE key IN ('q', 'options', 'image', 'marks')),
      (v_item->>'answer')::int)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_added := v_added + v_rows;
  END LOOP;
  RETURN v_added;
END
$$;
REVOKE ALL ON FUNCTION public.bank_save(text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bank_save(text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.bank_topics() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('subject', subject, 'chapter', chapter, 'count', n) ORDER BY subject, chapter), '[]'::jsonb)
  FROM (SELECT subject, chapter, count(*) AS n FROM public.question_bank
        WHERE admin_email = public.current_email() GROUP BY subject, chapter) t
$$;
REVOKE ALL ON FUNCTION public.bank_topics() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bank_topics() TO authenticated;

-- 6. AI questions: 300 a package month. ------------------------------------------------------------
-- The app's server calls ai_begin before the model (reserving the questions) and ai_finish after it
-- with the number really made. The reservation id never reaches the browser, so a user cannot
-- release questions they were given; an unfinished reservation counts in full.
CREATE TABLE IF NOT EXISTS public.ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_email text NOT NULL,
  requested int NOT NULL,
  made int,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_admin_idx ON public.ai_usage (admin_email, created_at);
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_usage FROM PUBLIC, authenticated;
GRANT ALL ON public.ai_usage TO service_role;

CREATE OR REPLACE FUNCTION public.ai_quota() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object('limit', 300, 'used', coalesce((
    SELECT sum(coalesce(u.made, u.requested)) FROM public.ai_usage u, public.open_package(public.current_email()) p
    WHERE u.admin_email = public.current_email() AND u.created_at >= p.starts_at), 0))
$$;
REVOKE ALL ON FUNCTION public.ai_quota() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ai_quota() TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_begin(p_count int) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_email text := public.current_email();
  v_quota jsonb;
  v_left int;
  v_id uuid;
BEGIN
  PERFORM public.require_premium('AI questions');
  IF p_count IS NULL OR p_count NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Ask for 1 to 30 questions at a time.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_usage:' || v_email, 0));
  v_quota := public.ai_quota();
  v_left := greatest(0, (v_quota->>'limit')::int - (v_quota->>'used')::int);
  IF p_count > v_left THEN
    RAISE EXCEPTION 'You have % AI questions left this month.', v_left;
  END IF;
  -- Requests that make nothing are free for the teacher but still cost money, so they are capped.
  IF (SELECT count(*) FROM public.ai_usage WHERE admin_email = v_email AND created_at > now() - interval '1 day') >= 60 THEN
    RAISE EXCEPTION 'Too many AI requests today. Try again tomorrow.';
  END IF;
  INSERT INTO public.ai_usage (admin_email, requested) VALUES (v_email, p_count) RETURNING id INTO v_id;
  RETURN v_id;
END
$$;
REVOKE ALL ON FUNCTION public.ai_begin(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ai_begin(int) TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_finish(p_id uuid, p_made int) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  UPDATE public.ai_usage SET made = least(greatest(coalesce(p_made, 0), 0), requested)
  WHERE id = p_id AND admin_email = public.current_email() AND made IS NULL
$$;
REVOKE ALL ON FUNCTION public.ai_finish(uuid, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ai_finish(uuid, int) TO authenticated;

NOTIFY pgrst, 'reload schema';
