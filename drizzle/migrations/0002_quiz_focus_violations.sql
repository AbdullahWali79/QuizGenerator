CREATE TABLE public.quiz_focus_violations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 quiz_id uuid NOT NULL REFERENCES public.quizzes(id),
 user_id uuid NOT NULL,
 email text NOT NULL,
 student_name text NOT NULL,
 roll_number text NOT NULL,
 event_type text NOT NULL CHECK (event_type IN ('fullscreen_exit', 'tab_switch')),
 occurred_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.quiz_focus_violations TO authenticated;
GRANT ALL ON public.quiz_focus_violations TO service_role;
ALTER TABLE public.quiz_focus_violations ENABLE ROW LEVEL SECURITY;
CREATE INDEX quiz_focus_violations_quiz_id_time_idx ON public.quiz_focus_violations (quiz_id, occurred_at DESC);
CREATE INDEX quiz_focus_violations_user_id_idx ON public.quiz_focus_violations (user_id);
CREATE POLICY quiz_focus_reports_read ON public.quiz_focus_violations FOR SELECT TO authenticated USING (
 (select public.is_super_admin()) OR ((select public.is_active_admin()) AND quiz_id IN (SELECT id FROM public.quizzes WHERE admin_email = (select public.current_email())))
);
CREATE FUNCTION public.record_quiz_focus_violation(_quiz_id uuid, _name text, _roll text, _event_type text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 IF _event_type IS NULL OR _event_type NOT IN ('fullscreen_exit', 'tab_switch') THEN RAISE EXCEPTION 'invalid focus event'; END IF;
 IF _name IS NULL OR _roll IS NULL OR length(trim(_name)) = 0 OR length(trim(_roll)) = 0 THEN RAISE EXCEPTION 'name and roll number required'; END IF;
 PERFORM id FROM public.quizzes WHERE id = _quiz_id AND status IN ('draft', 'live') AND NOT file_deleted FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'quiz not available'; END IF;
 IF EXISTS (SELECT 1 FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid()) THEN RETURN; END IF;
 INSERT INTO public.quiz_focus_violations (quiz_id, user_id, email, student_name, roll_number, event_type)
 VALUES (_quiz_id, auth.uid(), public.current_email(), left(trim(_name),120), left(trim(_roll),60), _event_type);
END $$;
REVOKE EXECUTE ON FUNCTION public.record_quiz_focus_violation(uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_quiz_focus_violation(uuid,text,text,text) TO authenticated, service_role;