-- QuizFlow 0011: any active admin (not only the quiz owner) or the super admin may permanently delete a quiz
-- whose file was already deleted, together with all of its attempts, student sessions and focus reports.
--
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0000-0009.
-- Self-contained: it also applies the ON DELETE CASCADE part of 0010, so it works even if 0010 was never run.
-- Safe to re-run: every statement is idempotent.
--
-- Why: admins share quiz housekeeping, so any admin must be able to clear an old "Ended / File deleted" quiz.
-- The delete still requires "Delete file" first, so a live or draft quiz can never disappear in one click.

-- 1. Child rows follow the quiz. attempts already cascade (0000); sessions and focus reports did not before 0010.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conrelid::regclass AS tbl, conname
    FROM pg_constraint
    WHERE contype = 'f'
      AND confrelid = 'public.quizzes'::regclass
      AND conrelid IN ('public.quiz_focus_violations'::regclass, 'public.quiz_student_sessions'::regclass)
      AND confdeltype <> 'c'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE contype = 'f' AND confrelid = 'public.quizzes'::regclass
      AND conrelid = 'public.quiz_focus_violations'::regclass AND confdeltype = 'c'
  ) THEN
    ALTER TABLE public.quiz_focus_violations
      ADD CONSTRAINT quiz_focus_violations_quiz_id_fkey FOREIGN KEY (quiz_id) REFERENCES public.quizzes(id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE contype = 'f' AND confrelid = 'public.quizzes'::regclass
      AND conrelid = 'public.quiz_student_sessions'::regclass AND confdeltype = 'c'
  ) THEN
    ALTER TABLE public.quiz_student_sessions
      ADD CONSTRAINT quiz_student_sessions_quiz_id_fkey FOREIGN KEY (quiz_id) REFERENCES public.quizzes(id) ON DELETE CASCADE;
  END IF;
END $$;

-- 2. Who may delete: the super admin or any active admin. Only after "Delete file".
DROP POLICY IF EXISTS "quizzes delete" ON public.quizzes;
CREATE POLICY "quizzes delete" ON public.quizzes FOR DELETE TO authenticated
USING (
  file_deleted
  AND ((SELECT public.is_super_admin()) OR (SELECT public.is_active_admin()))
);
