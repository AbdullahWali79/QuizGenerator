CREATE TABLE public.app_config (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  super_admin_email text NOT NULL
);
GRANT ALL ON public.app_config TO service_role;
ALTER TABLE public.app_config ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.current_email() RETURNS text
LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT lower(coalesce(auth.jwt() ->> 'email', '')) $$;

CREATE OR REPLACE FUNCTION public.is_super_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT exists (SELECT 1 FROM public.app_config WHERE lower(super_admin_email) = public.current_email() AND public.current_email() <> '') $$;

CREATE TABLE public.admins (
  email text PRIMARY KEY CHECK (email = lower(email)),
  display_name text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admins TO authenticated;
GRANT ALL ON public.admins TO service_role;
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_active_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT exists (SELECT 1 FROM public.admins WHERE email = public.current_email() AND active) $$;

CREATE POLICY "admins select" ON public.admins FOR SELECT TO authenticated
USING ((SELECT public.is_super_admin()) OR email = (SELECT public.current_email()));
CREATE POLICY "admins insert" ON public.admins FOR INSERT TO authenticated WITH CHECK ((SELECT public.is_super_admin()));
CREATE POLICY "admins update" ON public.admins FOR UPDATE TO authenticated USING ((SELECT public.is_super_admin())) WITH CHECK ((SELECT public.is_super_admin()));
CREATE POLICY "admins delete" ON public.admins FOR DELETE TO authenticated USING ((SELECT public.is_super_admin()));

CREATE TABLE public.quizzes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_email text NOT NULL DEFAULT public.current_email(),
  title text NOT NULL,
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  answer_key jsonb NOT NULL DEFAULT '[]'::jsonb,
  question_count int NOT NULL DEFAULT 0,
  duration_minutes int NOT NULL DEFAULT 20,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live','ended')),
  started_at timestamptz,
  file_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quizzes_admin_idx ON public.quizzes (admin_email, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quizzes TO authenticated;
GRANT ALL ON public.quizzes TO service_role;
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "quizzes select" ON public.quizzes FOR SELECT TO authenticated
USING ((SELECT public.is_super_admin()) OR (admin_email = (SELECT public.current_email()) AND (SELECT public.is_active_admin())));
CREATE POLICY "quizzes insert" ON public.quizzes FOR INSERT TO authenticated
WITH CHECK (admin_email = (SELECT public.current_email()) AND (SELECT public.is_active_admin()));
CREATE POLICY "quizzes update" ON public.quizzes FOR UPDATE TO authenticated
USING ((SELECT public.is_super_admin()) OR (admin_email = (SELECT public.current_email()) AND (SELECT public.is_active_admin())))
WITH CHECK ((SELECT public.is_super_admin()) OR (admin_email = (SELECT public.current_email()) AND (SELECT public.is_active_admin())));
CREATE POLICY "quizzes delete" ON public.quizzes FOR DELETE TO authenticated USING ((SELECT public.is_super_admin()));

CREATE TABLE public.attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  email text NOT NULL,
  student_name text NOT NULL,
  roll_number text NOT NULL,
  answers jsonb NOT NULL DEFAULT '[]'::jsonb,
  score int NOT NULL DEFAULT 0,
  total int NOT NULL DEFAULT 0,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (quiz_id, user_id)
);
CREATE INDEX attempts_user_idx ON public.attempts (user_id);
GRANT SELECT ON public.attempts TO authenticated;
GRANT ALL ON public.attempts TO service_role;
ALTER TABLE public.attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "attempts select" ON public.attempts FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_super_admin())
  OR quiz_id IN (SELECT id FROM public.quizzes WHERE admin_email = (SELECT public.current_email())));

CREATE OR REPLACE FUNCTION public.my_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT CASE WHEN public.is_super_admin() THEN 'super_admin'
  WHEN public.is_active_admin() THEN 'admin'
  WHEN exists (SELECT 1 FROM public.admins WHERE email = public.current_email()) THEN 'inactive_admin'
  ELSE 'student' END $$;

CREATE OR REPLACE FUNCTION public.student_get_quiz(_quiz_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE q public.quizzes; a public.attempts;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
  SELECT * INTO a FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid();
  RETURN jsonb_build_object(
    'found', true, 'id', q.id, 'title', q.title, 'status', q.status,
    'file_deleted', q.file_deleted,
    'duration_minutes', q.duration_minutes, 'started_at', q.started_at,
    'question_count', q.question_count,
    'questions', CASE WHEN q.status = 'live' AND a.id IS NULL THEN q.questions ELSE '[]'::jsonb END,
    'submitted', a.id IS NOT NULL, 'score', a.score, 'total', a.total);
END $$;

CREATE OR REPLACE FUNCTION public.submit_attempt(_quiz_id uuid, _name text, _roll text, _answers jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE q public.quizzes; s int := 0; i int; n int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF length(trim(_name)) = 0 OR length(trim(_roll)) = 0 THEN RAISE EXCEPTION 'name and roll number required'; END IF;
  SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id;
  IF NOT FOUND OR q.status = 'draft' OR q.file_deleted THEN RAISE EXCEPTION 'quiz not available'; END IF;
  IF exists (SELECT 1 FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid()) THEN RAISE EXCEPTION 'already submitted'; END IF;
  n := jsonb_array_length(q.answer_key);
  FOR i IN 0 .. n - 1 LOOP
    IF (_answers -> i) IS NOT NULL AND jsonb_typeof(_answers -> i) = 'number' AND (_answers ->> i)::int = (q.answer_key ->> i)::int THEN s := s + 1; END IF;
  END LOOP;
  INSERT INTO public.attempts (quiz_id, user_id, email, student_name, roll_number, answers, score, total)
  VALUES (_quiz_id, auth.uid(), public.current_email(), left(trim(_name), 120), left(trim(_roll), 60), _answers, s, n);
  RETURN jsonb_build_object('score', s, 'total', n);
END $$;

REVOKE EXECUTE ON FUNCTION public.is_super_admin() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.is_active_admin() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.my_role() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.student_get_quiz(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.submit_attempt(uuid, text, text, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin(), public.is_active_admin(), public.my_role(), public.student_get_quiz(uuid), public.submit_attempt(uuid, text, text, jsonb) TO authenticated, service_role;