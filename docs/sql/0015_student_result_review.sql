-- QuizFlow 0015: students may review their own result (their answer and the correct answer per question)
-- and download it as a PDF, only after the quiz has ended and the admin has turned "Allow review" on.
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0013. Safe to re-run.
--
-- Rules:
-- 1. quizzes.review_enabled (default off). Only the quiz's owner admin or the super admin may switch it,
--    and only while the quiz is ended and its file is not deleted.
-- 2. A restart (quiz goes live again) or "Delete file" switches review off by itself, so correct answers
--    can never reach students who are still taking the quiz. Why: answer keys never reach students
--    while a quiz can still be taken; a PDF shared during a live quiz would leak every answer.
-- 3. A student gets only their own submitted questions (each student may get a random subset), with
--    their selected option and the correct option, and only when a submitted attempt exists.
-- 4. Everything goes through quiz_session_action (_action 'review' | 'review_on' | 'review_off'), so the
--    app needs no new generated Supabase types. 'status' also returns review_enabled.

ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS review_enabled boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.guard_quiz_review() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'ended' OR NEW.file_deleted THEN
    NEW.review_enabled := false;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_quiz_review ON public.quizzes;
CREATE TRIGGER guard_quiz_review BEFORE INSERT OR UPDATE ON public.quizzes
FOR EACH ROW EXECUTE FUNCTION public.guard_quiz_review();

CREATE OR REPLACE FUNCTION public.quiz_review_action(_quiz_id uuid, _action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; a public.attempts; s public.quiz_student_sessions; idx jsonb; items jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'quiz not available'; END IF;
 IF _action IN ('review_on','review_off') THEN
   IF NOT (public.is_super_admin() OR (public.is_active_admin() AND lower(q.admin_email) = lower(public.current_email()))) THEN
     RAISE EXCEPTION 'Only the quiz owner or the super admin can change result review.';
   END IF;
   IF _action = 'review_on' AND (q.status <> 'ended' OR q.file_deleted) THEN
     RAISE EXCEPTION 'End the quiz first. Review opens only after the quiz has ended and while its file is kept.';
   END IF;
   UPDATE public.quizzes SET review_enabled = (_action = 'review_on') WHERE id = _quiz_id RETURNING * INTO q;
   RETURN jsonb_build_object('review_enabled',q.review_enabled);
 END IF;
 -- _action = 'review': the signed-in student's own submitted attempt.
 SELECT * INTO a FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid();
 IF a.id IS NULL THEN RETURN jsonb_build_object('available',false,'reason','not_submitted'); END IF;
 IF q.file_deleted THEN RETURN jsonb_build_object('available',false,'reason','file_deleted'); END IF;
 IF q.status <> 'ended' THEN RETURN jsonb_build_object('available',false,'reason','quiz_not_ended'); END IF;
 IF NOT q.review_enabled THEN RETURN jsonb_build_object('available',false,'reason','review_off'); END IF;
 SELECT * INTO s FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid();
 idx := CASE WHEN jsonb_array_length(coalesce(s.question_indices,'[]'::jsonb)) > 0 THEN s.question_indices
   ELSE (SELECT coalesce(jsonb_agg(g.i ORDER BY g.i),'[]'::jsonb) FROM generate_series(0, jsonb_array_length(q.answer_key) - 1) AS g(i)) END;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
     'question', q.questions->(item.value::text)::int->>'q',
     'options', coalesce(q.questions->(item.value::text)::int->'options','[]'::jsonb),
     'has_image', (q.questions->(item.value::text)::int ? 'image'),
     'selected', CASE WHEN jsonb_typeof(a.answers->((item.ordinality - 1)::int)) = 'number' THEN (a.answers->>((item.ordinality - 1)::int))::int ELSE -1 END,
     'correct', (q.answer_key->>((item.value::text)::int))::int
   ) ORDER BY item.ordinality),'[]'::jsonb)
   INTO items FROM jsonb_array_elements(idx) WITH ORDINALITY AS item(value,ordinality);
 RETURN jsonb_build_object('available',true,'title',q.title,'student_name',a.student_name,'roll_number',a.roll_number,
   'score',a.score,'total',a.total,'submitted_at',a.submitted_at,'items',items);
