-- QuizFlow 0014: the super admin may edit and delete admins, but never in a way that orphans quiz history.
--
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0000-0013.
-- Safe to re-run: every statement is idempotent.
--
-- Why: quizzes are linked to their owner only by quizzes.admin_email (plain text, no foreign key).
-- Deleting an admin, or changing their email, while they still own quizzes would leave those quizzes
-- (and their attempts) without an owner who can sign in. The "admins update"/"admins delete" policies
-- from 0000 already restrict these writes to the super admin; this trigger adds the history guard.
-- The super admin page applies the same rule; deactivating an admin is always allowed instead.

CREATE OR REPLACE FUNCTION public.guard_admin_quiz_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (TG_OP = 'DELETE' OR NEW.email IS DISTINCT FROM OLD.email)
     AND EXISTS (SELECT 1 FROM public.quizzes WHERE admin_email = OLD.email) THEN
    RAISE EXCEPTION 'admin % still owns quizzes: deactivate the admin instead', OLD.email
      USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_admin_quiz_owner ON public.admins;
CREATE TRIGGER guard_admin_quiz_owner BEFORE UPDATE OR DELETE ON public.admins
FOR EACH ROW EXECUTE FUNCTION public.guard_admin_quiz_owner();
