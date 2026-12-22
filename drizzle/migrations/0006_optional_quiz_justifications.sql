ALTER TABLE public.quizzes ADD COLUMN requires_justification boolean NOT NULL DEFAULT false;
ALTER TABLE public.attempts ADD COLUMN justifications jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE FUNCTION public.guard_quiz_justification_mode() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN
 IF NEW.requires_justification IS DISTINCT FROM OLD.requires_justification AND OLD.status <> 'draft' THEN RAISE EXCEPTION 'Justification mode can only change before the quiz starts.'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_quiz_justification_mode BEFORE UPDATE ON public.quizzes FOR EACH ROW EXECUTE FUNCTION public.guard_quiz_justification_mode();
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
 'shuffle_questions',true,'shuffle_options',q.shuffle_options,'requires_justification',q.requires_justification,
 'questions',CASE WHEN q.status = 'live' AND NOT q.file_deleted AND a.id IS NULL AND s.status = 'active' AND s.last_seen_at >= now() - interval '45 seconds' THEN q.questions ELSE '[]'::jsonb END,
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
 IF st.status IS DISTINCT FROM 'active' OR st.last_seen_at < now() - interval '45 seconds' THEN RAISE EXCEPTION 'Quiz closed. Admin approval is required.'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id FOR SHARE;
 IF NOT FOUND OR q.status = 'draft' OR q.file_deleted THEN RAISE EXCEPTION 'quiz not available'; END IF;
 IF EXISTS(SELECT 1 FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid()) THEN RAISE EXCEPTION 'already submitted'; END IF;
 choices := CASE WHEN jsonb_typeof(_answers) = 'object' THEN _answers->'answers' ELSE _answers END;
 reasons := CASE WHEN jsonb_typeof(_answers) = 'object' THEN _answers->'justifications' ELSE '[]'::jsonb END;
 IF jsonb_typeof(choices) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid answers.'; END IF;
 IF q.requires_justification AND jsonb_typeof(reasons) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid justifications.'; END IF;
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