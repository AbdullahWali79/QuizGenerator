-- Quiz-WCIS 0008: question-bank sampling validation, optional per-question timer, stable question assignment.
-- Run ONCE in the Supabase SQL Editor, after migrations 0000-0007 (drizzle/migrations) have been applied.
-- Safe to re-run: every statement is idempotent.

-- 1. Per-question timer: 0 disables it, otherwise 5-3600 seconds.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.quizzes'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%question_seconds%'
  LOOP
    EXECUTE format('ALTER TABLE public.quizzes DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.quizzes ADD CONSTRAINT quizzes_question_seconds_check CHECK (question_seconds = 0 OR question_seconds BETWEEN 5 AND 3600);

-- 2. "Questions per student" can never exceed the size of the question bank, and is locked once the quiz leaves draft.
CREATE OR REPLACE FUNCTION public.validate_quiz_questions_per_attempt() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.questions_per_attempt IS NOT NULL AND NOT NEW.file_deleted THEN
    IF NEW.questions_per_attempt < 1 THEN
      RAISE EXCEPTION 'Questions per student must be at least 1.';
    END IF;
    IF NEW.questions_per_attempt > jsonb_array_length(NEW.questions) THEN
      RAISE EXCEPTION 'Questions per student cannot exceed the % questions in the bank.', jsonb_array_length(NEW.questions);
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status <> 'draft' AND NOT NEW.file_deleted
     AND NEW.questions_per_attempt IS DISTINCT FROM OLD.questions_per_attempt THEN
    RAISE EXCEPTION 'Questions per student can only change before the quiz starts.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS validate_quiz_questions_per_attempt ON public.quizzes;
CREATE TRIGGER validate_quiz_questions_per_attempt BEFORE INSERT OR UPDATE ON public.quizzes
FOR EACH ROW EXECUTE FUNCTION public.validate_quiz_questions_per_attempt();

-- 3. The server picks each student's random questions once and keeps them across an approved retake, so a student who is
--    resumed after an interruption (with their saved answers) sees the same questions. A new set is drawn only when the
--    stored set no longer fits the quiz (for example the admin edited the draft).
CREATE OR REPLACE FUNCTION public.assign_session_questions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; total int; wanted int;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.session_token IS NOT DISTINCT FROM OLD.session_token THEN
    RETURN NEW;
  END IF;
  SELECT * INTO q FROM public.quizzes WHERE id = NEW.quiz_id;
  total := jsonb_array_length(q.questions);
  wanted := least(coalesce(q.questions_per_attempt, total), total);
  IF TG_OP = 'UPDATE' AND wanted > 0 AND jsonb_array_length(OLD.question_indices) = wanted
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(OLD.question_indices) AS e(v) WHERE e.v::int >= total) THEN
    NEW.question_indices := OLD.question_indices;
    RETURN NEW;
  END IF;
  SELECT coalesce(jsonb_agg(idx), '[]'::jsonb) INTO NEW.question_indices
  FROM (SELECT idx FROM generate_series(0, total - 1) AS idx ORDER BY random() LIMIT wanted) chosen;
  RETURN NEW;
END $$;
