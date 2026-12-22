-- QuizFlow 0013: one shared quiz timer for every student, kept on the server's clock.
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0012. Safe to re-run.
--
-- Problems this fixes:
-- 1. quizzes.started_at was written from the ADMIN's device clock (new Date() in the browser). When that
--    clock was ahead of the server, every retake looked like "the admin restarted the quiz after this
--    student's start", so the student got a fresh full timer after an approved retake.
-- 2. Students counted down with their OWN device clock. A phone whose clock was minutes or hours off
--    showed a different time than the admin, and a clock far enough ahead showed 0:00 at once, so the
--    quiz auto-submitted with no answers right after the student entered name and roll number.
--
-- Changes:
-- 1. A trigger stamps quizzes.started_at with the server's now() whenever a quiz goes live (start or
--    restart) and keeps it fixed while the quiz stays live. "Add time" only changes duration_minutes.
-- 2. Every student shares the quiz deadline: quizzes.started_at + duration_minutes, the same time the
--    admin's countdown shows. Late joiners get only the time that is left. Retakes, reloads and other
--    devices never change it. "End quiz" still ends it for everyone; a restart gives everyone a fresh start.
-- 3. quiz_session_action returns server_now, so the browser counts down with the server's clock.
-- 4. student_get_quiz and submit_attempt enforce the shared deadline with the same 3-minute grace.

-- 1. Server-stamped quiz start.
CREATE OR REPLACE FUNCTION public.stamp_quiz_start() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status = 'live' THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'live' THEN
      NEW.started_at := now();
    ELSE
      NEW.started_at := OLD.started_at;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS stamp_quiz_start ON public.quizzes;
CREATE TRIGGER stamp_quiz_start BEFORE INSERT OR UPDATE ON public.quizzes
FOR EACH ROW EXECUTE FUNCTION public.stamp_quiz_start();

-- 2. Session actions: shared deadline + server clock.
CREATE OR REPLACE FUNCTION public.quiz_session_action(_quiz_id uuid, _action text, _name text DEFAULT '', _roll text DEFAULT '', _token uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; s public.quiz_student_sessions; first_start timestamptz;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id FOR SHARE;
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
   'duration_minutes',q.duration_minutes,'quiz_status',q.status,'server_now',now());
END $$;

