-- QuizFlow 0016: more quiz options when creating a quiz.
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0015. Safe to re-run.
--
-- 1. quizzes.shuffle_questions is now honoured (it was always forced on). Admins choose it while the quiz is a draft.
-- 2. quizzes.min_justification_words (0 = any reason is enough, else 1 to 500 words). submit_attempt refuses
--    a selected answer whose reason is shorter; the browser turns such an answer into "unanswered" when time runs out.
-- 3. quizzes.review_mode decides when a student may see and download their own answer review:
--      'manual'       after the quiz ends, once the owner switches on "Allow answer review" (the 0015 behaviour)
--      'after_end'    opens by itself the moment the quiz ends (the owner can still switch it off)
--      'after_submit' each student right after they submit, even while others are still taking the quiz.
--    The admin picks this knowingly: in 'after_submit' a student could share correct answers with classmates
--    who have not finished yet.
-- 4. The new settings are read and written through quiz_session_action (_action 'settings' | 'settings_set',
--    _name = JSON of the settings), so the app needs no new generated Supabase types.

ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS min_justification_words integer NOT NULL DEFAULT 0;
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS review_mode text NOT NULL DEFAULT 'manual';
ALTER TABLE public.quizzes DROP CONSTRAINT IF EXISTS quizzes_min_justification_words_check;
ALTER TABLE public.quizzes ADD CONSTRAINT quizzes_min_justification_words_check CHECK (min_justification_words BETWEEN 0 AND 500);
ALTER TABLE public.quizzes DROP CONSTRAINT IF EXISTS quizzes_review_mode_check;
ALTER TABLE public.quizzes ADD CONSTRAINT quizzes_review_mode_check CHECK (review_mode IN ('manual','after_end','after_submit'));

-- Review switch: off while the quiz is not ended or its file is deleted; on by itself when an 'after_end' quiz ends.
CREATE OR REPLACE FUNCTION public.guard_quiz_review() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'ended' OR NEW.file_deleted THEN
    NEW.review_enabled := false;
  ELSIF NEW.review_mode = 'after_end' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'ended') THEN
    NEW.review_enabled := true;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_quiz_review ON public.quizzes;
CREATE TRIGGER guard_quiz_review BEFORE INSERT OR UPDATE ON public.quizzes
FOR EACH ROW EXECUTE FUNCTION public.guard_quiz_review();

