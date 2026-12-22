-- QuizFlow 0018: attendance list and "disable student" (absent / cheating).
-- Run ONCE in the Supabase SQL Editor (or ask Lovable to apply it), after 0017. Safe to re-run.
--
-- The quiz owner admin or the super admin can see everyone who opened a quiz (attendance) and disable a
-- student with a reason: 'absent' (taking the quiz from home, not allowed) or 'cheating'. A disabled student
-- is closed out at once (their heartbeat sees status 'blocked'), cannot submit, and cannot ask for or be
-- approved for a retake until the admin enables them again. Disabled students' marks are not counted in
-- the results PDF; the PDF lists them with their reason instead.
--
-- Everything goes through quiz_session_action (_action 'attendance' | 'disable' | 'enable'), like the 0016
-- settings, because the generated Supabase types do not list new functions. 'disable' takes JSON in _name:
-- {"user_id":"<uuid>","reason":"absent"|"cheating"}; 'enable' takes {"user_id":"<uuid>"}.

ALTER TABLE public.quiz_student_sessions ADD COLUMN IF NOT EXISTS disabled_reason text;
ALTER TABLE public.quiz_student_sessions ADD COLUMN IF NOT EXISTS disabled_at timestamptz;
ALTER TABLE public.quiz_student_sessions ADD COLUMN IF NOT EXISTS disabled_by text;
ALTER TABLE public.quiz_student_sessions DROP CONSTRAINT IF EXISTS quiz_student_sessions_disabled_reason_check;
ALTER TABLE public.quiz_student_sessions ADD CONSTRAINT quiz_student_sessions_disabled_reason_check CHECK (disabled_reason IS NULL OR disabled_reason IN ('absent','cheating'));

-- A disabled session can never become active, requested or approved: the status stays 'blocked'
-- (a student who already submitted keeps 'completed'). This covers a retake request or approval too.
CREATE OR REPLACE FUNCTION public.guard_disabled_session() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF NEW.disabled_reason IS NOT NULL AND NEW.status <> 'completed' THEN NEW.status := 'blocked'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_disabled_session ON public.quiz_student_sessions;
CREATE TRIGGER guard_disabled_session BEFORE UPDATE ON public.quiz_student_sessions
FOR EACH ROW EXECUTE FUNCTION public.guard_disabled_session();

CREATE OR REPLACE FUNCTION public.quiz_attendance_action(_quiz_id uuid, _action text, _payload text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; p jsonb; target uuid; why text; s public.quiz_student_sessions;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'quiz not available'; END IF;
 IF NOT (public.is_super_admin() OR (public.is_active_admin() AND lower(q.admin_email) = lower(public.current_email()))) THEN
   RAISE EXCEPTION 'Only the quiz owner or the super admin can manage attendance.';
 END IF;
 IF _action IN ('disable','enable') THEN
   BEGIN
     p := coalesce(nullif(_payload,''),'{}')::jsonb;
     target := (p->>'user_id')::uuid;
   EXCEPTION WHEN others THEN RAISE EXCEPTION 'Invalid student.';
   END;
   IF target IS NULL THEN RAISE EXCEPTION 'Invalid student.'; END IF;
   -- Same lock the student's own actions take, so a disable cannot race a begin/submit.
   PERFORM pg_advisory_xact_lock(hashtextextended(_quiz_id::text || target::text, 0));
   SELECT * INTO s FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = target FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'This student has not opened the quiz.'; END IF;
   IF _action = 'disable' THEN
     why := p->>'reason';
     IF why IS NULL OR why NOT IN ('absent','cheating') THEN RAISE EXCEPTION 'Choose a reason: absent or cheating.'; END IF;
     UPDATE public.quiz_student_sessions SET disabled_reason = why, disabled_at = now(), disabled_by = public.current_email(),
       status = CASE WHEN status = 'completed' THEN status ELSE 'blocked' END
     WHERE quiz_id = _quiz_id AND user_id = target;
   ELSE
     -- Enabling reopens the way back in: the student starts again as an approved retake.
     UPDATE public.quiz_student_sessions SET disabled_reason = NULL, disabled_at = NULL, disabled_by = NULL,
       status = CASE WHEN status = 'completed' THEN status ELSE 'approved' END,
       requested_at = NULL
     WHERE quiz_id = _quiz_id AND user_id = target;
   END IF;
 ELSIF _action <> 'attendance' THEN
   RAISE EXCEPTION 'invalid attendance action';
 END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
   'user_id',x.user_id,'email',x.email,'student_name',x.student_name,'roll_number',x.roll_number,
   'status',x.status,'started_at',x.started_at,'last_seen_at',x.last_seen_at,
   'disabled_reason',x.disabled_reason,'disabled_at',x.disabled_at,
   'submitted',EXISTS(SELECT 1 FROM public.attempts a WHERE a.quiz_id = x.quiz_id AND a.user_id = x.user_id)
 ) ORDER BY x.roll_number, x.student_name) FROM public.quiz_student_sessions x WHERE x.quiz_id = _quiz_id),'[]'::jsonb);
