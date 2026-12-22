-- Neon prelude: run before drizzle/migrations/0000-0007 and docs/sql/0008-0020.
-- Neon's Data API already has the authenticated, anonymous and authenticator
-- roles and pg_session_jwt's auth.uid()/auth.jwt(). The quiz SQL also grants to
-- service_role and revokes from anon (Supabase roles), so create both without
-- login. Neon never uses them; the revokes from PUBLIC still apply.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO authenticated;