-- Settings the generated types do not know yet. Owner admin or super admin only; changes only while draft.
CREATE OR REPLACE FUNCTION public.quiz_settings_action(_quiz_id uuid, _action text, _payload text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; p jsonb; words int; mode text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'quiz not available'; END IF;
 IF NOT (public.is_super_admin() OR (public.is_active_admin() AND lower(q.admin_email) = lower(public.current_email()))) THEN
   RAISE EXCEPTION 'Only the quiz owner or the super admin can change quiz settings.';
 END IF;
 IF _action = 'settings_set' THEN
   IF q.status <> 'draft' THEN RAISE EXCEPTION 'Settings can only be changed while the quiz is a draft.'; END IF;
   BEGIN
     p := coalesce(nullif(_payload,''),'{}')::jsonb;
   EXCEPTION WHEN others THEN RAISE EXCEPTION 'Invalid settings.';
   END;
   words := CASE WHEN p ? 'min_justification_words' THEN (p->>'min_justification_words')::int ELSE q.min_justification_words END;
   mode := CASE WHEN p ? 'review_mode' THEN p->>'review_mode' ELSE q.review_mode END;
   IF words IS NULL OR words < 0 OR words > 500 THEN RAISE EXCEPTION 'Minimum words must be between 0 and 500.'; END IF;
   IF mode NOT IN ('manual','after_end','after_submit') THEN RAISE EXCEPTION 'Invalid result review setting.'; END IF;
   UPDATE public.quizzes SET min_justification_words = words, review_mode = mode WHERE id = _quiz_id RETURNING * INTO q;
 ELSIF _action <> 'settings' THEN
   RAISE EXCEPTION 'invalid settings action';
 END IF;
 RETURN jsonb_build_object('min_justification_words',q.min_justification_words,'review_mode',q.review_mode,
   'review_enabled',q.review_enabled,'status',q.status);
END $$;
REVOKE EXECUTE ON FUNCTION public.quiz_settings_action(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.quiz_settings_action(uuid,text,text) TO authenticated,service_role;

-- 0015's review action, now following review_mode.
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
 IF a.id IS NULL THEN RETURN jsonb_build_object('available',false,'reason','not_submitted','review_mode',q.review_mode); END IF;
 IF q.file_deleted THEN RETURN jsonb_build_object('available',false,'reason','file_deleted','review_mode',q.review_mode); END IF;
 IF q.review_mode <> 'after_submit' THEN
   IF q.status <> 'ended' THEN RETURN jsonb_build_object('available',false,'reason','quiz_not_ended','review_mode',q.review_mode); END IF;
   IF NOT q.review_enabled THEN RETURN jsonb_build_object('available',false,'reason','review_off','review_mode',q.review_mode); END IF;
 END IF;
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
   'score',a.score,'total',a.total,'submitted_at',a.submitted_at,'items',items,'review_mode',q.review_mode);
END $$;
REVOKE EXECUTE ON FUNCTION public.quiz_review_action(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.quiz_review_action(uuid,text) TO authenticated,service_role;

-- quiz_session_action from 0015, plus the settings actions.
CREATE OR REPLACE FUNCTION public.quiz_session_action(_quiz_id uuid, _action text, _name text DEFAULT '', _roll text DEFAULT '', _token uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; s public.quiz_student_sessions; first_start timestamptz;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 -- Quiz settings (0016): admin only, _name carries the settings JSON.
 IF _action IN ('settings','settings_set') THEN RETURN public.quiz_settings_action(_quiz_id, _action, _name); END IF;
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

-- student_get_quiz from 0013: honours shuffle_questions and tells the browser the minimum words.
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
 'question_seconds',q.question_seconds,'shuffle_questions',q.shuffle_questions,'shuffle_options',q.shuffle_options,
 'requires_justification',q.requires_justification,'min_justification_words',q.min_justification_words,'review_mode',q.review_mode,
 'questions',CASE WHEN q.status = 'live' AND NOT q.file_deleted AND a.id IS NULL AND s.status = 'active' AND s.last_seen_at >= now() - interval '3 minutes'
     AND (ends_at IS NULL OR now() <= ends_at + interval '3 minutes')
   THEN CASE WHEN jsonb_array_length(s.question_indices)>0 THEN (SELECT jsonb_agg(q.questions->(item.value::text)::int ORDER BY item.ordinality) FROM jsonb_array_elements(s.question_indices) WITH ORDINALITY AS item(value,ordinality)) ELSE q.questions END
   ELSE '[]'::jsonb END,
 'submitted',a.id IS NOT NULL,'score',a.score,'total',a.total);
END $$;

-- submit_attempt from 0013, plus the minimum word count for each reason.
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
       IF q.min_justification_words > 0 AND cardinality(regexp_split_to_array(reason, '\s+')) < q.min_justification_words THEN
         RAISE EXCEPTION 'Write at least % words of justification for question %.',q.min_justification_words,i+1;
       END IF;
       saved_reasons := saved_reasons || jsonb_build_array(jsonb_build_object('question_index',i,'question',q.questions->i->>'q','selected_option',q.questions->i->'options'->>choice,'justification',reason));
     END IF;
     IF choice = (q.answer_key->>i)::int THEN s := s+1; END IF;
   END IF;
 END LOOP;
 INSERT INTO public.attempts(quiz_id,user_id,email,student_name,roll_number,answers,justifications,score,total) VALUES(_quiz_id,auth.uid(),public.current_email(),left(trim(_name),120),left(trim(_roll),60),choices,saved_reasons,s,n);
 UPDATE public.quiz_student_sessions SET status = 'completed' WHERE quiz_id = _quiz_id AND user_id = auth.uid();
 RETURN jsonb_build_object('score',s,'total',n);
END $$;

-- Check: both new columns, and has_settings_actions = true.
SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quizzes'
  AND column_name IN ('min_justification_words','review_mode');
SELECT position('quiz_settings_action' IN p.prosrc) > 0 AS has_settings_actions
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'quiz_session_action';