END $$;
REVOKE EXECUTE ON FUNCTION public.quiz_attendance_action(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.quiz_attendance_action(uuid,text,text) TO authenticated,service_role;

-- quiz_session_action from 0016, plus the attendance actions and disabled_reason in its answer.
CREATE OR REPLACE FUNCTION public.quiz_session_action(_quiz_id uuid, _action text, _name text DEFAULT '', _roll text DEFAULT '', _token uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quizzes; s public.quiz_student_sessions; first_start timestamptz;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
 -- Quiz settings (0016): admin only, _name carries the settings JSON.
 IF _action IN ('settings','settings_set') THEN RETURN public.quiz_settings_action(_quiz_id, _action, _name); END IF;
 -- Attendance (0018): admin only, _name carries the JSON.
 IF _action IN ('attendance','disable','enable') THEN RETURN public.quiz_attendance_action(_quiz_id, _action, _name); END IF;
 SELECT * INTO q FROM public.quizzes WHERE id = _quiz_id FOR SHARE;
 -- Result review (0015) needs no student session lock and also answers after "Delete file".
 IF _action IN ('review','review_on','review_off') THEN RETURN public.quiz_review_action(_quiz_id, _action); END IF;
 IF NOT FOUND OR q.file_deleted THEN RAISE EXCEPTION 'quiz not available'; END IF;
 -- Serialize first starts and all state transitions for this student/quiz.
 PERFORM pg_advisory_xact_lock(hashtextextended(_quiz_id::text || auth.uid()::text, 0));
 SELECT * INTO s FROM public.quiz_student_sessions WHERE quiz_id = _quiz_id AND user_id = auth.uid() FOR UPDATE;
 IF _action NOT IN ('status','begin','heartbeat','request') THEN RAISE EXCEPTION 'invalid session action'; END IF;
 IF s.status = 'active' AND (_action IN ('status','heartbeat')) AND (s.session_token IS DISTINCT FROM _token OR s.last_seen_at < now() - interval '3 minutes') THEN
   UPDATE public.quiz_student_sessions SET status = 'blocked' WHERE quiz_id = _quiz_id AND user_id = auth.uid() RETURNING * INTO s;
   INSERT INTO public.quiz_focus_violations(quiz_id,user_id,email,student_name,roll_number,event_type) VALUES(_quiz_id,auth.uid(),s.email,s.student_name,s.roll_number,'session_reopened');
 END IF;
 IF _action = 'begin' THEN
   IF q.status NOT IN ('draft','live') THEN RAISE EXCEPTION 'The admin must start this quiz before you can take it.'; END IF;
   IF EXISTS(SELECT 1 FROM public.attempts WHERE quiz_id = _quiz_id AND user_id = auth.uid()) THEN RAISE EXCEPTION 'already submitted'; END IF;
   IF length(trim(coalesce(_name,''))) = 0 OR length(trim(coalesce(_roll,''))) = 0 THEN RAISE EXCEPTION 'name and roll number required'; END IF;
   IF s.user_id IS NOT NULL AND s.status <> 'approved' THEN
     IF s.status = 'active' THEN
       UPDATE public.quiz_student_sessions SET status = 'blocked' WHERE quiz_id = _quiz_id AND user_id = auth.uid() RETURNING * INTO s;
       INSERT INTO public.quiz_focus_violations(quiz_id,user_id,email,student_name,roll_number,event_type) VALUES(_quiz_id,auth.uid(),s.email,s.student_name,s.roll_number,'session_reopened');
     END IF;
     RETURN jsonb_build_object('status',s.status,'disabled_reason',s.disabled_reason,'server_now',now());
   END IF;
   IF q.status = 'live' AND now() > public.quiz_session_ends_at(q.started_at, q.duration_minutes) THEN
     RAISE EXCEPTION 'Your quiz time is over.';
   END IF;
   -- The session keeps the student's first join for the record; the deadline comes from the quiz.
   first_start := CASE WHEN q.status <> 'live' THEN NULL
     WHEN s.started_at IS NULL OR q.started_at IS NULL OR s.started_at < q.started_at THEN now()
     ELSE s.started_at END;
   INSERT INTO public.quiz_student_sessions(quiz_id,user_id,email,student_name,roll_number,started_at)
   VALUES(_quiz_id,auth.uid(),public.current_email(),left(trim(_name),120),left(trim(_roll),60),CASE WHEN q.status = 'live' THEN now() ELSE NULL END)
   ON CONFLICT(quiz_id,user_id) DO UPDATE SET status = 'active', session_token = gen_random_uuid(), last_seen_at = now(),
   started_at = first_start,
   attempt_number = public.quiz_student_sessions.attempt_number + 1,
   student_name = EXCLUDED.student_name, roll_number = EXCLUDED.roll_number, requested_at = NULL
   RETURNING * INTO s;
 ELSIF _action = 'heartbeat' AND s.status = 'active' AND s.session_token = _token THEN
   UPDATE public.quiz_student_sessions SET last_seen_at = now(), started_at = coalesce(started_at,CASE WHEN q.status = 'live' THEN now() ELSE NULL END) WHERE quiz_id = _quiz_id AND user_id = auth.uid() RETURNING * INTO s;
 ELSIF _action = 'request' THEN
   IF s.status IS NULL OR s.status NOT IN ('active','blocked','rejected','requested') THEN RAISE EXCEPTION 'No interrupted attempt to request.'; END IF;
   IF s.disabled_reason IS NOT NULL THEN RAISE EXCEPTION 'The admin has disabled you for this quiz.'; END IF;
   IF q.status = 'ended' THEN RAISE EXCEPTION 'The admin must restart this quiz first.'; END IF;
   UPDATE public.quiz_student_sessions SET status = 'requested', requested_at = coalesce(requested_at,now()), reviewed_at = NULL, reviewed_by = NULL WHERE quiz_id = _quiz_id AND user_id = auth.uid() RETURNING * INTO s;
 END IF;
 RETURN jsonb_build_object('status',coalesce(s.status,'new'),'token',CASE WHEN _action = 'begin' AND s.status = 'active' THEN s.session_token ELSE NULL END,
   'started_at',CASE WHEN q.status = 'draft' THEN NULL ELSE q.started_at END,'name',s.student_name,'roll',s.roll_number,
   'duration_minutes',q.duration_minutes,'quiz_status',q.status,'review_enabled',q.review_enabled,
   'disabled_reason',s.disabled_reason,'server_now',now());
END $$;
REVOKE EXECUTE ON FUNCTION public.quiz_session_action(uuid,text,text,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.quiz_session_action(uuid,text,text,text,uuid) TO authenticated,service_role;

-- Check: the columns exist and quiz_session_action has_attendance = true.
SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'quiz_student_sessions' AND column_name LIKE 'disabled_%';
SELECT position('quiz_attendance_action' IN p.prosrc) > 0 AS has_attendance
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'quiz_session_action';
