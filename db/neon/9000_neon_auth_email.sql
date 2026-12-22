-- Run after docs/sql/0020. Roles come from the signed-in email. On Neon the
-- email comes from Neon Auth's user table, and only a verified email counts:
-- Neon Auth also allows email/password sign-up, and an unverified address must
-- never match an admin email. Google sign-in emails are verified.
CREATE OR REPLACE FUNCTION public.current_email() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT lower(coalesce((
    SELECT u.email FROM neon_auth."user" u
    WHERE u.id = auth.uid() AND u."emailVerified"
  ), ''))
$$;
REVOKE ALL ON FUNCTION public.current_email() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_email() TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
NOTIFY pgrst, 'reload schema';
