-- QuizFlow 0010: let the quiz owner (an active admin) or the super admin permanently delete a quiz whose file
-- was already deleted, together with all of its attempts, student sessions and focus reports.
--
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0000-0009.
-- Safe to re-run: every statement is idempotent.
--
-- Why: admins asked to remove old "Ended / File deleted" quizzes from their list. The app first asks for
-- confirmation, and the policy below only allows the delete once the quiz file is already deleted, so a
-- live or draft quiz can never disappear in one click.

-- 1. Child rows follow the quiz. attempts already cascade (0000); sessions and focus reports did not.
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

-- 2. Who may delete: the super admin, or the active admin who owns the quiz. Only after "Delete file".
DROP POLICY IF EXISTS "quizzes delete" ON public.quizzes;
CREATE POLICY "quizzes delete" ON public.quizzes FOR DELETE TO authenticated
USING (
  file_deleted
  AND (
    (SELECT public.is_super_admin())
    OR (admin_email = (SELECT public.current_email()) AND (SELECT public.is_active_admin()))
  )
);
