-- QuizFlow 0017: minimum time before a student may submit.
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0016. Safe to re-run.
--
-- quizzes.min_submit_minutes (0 = submit any time, up to 1440). Counted from the shared quiz start
-- (quizzes.started_at, the same clock as the deadline), so it is the same moment for every student and
-- retakes or reloads never move it. It never goes past the deadline: when time is up or the admin ends
-- the quiz, answers are always accepted. Set while the quiz is a draft through quiz_session_action
-- 'settings_set' (JSON in _name), like the 0016 settings.

ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS min_submit_minutes integer NOT NULL DEFAULT 0;
ALTER TABLE public.quizzes DROP CONSTRAINT IF EXISTS quizzes_min_submit_minutes_check;
ALTER TABLE public.quizzes ADD CONSTRAINT quizzes_min_submit_minutes_check CHECK (min_submit_minutes BETWEEN 0 AND 1440);

-- quiz_settings_action from 0016, plus min_submit_minutes.
CREATE OR REPLACE FUNCTION public.quiz_settings_action(_quiz_id uuid, _action text, _payload text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; p jsonb; words int; mode text; min_submit int;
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
   min_submit := CASE WHEN p ? 'min_submit_minutes' THEN (p->>'min_submit_minutes')::int ELSE q.min_submit_minutes END;
   IF words IS NULL OR words < 0 OR words > 500 THEN RAISE EXCEPTION 'Minimum words must be between 0 and 500.'; END IF;
   IF mode NOT IN ('manual','after_end','after_submit') THEN RAISE EXCEPTION 'Invalid result review setting.'; END IF;
   IF min_submit IS NULL OR min_submit < 0 OR min_submit > 1440 THEN RAISE EXCEPTION 'Minimum time before submit must be between 0 and 1440 minutes.'; END IF;
   UPDATE public.quizzes SET min_justification_words = words, review_mode = mode, min_submit_minutes = min_submit WHERE id = _quiz_id RETURNING * INTO q;
 ELSIF _action <> 'settings' THEN
   RAISE EXCEPTION 'invalid settings action';
 END IF;
 RETURN jsonb_build_object('min_justification_words',q.min_justification_words,'review_mode',q.review_mode,
   'min_submit_minutes',q.min_submit_minutes,'review_enabled',q.review_enabled,'status',q.status);
END $$;
REVOKE EXECUTE ON FUNCTION public.quiz_settings_action(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.quiz_settings_action(uuid,text,text) TO authenticated,service_role;

-- student_get_quiz from 0016, plus min_submit_minutes.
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
 'requires_justification',q.requires_justification,'min_justification_words',q.min_justification_words,'min_submit_minutes',q.min_submit_minutes,'review_mode',q.review_mode,
 'questions',CASE WHEN q.status = 'live' AND NOT q.file_deleted AND a.id IS NULL AND s.status = 'active' AND s.last_seen_at >= now() - interval '3 minutes'
     AND (ends_at IS NULL OR now() <= ends_at + interval '3 minutes')
   THEN CASE WHEN jsonb_array_length(s.question_indices)>0 THEN (SELECT jsonb_agg(q.questions->(item.value::text)::int ORDER BY item.ordinality) FROM jsonb_array_elements(s.question_indices) WITH ORDINALITY AS item(value,ordinality)) ELSE q.questions END
   ELSE '[]'::jsonb END,
 'submitted',a.id IS NOT NULL,'score',a.score,'total',a.total);
END $$;

-- submit_attempt from 0016, plus the minimum time before submit.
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
 -- Minimum time before submit (0017): counted from the shared quiz start, never later than the deadline.
 -- 30 seconds of slack covers the browser's estimate of the server clock. An ended quiz can always be submitted.
 IF q.min_submit_minutes > 0 AND q.status = 'live' AND q.started_at IS NOT NULL
   AND now() < least(q.started_at + make_interval(mins => q.min_submit_minutes),
                     public.quiz_session_ends_at(q.started_at, q.duration_minutes)) - interval '30 seconds' THEN
   RAISE EXCEPTION 'You can submit this quiz only after % minutes from its start.', q.min_submit_minutes;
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

-- Check: the column exists and submit_attempt has_min_submit = true.
SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quizzes' AND column_name = 'min_submit_minutes';
SELECT position('min_submit_minutes' IN p.prosrc) > 0 AS has_min_submit
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'submit_attempt';
