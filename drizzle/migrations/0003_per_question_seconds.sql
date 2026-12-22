ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS question_seconds integer NOT NULL DEFAULT 60 CHECK (question_seconds BETWEEN 5 AND 3600);
CREATE OR REPLACE FUNCTION public.student_get_quiz(_quiz_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE q public.quizzes; a public.attempts;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
  SELECT * INTO a FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid();
  RETURN jsonb_build_object(
    'found', true, 'id', q.id, 'title', q.title, 'status', q.status,
    'file_deleted', q.file_deleted,
    'duration_minutes', q.duration_minutes, 'started_at', q.started_at,
    'question_count', q.question_count, 'question_seconds', q.question_seconds,
    'questions', CASE WHEN q.status = 'live' AND a.id IS NULL THEN q.questions ELSE '[]'::jsonb END,
    'submitted', a.id IS NOT NULL, 'score', a.score, 'total', a.total);
END $function$;