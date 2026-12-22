-- QuizFlow: give students 3 minutes (instead of 45 seconds) to reconnect after an internet drop
-- before the server closes their quiz session.
--
-- Changes only the last-seen window inside quiz_session_action, student_get_quiz and submit_attempt.
-- The session-token check is untouched, so a reload or another device is still blocked at once.
-- It edits the functions as they are live in the database right now (not an old copy), and keeps
-- their grants. Safe to run more than once.
--
-- Keep SERVER_SESSION_GRACE_MS in src/lib/quiz-session.ts equal to this window (180_000).

DO $$
DECLARE
  fn record;
  def text;
BEGIN
  FOR fn IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('quiz_session_action', 'student_get_quiz', 'submit_attempt')
  LOOP
    def := pg_get_functiondef(fn.oid);
    IF position('interval ''45 seconds''' IN def) > 0 THEN
      EXECUTE replace(def, 'interval ''45 seconds''', 'interval ''3 minutes''');
      RAISE NOTICE 'updated %', fn.proname;
    ELSE
      RAISE NOTICE 'no 45-second window in % (left unchanged)', fn.proname;
    END IF;
  END LOOP;
END $$;

-- Check: all three rows should show has_3_minutes = true and has_45_seconds = false.
SELECT p.proname,
       position('3 minutes' IN p.prosrc) > 0 AS has_3_minutes,
       position('45 seconds' IN p.prosrc) > 0 AS has_45_seconds
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('quiz_session_action', 'student_get_quiz', 'submit_attempt')
ORDER BY p.proname;

-- To undo, run the DO block above again with '45 seconds' and '3 minutes' swapped.
