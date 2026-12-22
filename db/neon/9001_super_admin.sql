-- Super admin for the Neon database (replaces the email set by
-- drizzle/migrations/0001_set_super_admin.sql). Run after 9000.
UPDATE public.app_config SET super_admin_email = 'cryptohawke01@gmail.com' WHERE id = 1;
