-- Quiz-WCIS 0012: per-student quiz timer and "Add time" for live quizzes.
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0008-0011. Safe to re-run.
--
-- 1. Each student's countdown starts when THEY first begin the quiz, not when the admin pressed Start.
--    Deadline = session.started_at (first join) + duration_minutes. A retake approved by the admin,
--    a reload or another device NEVER moves started_at, so the clock keeps running while the student
--    waits for approval and every student is finished within the minutes the admin set.
--    Only an admin restart of an ended quiz gives the student a fresh start.
-- 2. "End quiz" still ends the quiz for everyone at once. Late joiners get the full duration.
-- 3. While a quiz is live an admin may only INCREASE duration_minutes ("Add time"); every student's
--    deadline moves by the same amount. Other duration changes stay draft-only.
-- 4. student_get_quiz and submit_attempt enforce the deadline, with the same 3-minute grace as the
--    last-seen window (src/lib/quiz-session.ts SERVER_SESSION_GRACE_MS) for a submit delayed by the network.
--
-- quiz_session_action, student_get_quiz and submit_attempt are replaced with the versions from
-- drizzle 0005-0007 + docs/sql/0009 plus the changes above.

-- Deadline of one student's attempt; NULL while the student has not started.
CREATE OR REPLACE FUNCTION public.quiz_session_ends_at(_started_at timestamptz, _duration_minutes integer)
RETURNS timestamptz LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN _started_at IS NULL THEN NULL ELSE _started_at + make_interval(mins => greatest(0, _duration_minutes)) END
$$;

-- Duration is draft-only, except that a live quiz may be extended (never shortened).
CREATE OR REPLACE FUNCTION public.guard_quiz_duration() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.duration_minutes IS DISTINCT FROM OLD.duration_minutes AND OLD.status <> 'draft' THEN
    IF OLD.status <> 'live' OR NEW.status <> 'live' THEN
      RAISE EXCEPTION 'Quiz time can only be added while the quiz is live.';
    END IF;
    IF NEW.duration_minutes <= OLD.duration_minutes THEN
      RAISE EXCEPTION 'A live quiz can only be given more time, never less.';
    END IF;
    IF NEW.duration_minutes > 1440 THEN
      RAISE EXCEPTION 'A quiz cannot be longer than 24 hours.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_quiz_duration ON public.quizzes;
CREATE TRIGGER guard_quiz_duration BEFORE UPDATE ON public.quizzes
FOR EACH ROW EXECUTE FUNCTION public.guard_quiz_duration();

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
     RETURN jsonb_build_object('status',s.status);
   END IF;
   -- The student's clock starts at their first begin and is kept for every retake; it starts again
   -- only if the admin restarted the quiz after this student's start.
   first_start := CASE WHEN q.status <> 'live' THEN NULL
     WHEN s.started_at IS NULL OR q.started_at IS NULL OR s.started_at < q.started_at THEN now()
     ELSE s.started_at END;
   IF first_start IS NOT NULL AND now() > public.quiz_session_ends_at(first_start, q.duration_minutes) THEN
     RAISE EXCEPTION 'Your quiz time is over.';
   END IF;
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
   'started_at',s.started_at,'name',s.student_name,'roll',s.roll_number,
   'duration_minutes',q.duration_minutes,'quiz_status',q.status);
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
 ends_at := public.quiz_session_ends_at(s.started_at, q.duration_minutes);
 RETURN jsonb_build_object('found',true,'title',q.title,'status',q.status,'file_deleted',q.file_deleted,
 'duration_minutes',q.duration_minutes,'started_at',s.started_at,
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
 IF st.started_at IS NOT NULL AND now() > public.quiz_session_ends_at(st.started_at, q.duration_minutes) + interval '3 minutes' THEN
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

-- Clean up an earlier draft of this file, if it was ever run.
DROP TRIGGER IF EXISTS bank_quiz_session_time ON public.quiz_student_sessions;
DROP FUNCTION IF EXISTS public.bank_quiz_session_time();
DROP FUNCTION IF EXISTS public.quiz_session_ends_at(timestamptz, integer, integer);

-- Check: guard_quiz_duration should be listed and both functions should show checks_deadline = true.
SELECT tgname FROM pg_trigger WHERE tgname = 'guard_quiz_duration';
SELECT p.proname, position('quiz_session_ends_at' IN p.prosrc) > 0 AS checks_deadline
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('student_get_quiz','submit_attempt') ORDER BY p.proname;
