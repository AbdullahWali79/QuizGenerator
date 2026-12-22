-- Pro admins can set their own watermark text (Quiz-WCIS).
-- It is shown on the quiz page their students see and on the PDFs of their quizzes, only while
-- their Pro package is open. The student's own name/roll/email watermark stays on every package.
-- Builds on docs/sql/0022_self_serve_packages.sql.

ALTER TABLE public.admins
  ADD COLUMN IF NOT EXISTS watermark text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.my_package() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'plan', public.active_plan(public.current_email()),
    'ends_at', (SELECT max(ends_at) FROM public.package_payments
                WHERE admin_email = public.current_email() AND status = 'approved' AND ends_at > now()),
    'pending', (SELECT jsonb_build_object('plan', plan, 'amount', amount, 'transaction_id', transaction_id, 'created_at', created_at)
                FROM public.package_payments WHERE admin_email = public.current_email() AND status = 'pending'),
    'last_rejected', (SELECT jsonb_build_object('plan', plan, 'transaction_id', transaction_id, 'review_note', review_note, 'reviewed_at', reviewed_at)
                      FROM public.package_payments WHERE admin_email = public.current_email() AND status = 'rejected'
                      AND reviewed_at > coalesce((SELECT max(created_at) FROM public.package_payments
                                                  WHERE admin_email = public.current_email() AND status <> 'rejected'), '-infinity')
                      ORDER BY reviewed_at DESC LIMIT 1),
    'logo', coalesce((SELECT logo FROM public.admins WHERE email = public.current_email()), ''),
    'watermark', coalesce((SELECT watermark FROM public.admins WHERE email = public.current_email()), ''),
    'bank', (SELECT jsonb_build_object('bank_name', pay_bank_name, 'account_title', pay_account_title,
                                       'account_number', pay_account_number, 'note', pay_note)
             FROM public.app_config WHERE id = 1)
  )
  WHERE public.current_email() <> ''
$$;
REVOKE ALL ON FUNCTION public.my_package() FROM public;
GRANT EXECUTE ON FUNCTION public.my_package() TO authenticated;

-- '' removes the watermark, also after the Pro package has ended.
CREATE OR REPLACE FUNCTION public.set_admin_watermark(p_text text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_text text := btrim(regexp_replace(coalesce(p_text, ''), '[[:cntrl:]]+', ' ', 'g'));
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active admin can set a watermark';
  END IF;
  IF v_text <> '' AND public.active_plan(public.current_email()) IS DISTINCT FROM 'pro' THEN
    RAISE EXCEPTION 'Your own watermark is part of the Pro package';
  END IF;
  IF length(v_text) > 40 THEN
    RAISE EXCEPTION 'The watermark can be at most 40 characters';
  END IF;
  UPDATE public.admins SET watermark = v_text WHERE email = public.current_email();
END
$$;
REVOKE ALL ON FUNCTION public.set_admin_watermark(text) FROM public;
GRANT EXECUTE ON FUNCTION public.set_admin_watermark(text) TO authenticated;

-- The quiz owner's watermark, only while their Pro package is open.
CREATE OR REPLACE FUNCTION public.quiz_watermark(p_quiz_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.active_plan(q.admin_email) = 'pro' THEN a.watermark ELSE '' END
  FROM public.quizzes q JOIN public.admins a ON a.email = q.admin_email
  WHERE q.id = p_quiz_id
$$;
REVOKE ALL ON FUNCTION public.quiz_watermark(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.quiz_watermark(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
