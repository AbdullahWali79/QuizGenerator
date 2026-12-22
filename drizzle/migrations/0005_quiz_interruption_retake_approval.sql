CREATE TABLE public.quiz_student_sessions (
 quiz_id uuid NOT NULL REFERENCES public.quizzes(id), user_id uuid NOT NULL,
 email text NOT NULL, student_name text NOT NULL, roll_number text NOT NULL,
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked','requested','approved','rejected','completed')),
 session_token uuid NOT NULL DEFAULT gen_random_uuid(), started_at timestamptz,
 last_seen_at timestamptz NOT NULL DEFAULT now(), attempt_number integer NOT NULL DEFAULT 1,
 requested_at timestamptz, reviewed_at timestamptz, reviewed_by text,
 PRIMARY KEY (quiz_id,user_id)
);
GRANT SELECT ON public.quiz_student_sessions TO authenticated;
GRANT ALL ON public.quiz_student_sessions TO service_role;
ALTER TABLE public.quiz_student_sessions ENABLE ROW LEVEL SECURITY;
CREATE INDEX quiz_student_sessions_user_idx ON public.quiz_student_sessions(user_id);
CREATE POLICY "Students and quiz admins read session status" ON public.quiz_student_sessions FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_super_admin()) OR ((SELECT public.is_active_admin()) AND quiz_id IN (SELECT id FROM public.quizzes WHERE admin_email = (SELECT public.current_email()))));
ALTER TABLE public.quiz_focus_violations DROP CONSTRAINT quiz_focus_violations_event_type_check;
ALTER TABLE public.quiz_focus_violations ADD CONSTRAINT quiz_focus_violations_event_type_check CHECK (event_type IN ('fullscreen_exit','tab_switch','keyboard_shortcut','menu_access','quiz_closed','session_reopened'));
CREATE OR REPLACE FUNCTION public.quiz_session_action(_quiz_id uuid, _action text, _name text DEFAULT '', _roll text DEFAULT '', _token uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; s public.quiz_student_sessions; was_approved boolean;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id FOR SHARE;
 IF NOT FOUND OR q.file_deleted THEN RAISE EXCEPTION 'quiz not available'; END IF;
 -- Serialize first starts and all state transitions for this student/quiz.
 PERFORM pg_advisory_xact_lock(hashtextextended(_quiz_id::text || auth.uid()::text, 0));
 SELECT * INTO s FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid() FOR UPDATE;
 IF _action NOT IN ('status','begin','heartbeat','request') THEN RAISE EXCEPTION 'invalid session action'; END IF;
 IF s.status = 'active' AND (_action IN ('status','heartbeat')) AND (s.session_token IS DISTINCT FROM _token OR s.last_seen_at < now() - interval '45 seconds') THEN
   UPDATE public.quiz_student_sessions SET status = 'blocked' WHERE quiz_id = _quiz_id AND user_id = auth.uid() RETURNING * INTO s;
   INSERT INTO public.quiz_focus_violations(quiz_id,user_id,email,student_name,roll_number,event_type) VALUES(_quiz_id,auth.uid(),s.email,s.student_name,s.roll_number,'session_reopened');
 END IF;
 IF _action = 'begin' THEN
   IF q.status NOT IN ('draft','live') THEN RAISE EXCEPTION 'The admin must start this quiz before you can take it.'; END IF;
   IF EXISTS(SELECT 1 FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid()) THEN RAISE EXCEPTION 'already submitted'; END IF;
   IF length(trim(coalesce(_name,''))) = 0 OR length(trim(coalesce(_roll,''))) = 0 THEN RAISE EXCEPTION 'name and roll number required'; END IF;
   IF s.user_id IS NOT NULL AND s.status <> 'approved' THEN
     IF s.status = 'active' THEN
       UPDATE public.quiz_student_sessions SET status = 'blocked' WHERE quiz_id = _quiz_id AND user_id = auth.uid() RETURNING * INTO s;
       INSERT INTO public.quiz_focus_violations(quiz_id,user_id,email,student_name,roll_number,event_type) VALUES(_quiz_id,auth.uid(),s.email,s.student_name,s.roll_number,'session_reopened');
     END IF;
     RETURN jsonb_build_object('status',s.status);
   END IF;
   was_approved := s.status = 'approved';
   INSERT INTO public.quiz_student_sessions(quiz_id,user_id,email,student_name,roll_number,started_at)
   VALUES(_quiz_id,auth.uid(),public.current_email(),left(trim(_name),120),left(trim(_roll),60),CASE WHEN q.status = 'live' THEN q.started_at ELSE NULL END)
   ON CONFLICT(quiz_id,user_id) DO UPDATE SET status = 'active', session_token = gen_random_uuid(), last_seen_at = now(),
   started_at = CASE WHEN q.status = 'live' THEN now() ELSE NULL END, attempt_number = public.quiz_student_sessions.attempt_number + 1,
   student_name = EXCLUDED.student_name, roll_number = EXCLUDED.roll_number, requested_at = NULL
   RETURNING * INTO s;
 ELSIF _action = 'heartbeat' AND s.status = 'active' AND s.session_token = _token THEN
   UPDATE public.quiz_student_sessions SET last_seen_at = now(), started_at = coalesce(started_at,CASE WHEN q.status = 'live' THEN q.started_at ELSE NULL END) WHERE quiz_id = _quiz_id AND user_id = auth.uid() RETURNING * INTO s;
 ELSIF _action = 'request' THEN
   IF s.status IS NULL OR s.status NOT IN ('active','blocked','rejected','requested') THEN RAISE EXCEPTION 'No interrupted attempt to request.'; END IF;
   IF q.status = 'ended' THEN RAISE EXCEPTION 'The admin must restart this quiz first.'; END IF;
   UPDATE public.quiz_student_sessions SET status = 'requested', requested_at = coalesce(requested_at,now()), reviewed_at = NULL, reviewed_by = NULL WHERE quiz_id = _quiz_id AND user_id = auth.uid() RETURNING * INTO s;
 END IF;
 RETURN jsonb_build_object('status',coalesce(s.status,'new'),'token',CASE WHEN _action = 'begin' AND s.status = 'active' THEN s.session_token ELSE NULL END,'started_at',s.started_at,'name',s.student_name,'roll',s.roll_number);
END $$;
CREATE OR REPLACE FUNCTION public.review_quiz_retake(_quiz_id uuid, _user_id uuid, _approve boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT (public.is_super_admin() OR (public.is_active_admin() AND EXISTS(SELECT 1 FROM public.quizzes WHERE id = _quiz_id AND admin_email = public.current_email()))) THEN RAISE EXCEPTION 'not authorized'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_quiz_id::text || _user_id::text, 0));
 UPDATE public.quiz_student_sessions SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, reviewed_at = now(), reviewed_by = public.current_email()
 WHERE quiz_id = _quiz_id AND user_id = _user_id AND status = 'requested';
 IF NOT FOUND THEN RAISE EXCEPTION 'Request is no longer pending.'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.interrupt_quiz_session(_quiz_id uuid, _token uuid, _event_type text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.quiz_student_sessions;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 IF _event_type IS NULL OR _event_type NOT IN ('fullscreen_exit','tab_switch','keyboard_shortcut','menu_access','quiz_closed','session_reopened') THEN RAISE EXCEPTION 'invalid focus event'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_quiz_id::text || auth.uid()::text, 0));
 SELECT * INTO s FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid() FOR UPDATE;
 IF s.status = 'active' AND s.session_token = _token THEN
   UPDATE public.quiz_student_sessions SET status = 'blocked' WHERE quiz_id = _quiz_id AND user_id = auth.uid();
   INSERT INTO public.quiz_focus_violations(quiz_id,user_id,email,student_name,roll_number,event_type) VALUES(_quiz_id,auth.uid(),s.email,s.student_name,s.roll_number,_event_type);
 END IF;