END $$;
REVOKE EXECUTE ON FUNCTION public.quiz_review_action(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.quiz_review_action(uuid,text) TO authenticated,service_role;

-- quiz_session_action from 0013, plus the review actions and review_enabled in its answer.
CREATE OR REPLACE FUNCTION public.quiz_session_action(_quiz_id uuid, _action text, _name text DEFAULT '', _roll text DEFAULT '', _token uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; s public.quiz_student_sessions; first_start timestamptz;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id FOR SHARE;
 -- Result review (0015) needs no student session lock and also answers after "Delete file".
 IF _action IN ('review','review_on','review_off') THEN RETURN public.quiz_review_action(_quiz_id, _action); END IF;
 IF NOT FOUND OR q.file_deleted THEN RAISE EXCEPTION 'quiz not available'; END IF;
 -- Serialize first starts and all state transitions for this student/quiz.
 PERFORM pg_advisory_xact_lock(hashtextextended(_quiz_id::text || auth.uid()::text, 0));
 SELECT * INTO s FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid() FOR UPDATE;
 IF _action NOT IN ('status','begin','heartbeat','request') THEN RAISE EXCEPTION 'invalid session action'; END IF;
 IF s.status = 'active' AND (_action IN ('status','heartbeat')) AND (s.session_token IS DISTINCT FROM _token OR s.last_seen_at < now() - interval '3 minutes') THEN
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
     RETURN jsonb_build_object('status',s.status,'server_now',now());
   END IF;
   IF q.status = 'live' AND now() > public.quiz_session_ends_at(q.started_at, q.duration_minutes) THEN
     RAISE EXCEPTION 'Your quiz time is over.';
   END IF;
   -- The session keeps the student's first join for the record; the deadline comes from the quiz.
   first_start := CASE WHEN q.status <> 'live' THEN NULL
     WHEN s.started_at IS NULL OR q.started_at IS NULL OR s.started_at < q.started_at THEN now()
     ELSE s.started_at END;
   INSERT INTO public.quiz_student_sessions(quiz_id,user_id,email,student_name,roll_number,started_at)
   VALUES(_quiz_id,auth.uid(),public.current_email(),left(trim(_name),120),left(trim(_roll),60),CASE WHEN q.status = 'live' THEN now() ELSE NULL END)
   ON CONFLICT(quiz_id,user_id) DO UPDATE SET status = 'active', session_token = gen_random_uuid(), last_seen_at = now(),
   started_at = first_start,
   attempt_number = public.quiz_student_sessions.attempt_number + 1,
   student_name = EXCLUDED.student_name, roll_number = EXCLUDED.roll_number, requested_at = NULL
   RETURNING * INTO s;
 ELSIF _action = 'heartbeat' AND s.status = 'active' AND s.session_token = _token THEN
   UPDATE public.quiz_student_sessions SET last_seen_at = now(), started_at = coalesce(started_at,CASE WHEN q.status = 'live' THEN now() ELSE NULL END) WHERE quiz_id = _quiz_id AND user_id = auth.uid() RETURNING * INTO s;
 ELSIF _action = 'request' THEN
   IF s.status IS NULL OR s.status NOT IN ('active','blocked','rejected','requested') THEN RAISE EXCEPTION 'No interrupted attempt to request.'; END IF;
   IF q.status = 'ended' THEN RAISE EXCEPTION 'The admin must restart this quiz first.'; END IF;
   UPDATE public.quiz_student_sessions SET status = 'requested', requested_at = coalesce(requested_at,now()), reviewed_at = NULL, reviewed_by = NULL WHERE quiz_id = _quiz_id AND user_id = auth.uid() RETURNING * INTO s;
 END IF;
 RETURN jsonb_build_object('status',coalesce(s.status,'new'),'token',CASE WHEN _action = 'begin' AND s.status = 'active' THEN s.session_token ELSE NULL END,
   'started_at',CASE WHEN q.status = 'draft' THEN NULL ELSE q.started_at END,'name',s.student_name,'roll',s.roll_number,
   'duration_minutes',q.duration_minutes,'quiz_status',q.status,'review_enabled',q.review_enabled,'server_now',now());
END $$;

REVOKE EXECUTE ON FUNCTION public.quiz_session_action(uuid,text,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.quiz_session_action(uuid,text,text,text,uuid) TO authenticated,service_role;

-- Check: review_enabled column, guard_quiz_review trigger, and has_review_actions = true.
SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quizzes' AND column_name = 'review_enabled';
SELECT tgname FROM pg_trigger WHERE tgname = 'guard_quiz_review';
SELECT position('quiz_review_action' IN p.prosrc) > 0 AS has_review_actions
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'quiz_session_action';
