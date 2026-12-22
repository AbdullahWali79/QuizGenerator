# Neon database setup

The app's database is Neon (project `blue-paper-81749094`, branch `production`).
A fresh branch is set up by running these files in order:

1. `db/neon/0000_prelude.sql`
2. `drizzle/migrations/0000_quiz_app_schema.sql` … `0007_random_questions_per_student.sql`
3. `docs/sql/0008_sampling_and_timer.sql` … `0020_auto_finalize_unsubmitted.sql`
4. `db/neon/9000_neon_auth_email.sql`
5. `db/neon/9001_super_admin.sql` (super admin: cryptohawke01@gmail.com)

To change the super admin, edit `9001_super_admin.sql` and run it, or
`UPDATE public.app_config SET super_admin_email = '…' WHERE id = 1;`.