END $$;
CREATE OR REPLACE FUNCTION public.student_get_quiz(_quiz_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; a public.attempts; s public.quiz_student_sessions;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
 SELECT * INTO a FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid();
 SELECT * INTO s FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid();
 RETURN jsonb_build_object('found',true,'title',q.title,'status',q.status,'file_deleted',q.file_deleted,
 'duration_minutes',q.duration_minutes,'started_at',coalesce(s.started_at,q.started_at),'question_count',q.question_count,'question_seconds',q.question_seconds,
 'shuffle_questions',true,'shuffle_options',q.shuffle_options,
 'questions',CASE WHEN q.status = 'live' AND NOT q.file_deleted AND a.id IS NULL AND s.status = 'active' AND s.last_seen_at >= now() - interval '45 seconds' THEN q.questions ELSE '[]'::jsonb END,
 'submitted',a.id IS NOT NULL,'score',a.score,'total',a.total);
END $$;
CREATE OR REPLACE FUNCTION public.submit_attempt(_quiz_id uuid, _name text, _roll text, _answers jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; st public.quiz_student_sessions; s int := 0; i int; n int;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 IF length(trim(coalesce(_name,''))) = 0 OR length(trim(coalesce(_roll,''))) = 0 THEN RAISE EXCEPTION 'name and roll number required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_quiz_id::text || auth.uid()::text,0));
 SELECT * INTO st FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid() FOR UPDATE;
 IF st.status IS DISTINCT FROM 'active' OR st.last_seen_at < now() - interval '45 seconds' THEN RAISE EXCEPTION 'Quiz closed. Admin approval is required.'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id FOR SHARE;
 IF NOT FOUND OR q.status = 'draft' OR q.file_deleted THEN RAISE EXCEPTION 'quiz not available'; END IF;
 IF exists(SELECT 1 FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid()) THEN RAISE EXCEPTION 'already submitted'; END IF;
 n := jsonb_array_length(q.answer_key);
 FOR i IN 0 .. n - 1 LOOP
   IF (_answers -> i) IS NOT NULL AND jsonb_typeof(_answers -> i) = 'number' AND (_answers ->> i)::int = (q.answer_key ->> i)::int THEN s := s + 1; END IF;
 END LOOP;
 INSERT INTO public.attempts(quiz_id,user_id,email,student_name,roll_number,answers,score,total) VALUES(_quiz_id,auth.uid(),public.current_email(),left(trim(_name),120),left(trim(_roll),60),_answers,s,n);
 UPDATE public.quiz_student_sessions SET status = 'completed' WHERE quiz_id = _quiz_id AND user_id = auth.uid();
 RETURN jsonb_build_object('score',s,'total',n);
END $$;
REVOKE EXECUTE ON FUNCTION public.quiz_session_action(uuid,text,text,text,uuid),public.review_quiz_retake(uuid,uuid,boolean),public.interrupt_quiz_session(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.quiz_session_action(uuid,text,text,text,uuid),public.review_quiz_retake(uuid,uuid,boolean),public.interrupt_quiz_session(uuid,uuid,text) TO authenticated,service_role;