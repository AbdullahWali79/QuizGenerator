ALTER TABLE public.quizzes ADD COLUMN questions_per_attempt integer CHECK (questions_per_attempt > 0);
ALTER TABLE public.quiz_student_sessions ADD COLUMN question_indices jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE FUNCTION public.assign_session_questions() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; wanted int;
BEGIN
 IF TG_OP = 'INSERT' OR NEW.session_token IS DISTINCT FROM OLD.session_token THEN
  SELECT * INTO q FROM public.quizzes WHERE id = NEW.quiz_id;
  wanted := least(coalesce(q.questions_per_attempt,jsonb_array_length(q.questions)),jsonb_array_length(q.questions));
  SELECT coalesce(jsonb_agg(idx),'[]'::jsonb) INTO NEW.question_indices FROM (SELECT idx FROM generate_series(0,jsonb_array_length(q.questions)-1) AS idx ORDER BY random() LIMIT wanted) chosen;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assign_session_questions BEFORE INSERT OR UPDATE ON public.quiz_student_sessions FOR EACH ROW EXECUTE FUNCTION public.assign_session_questions();
DO $$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.student_get_quiz(uuid)'::regprocedure) INTO definition;
 definition := replace(definition,'''question_count'',q.question_count,', '''question_count'',CASE WHEN jsonb_array_length(s.question_indices)>0 THEN jsonb_array_length(s.question_indices) ELSE least(coalesce(q.questions_per_attempt,q.question_count),q.question_count) END,');
 definition := replace(definition,'THEN q.questions ELSE', 'THEN CASE WHEN jsonb_array_length(s.question_indices)>0 THEN (SELECT jsonb_agg(q.questions->(item.value::text)::int ORDER BY item.ordinality) FROM jsonb_array_elements(s.question_indices) WITH ORDINALITY AS item(value,ordinality)) ELSE q.questions END ELSE');
 EXECUTE definition;
 SELECT pg_get_functiondef('public.submit_attempt(uuid,text,text,jsonb)'::regprocedure) INTO definition;
 definition := replace(definition,' n := jsonb_array_length(q.answer_key);', ' IF jsonb_array_length(st.question_indices)>0 THEN
 SELECT jsonb_agg(q.questions->(item.value::text)::int ORDER BY item.ordinality),jsonb_agg(q.answer_key->(item.value::text)::int ORDER BY item.ordinality) INTO q.questions,q.answer_key FROM jsonb_array_elements(st.question_indices) WITH ORDINALITY AS item(value,ordinality);
 END IF;
 n := jsonb_array_length(q.answer_key);');
 EXECUTE definition;
END $$;