CREATE OR REPLACE FUNCTION public.student_get_quiz(_quiz_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; a public.attempts; s public.quiz_student_sessions; ends_at timestamptz;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
 SELECT * INTO a FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid();
 SELECT * INTO s FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid();
 ends_at := CASE WHEN q.status = 'draft' THEN NULL ELSE public.quiz_session_ends_at(q.started_at, q.duration_minutes) END;
 RETURN jsonb_build_object('found',true,'title',q.title,'status',q.status,'file_deleted',q.file_deleted,
 'duration_minutes',q.duration_minutes,'started_at',CASE WHEN q.status = 'draft' THEN NULL ELSE q.started_at END,
 'question_count',CASE WHEN jsonb_array_length(s.question_indices)>0 THEN jsonb_array_length(s.question_indices) ELSE least(coalesce(q.questions_per_attempt,q.question_count),q.question_count) END,
 'question_seconds',q.question_seconds,'shuffle_questions',true,'shuffle_options',q.shuffle_options,'requires_justification',q.requires_justification,
 'questions',CASE WHEN q.status = 'live' AND NOT q.file_deleted AND a.id IS NULL AND s.status = 'active' AND s.last_seen_at >= now() - interval '3 minutes'
     AND (ends_at IS NULL OR now() <= ends_at + interval '3 minutes')
   THEN CASE WHEN jsonb_array_length(s.question_indices)>0 THEN (SELECT jsonb_agg(q.questions->(item.value::text)::int ORDER BY item.ordinality) FROM jsonb_array_elements(s.question_indices) WITH ORDINALITY AS item(value,ordinality)) ELSE q.questions END
   ELSE '[]'::jsonb END,
 'submitted',a.id IS NOT NULL,'score',a.score,'total',a.total);
END $$;

CREATE OR REPLACE FUNCTION public.submit_attempt(_quiz_id uuid, _name text, _roll text, _answers jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; st public.quiz_student_sessions; s int := 0; i int; n int; choices jsonb; reasons jsonb; saved_reasons jsonb := '[]'::jsonb; choice int; reason text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 IF length(trim(coalesce(_name,''))) = 0 OR length(trim(coalesce(_roll,''))) = 0 THEN RAISE EXCEPTION 'name and roll number required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_quiz_id::text || auth.uid()::text,0));
 SELECT * INTO st FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid() FOR UPDATE;
 IF st.status IS DISTINCT FROM 'active' OR st.last_seen_at < now() - interval '3 minutes' THEN RAISE EXCEPTION 'Quiz closed. Admin approval is required.'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id FOR SHARE;
 IF NOT FOUND OR q.status = 'draft' OR q.file_deleted THEN RAISE EXCEPTION 'quiz not available'; END IF;
 IF q.started_at IS NOT NULL AND now() > public.quiz_session_ends_at(q.started_at, q.duration_minutes) + interval '3 minutes' THEN
   RAISE EXCEPTION 'Your quiz time is over.';
 END IF;
 IF EXISTS(SELECT 1 FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid()) THEN RAISE EXCEPTION 'already submitted'; END IF;
 choices := CASE WHEN jsonb_typeof(_answers) = 'object' THEN _answers->'answers' ELSE _answers END;
 reasons := CASE WHEN jsonb_typeof(_answers) = 'object' THEN _answers->'justifications' ELSE '[]'::jsonb END;
 IF jsonb_typeof(choices) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid answers.'; END IF;
 IF q.requires_justification AND jsonb_typeof(reasons) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid justifications.'; END IF;
 IF jsonb_array_length(st.question_indices)>0 THEN
 SELECT jsonb_agg(q.questions->(item.value::text)::int ORDER BY item.ordinality),jsonb_agg(q.answer_key->(item.value::text)::int ORDER BY item.ordinality) INTO q.questions,q.answer_key FROM jsonb_array_elements(st.question_indices) WITH ORDINALITY AS item(value,ordinality);
 END IF;
 n := jsonb_array_length(q.answer_key);
 FOR i IN 0 .. n - 1 LOOP
   choice := -1;
   IF jsonb_typeof(choices->i) = 'number' THEN choice := (choices->>i)::int; END IF;
   IF choice >= 0 THEN
     IF choice >= jsonb_array_length(q.questions->i->'options') THEN RAISE EXCEPTION 'Invalid selected option.'; END IF;
     IF q.requires_justification THEN
       IF jsonb_typeof(reasons->i) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Justification required for question %.',i+1; END IF;
       reason := btrim(reasons->>i, E' \t\n\r');
       IF length(reason) = 0 OR length(reason) > 2000 THEN RAISE EXCEPTION 'Write a justification of 1 to 2000 characters for question %.',i+1; END IF;
       saved_reasons := saved_reasons || jsonb_build_array(jsonb_build_object('question_index',i,'question',q.questions->i->>'q','selected_option',q.questions->i->'options'->>choice,'justification',reason));
     END IF;
     IF choice = (q.answer_key->>i)::int THEN s := s+1; END IF;
   END IF;
 END LOOP;
 INSERT INTO public.attempts(quiz_id,user_id,email,student_name,roll_number,answers,justifications,score,total) VALUES(_quiz_id,auth.uid(),public.current_email(),left(trim(_name),120),left(trim(_roll),60),choices,saved_reasons,s,n);
 UPDATE public.quiz_student_sessions SET status = 'completed' WHERE quiz_id = _quiz_id AND user_id = auth.uid();
 RETURN jsonb_build_object('score',s,'total',n);
END $$;

REVOKE EXECUTE ON FUNCTION public.quiz_session_action(uuid,text,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.quiz_session_action(uuid,text,text,text,uuid) TO authenticated,service_role;

-- Check: stamp_quiz_start should be listed and quiz_session_action should show returns_server_now = true.
SELECT tgname FROM pg_trigger WHERE tgname = 'stamp_quiz_start';
SELECT p.proname, position('server_now' IN p.prosrc) > 0 AS returns_server_now
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'quiz_session_action';
