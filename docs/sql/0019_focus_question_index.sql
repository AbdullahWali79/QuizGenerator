-- QuizFlow 0019: remember WHICH question a student was on when a focus violation happened.
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0018. Safe to re-run.
--
-- The admin's justifications view and PDF show, next to each question, a flag such as "Restricted key used"
-- and "Retake requested" so the teacher can take a viva on exactly that question. The browser sends the
-- question number (its original index, the same one used by answers and justifications) with each report.
-- Reports from before this update keep question_index NULL and are shown as "question unknown".
-- Until this file is applied the app keeps working: it falls back to the old call without a question.

ALTER TABLE public.quiz_focus_violations ADD COLUMN IF NOT EXISTS question_index integer;
ALTER TABLE public.quiz_focus_violations DROP CONSTRAINT IF EXISTS quiz_focus_violations_question_index_check;
ALTER TABLE public.quiz_focus_violations ADD CONSTRAINT quiz_focus_violations_question_index_check CHECK (question_index IS NULL OR question_index BETWEEN 0 AND 9999);

-- A new argument means a new signature; drop the old one so a call without the argument is not ambiguous.
DROP FUNCTION IF EXISTS public.interrupt_quiz_session(uuid, uuid, text);
CREATE OR REPLACE FUNCTION public.interrupt_quiz_session(_quiz_id uuid, _token uuid, _event_type text, _question_index integer DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.quiz_student_sessions;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 IF _event_type IS NULL OR _event_type NOT IN ('fullscreen_exit','tab_switch','keyboard_shortcut','menu_access','quiz_closed','session_reopened') THEN RAISE EXCEPTION 'invalid focus event'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_quiz_id::text || auth.uid()::text, 0));
 SELECT * INTO s FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid() FOR UPDATE;
 IF s.status = 'active' AND s.session_token = _token THEN
   UPDATE public.quiz_student_sessions SET status = 'blocked' WHERE quiz_id = _quiz_id AND user_id = auth.uid();
   INSERT INTO public.quiz_focus_violations(quiz_id,user_id,email,student_name,roll_number,event_type,question_index)
   VALUES(_quiz_id,auth.uid(),s.email,s.student_name,s.roll_number,_event_type,
     CASE WHEN _question_index BETWEEN 0 AND 9999 THEN _question_index ELSE NULL END);
 END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.interrupt_quiz_session(uuid,uuid,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.interrupt_quiz_session(uuid,uuid,text,integer) TO authenticated,service_role;
