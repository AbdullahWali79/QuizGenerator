-- QuizFlow 0020: a student who never pressed Submit (power cut, closed browser, restricted key, dead phone)
-- still gets a result from the answers they had solved when the time ended.
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0019. Safe to re-run.
--
-- 1. While a student takes the quiz, their browser saves its current answers (and reasons) to a private draft every
--    few seconds: save_attempt_draft. Only the signed-in student's own session token can write it; nobody can read it
--    directly, only finalize_quiz_attempts uses it.
-- 2. When the quiz has ended (admin pressed "End quiz") or its deadline plus the 3-minute grace has passed, the quiz owner
--    or super admin opening Results runs finalize_quiz_attempts: every student with a draft and no attempt gets an attempt
--    scored exactly like submit_attempt (options only, server-side). Answers whose required justification is missing or
--    too short count as unanswered, the same as a time-up submission from the browser. Disabled students are skipped.
-- 3. Only drafts saved after the quiz's current start count, so a restarted quiz never reuses an old run.
-- Until this file is applied the app keeps working as before (browser auto-submit at time-up).

CREATE TABLE IF NOT EXISTS public.quiz_answer_drafts (
 quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
 user_id uuid NOT NULL,
 payload jsonb NOT NULL,
 saved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (quiz_id, user_id)
);
ALTER TABLE public.quiz_answer_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quiz_answer_drafts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.quiz_answer_drafts TO service_role;

CREATE OR REPLACE FUNCTION public.save_attempt_draft(_quiz_id uuid, _token uuid, _payload jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE st public.quiz_student_sessions; q public.quizzes;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 IF _payload IS NULL OR jsonb_typeof(_payload) NOT IN ('array','object') OR pg_column_size(_payload) > 262144 THEN RAISE EXCEPTION 'invalid draft'; END IF;
 SELECT * INTO st FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid();
 IF NOT FOUND OR st.session_token IS DISTINCT FROM _token OR st.status NOT IN ('active','blocked','requested') THEN RETURN; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id;
 IF NOT FOUND OR q.file_deleted OR q.status <> 'live' THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid()) THEN RETURN; END IF;
 INSERT INTO public.quiz_answer_drafts(quiz_id,user_id,payload,saved_at) VALUES(_quiz_id,auth.uid(),_payload,now())
 ON CONFLICT (quiz_id,user_id) DO UPDATE SET payload = EXCLUDED.payload, saved_at = now();
END $$;

CREATE OR REPLACE FUNCTION public.finalize_quiz_attempts(_quiz_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; d record; st public.quiz_student_sessions; qs jsonb; ak jsonb; choices jsonb; reasons jsonb;
 saved_reasons jsonb; fixed jsonb; sc int; n int; i int; choice int; reason text; made int := 0;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'quiz not available'; END IF;
 IF NOT (public.is_super_admin() OR (public.is_active_admin() AND lower(q.admin_email) = lower(public.current_email()))) THEN RAISE EXCEPTION 'not authorized'; END IF;
 IF q.file_deleted OR q.answer_key IS NULL THEN RETURN 0; END IF;
 IF NOT (q.status = 'ended' OR (q.status = 'live' AND q.started_at IS NOT NULL
   AND now() > public.quiz_session_ends_at(q.started_at, q.duration_minutes) + interval '3 minutes')) THEN RETURN 0; END IF;
 FOR d IN SELECT * FROM public.quiz_answer_drafts WHERE quiz_id = _quiz_id AND (q.started_at IS NULL OR saved_at >= q.started_at) LOOP
   PERFORM pg_advisory_xact_lock(hashtextextended(_quiz_id::text || d.user_id::text, 0));
   CONTINUE WHEN EXISTS(SELECT 1 FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = d.user_id);
   SELECT * INTO st FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = d.user_id FOR UPDATE;
   CONTINUE WHEN NOT FOUND OR st.disabled_reason IS NOT NULL;
   choices := CASE WHEN jsonb_typeof(d.payload) = 'object' THEN d.payload->'answers' ELSE d.payload END;
   reasons := CASE WHEN jsonb_typeof(d.payload) = 'object' THEN d.payload->'justifications' ELSE '[]'::jsonb END;
   CONTINUE WHEN jsonb_typeof(choices) IS DISTINCT FROM 'array';
   qs := q.questions; ak := q.answer_key;
   IF jsonb_array_length(st.question_indices) > 0 THEN
     SELECT jsonb_agg(q.questions->(item.value::text)::int ORDER BY item.ordinality), jsonb_agg(q.answer_key->(item.value::text)::int ORDER BY item.ordinality)
       INTO qs, ak FROM jsonb_array_elements(st.question_indices) WITH ORDINALITY AS item(value,ordinality);
   END IF;
   n := jsonb_array_length(ak); sc := 0; saved_reasons := '[]'::jsonb; fixed := '[]'::jsonb;
   FOR i IN 0 .. n - 1 LOOP
     choice := -1;
     IF jsonb_typeof(choices->i) = 'number' THEN choice := (choices->>i)::int; END IF;
     IF choice >= jsonb_array_length(qs->i->'options') THEN choice := -1; END IF;
     IF choice >= 0 AND q.requires_justification THEN
       reason := CASE WHEN jsonb_typeof(reasons->i) = 'string' THEN btrim(reasons->>i, E' \t\n\r') ELSE '' END;
       IF length(reason) = 0 OR length(reason) > 2000
         OR (q.min_justification_words > 0 AND cardinality(regexp_split_to_array(reason, '\s+')) < q.min_justification_words) THEN
         choice := -1;
       ELSE
         saved_reasons := saved_reasons || jsonb_build_array(jsonb_build_object('question_index',i,'question',qs->i->>'q','selected_option',qs->i->'options'->>choice,'justification',reason));
       END IF;
     END IF;
     IF choice >= 0 AND choice = (ak->>i)::int THEN sc := sc + 1; END IF;
     -- Keep the stored answers consistent with what was credited.
     fixed := fixed || to_jsonb(choice);
   END LOOP;
   INSERT INTO public.attempts(quiz_id,user_id,email,student_name,roll_number,answers,justifications,score,total)
   VALUES(_quiz_id,d.user_id,st.email,st.student_name,st.roll_number,fixed,saved_reasons,sc,n);
   UPDATE public.quiz_student_sessions SET status = 'completed' WHERE quiz_id = _quiz_id AND user_id = d.user_id;
   DELETE FROM public.quiz_answer_drafts WHERE quiz_id = _quiz_id AND user_id = d.user_id;
   made := made + 1;
 END LOOP;
 RETURN made;
END $$;

REVOKE EXECUTE ON FUNCTION public.save_attempt_draft(uuid,uuid,jsonb), public.finalize_quiz_attempts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_attempt_draft(uuid,uuid,jsonb), public.finalize_quiz_attempts(uuid) TO authenticated, service_role;
