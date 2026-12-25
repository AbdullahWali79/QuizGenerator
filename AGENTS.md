<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Linting

The `lint` script runs ESLint, then Oxlint with the strict rule set in
`tools/oxlint/strict.ts`, which `oxlint.config.ts` loads. Run it after
changing code and fix each finding in the code: do not disable a rule, add an
ignore, or add a cast to make it pass. The set is stricter than a usual React
setup: no `as` casts, `any` or `console`; named imports, not `import * as`;
return types on exports; braces on every `if`; explicit conditions
(`value !== null`, not `value`). Some rules read types, so fix type errors
first. `oxlint.config.ts` turns off the rules the starter files and
`src/components/ui/` break as shipped: add nothing to those lists. Oxlint
skips the files Lovable Cloud and Lovable Auth generate under
`src/integrations/`. Both tools skip the Lovable Emails files
(`src/routes/lovable/email/`, `src/routes/email/unsubscribe.ts`,
`src/lib/email-templates/`), companion apps (`expo/`, `mobile/`, `desktop/`),
`.lovable/` and agent tooling folders. The script reports ESLint errors only;
formatting is a warning, which `bunx eslint .` shows and `bunx eslint --fix .`
applies. Oxlint runs only after ESLint passes. When Lovable reports a `lint`
build error, that is this script failing after your last edit. The rules
belong to this project, so change one only when the user asks for a different
standard. Only Oxlint loads `tools/oxlint/`, `@cloudflare/oxlint-config`,
`@oxlint/plugins` and `oxlint-tsgolint`, so keep them even when a tool reports
them unused.

## Quiz app rules
- The database and login are on Neon (project `blue-paper-81749094`), not Supabase: Neon Auth (Google sign-in) and the Neon Data API, reached through `getNeon()` in `src/integrations/neon/client.ts` (supabase-js-compatible `.auth`, `.from`, `.rpc`). Schema setup order is in `db/neon/README.md`; `current_email()` reads only a verified email from `neon_auth.user`. The server build swaps the Neon client for `server-stub.ts` (`vite.config.ts`) because the package calls `crypto.randomUUID()` on load, which Cloudflare Workers refuse; never call `getNeon()` during server rendering. Why: owner moved the app off Lovable Cloud to Neon and Cloudflare Workers.
- Roles come from email: super admin email in `app_config`, admins in `admins` (active flag); checked by `is_super_admin()`/`is_active_admin()` SQL functions. Why: admins are added by email before they ever sign in.
- Answer keys never reach students while a quiz can still be taken: students read quizzes only via `student_get_quiz` RPC and submit via `submit_attempt`, which scores server-side. The one exception is answer review of a student's own submitted questions (`quiz_session_action` `review`), timed by `quizzes.review_mode` chosen while the quiz is a draft (`docs/sql/0016_quiz_create_options.sql`): `manual` (default) opens once the quiz is ended and its owner admin or the super admin switches on "Allow review" (`quizzes.review_enabled`, `docs/sql/0015_student_result_review.sql`); `after_end` switches review on by itself when the quiz ends; `after_submit` shows each student their review right after they submit, which the create card warns may leak answers to classmates still taking it. The `guard_quiz_review` trigger switches review off on a restart or "Delete file". Admins download an answer-key PDF read from `quizzes` directly. Why: a PDF shared during a live quiz would leak every answer, so live review happens only when the owner chooses it.
- "Delete file" clears questions/answer_key and sets `file_deleted`; attempts stay. Only after that can any active admin or the super admin "Delete quiz" permanently (confirm dialog), which removes the quiz with its attempts, sessions and focus reports via ON DELETE CASCADE; the `quizzes delete` policy requires `file_deleted` (`docs/sql/0010_permanent_quiz_delete.sql`, widened to any active admin by `docs/sql/0011_any_admin_quiz_delete.sql`). Why: save space, keep history until an admin chooses to clear an old quiz, and never let a live/draft quiz vanish in one click.
- Excel parsing (`read-excel-file`) and PDF (`jspdf`) run in the browser only; the uploaded file itself is never stored.
- Quiz focus mode uses browser fullscreen and event detection, never claims OS-level locking; focus reports are authenticated RPC writes with admin-only reads and are kept independently of submitted attempts so unsubmitted exits remain visible.
- Interrupted quiz access is enforced by server-side student sessions; a fresh in-memory session token and owner/super-admin approval are required for retakes. Why: reloads and other devices must not bypass the interruption lock, and interrupted attempts must not overwrite submitted records.
- Question/option shuffling happens in the student's browser; answers are always submitted keyed by the original question and option index so server-side scoring is unchanged. Why: answer keys never leave the server.
- Admins edit questions, timer and shuffle settings only while a quiz is in draft. Why: live students must see a stable quiz. One exception: while a quiz is live, the owner admin or super admin may "Add time" (only increase `duration_minutes`, enforced by the `guard_quiz_duration` trigger); students pick it up from the heartbeat.
- One shared timer: every student's deadline = quiz `started_at` + `duration_minutes`, the same time the admin's countdown shows. `started_at` is stamped with the server's `now()` by the `stamp_quiz_start` trigger whenever a quiz goes live, never by a browser clock. Browsers count down with the server's clock (`server_now` from `quiz_session_action`, offset in `src/lib/server-clock.ts`), never the device's own. Approved retakes, reloads and other devices never move the deadline; late joiners get only the time left; `begin` refuses once the time is over; "End quiz" ends it for everyone; only a restart of an ended quiz gives a fresh start. `student_get_quiz`/`submit_attempt` enforce the deadline with the same 3-minute grace (`docs/sql/0013_shared_server_timer.sql`). Why: students must see the admin's time, a retake must never give extra time, and a wrong device clock once showed 0:00 and auto-submitted an empty quiz.
- Minimum time before submit (`quizzes.min_submit_minutes`, draft-only, `docs/sql/0017_min_submit_time.sql`): students cannot submit until that many minutes after the shared `started_at`; the browser locks the Submit button and `submit_attempt` refuses earlier submissions (30 s slack for the clock estimate). The lock never reaches past the deadline and never applies once the quiz has ended, so time-up and "End quiz" submissions are always accepted; when every per-question timer has run out the browser waits and submits when the lock ends. Why: owner requirement that nobody leaves a long quiz early, without ever losing answers at the deadline.
- Question order is shuffled per student unless the admin turns off `shuffle_questions` while the quiz is a draft (on by default); ended quizzes can be restarted until their file is deleted. Why: owner requirement.
- Justification mode and its minimum word count (`quizzes.min_justification_words`, 0 = any reason; counted the same way in `src/lib/quiz-justification.ts` and `submit_attempt`) are draft-configurable; submit_attempt validates reasons for selected options and stores question/option/reason snapshots on attempts. Expired answers without reasons become unanswered; scoring still uses options only. Why: enforce required reasons without breaking timers or permanent results.
- Question images live in the existing questions JSON as browser-normalized image data or validated HTTPS links; use the shared question schema and image renderer in admin and student views. Why: preserve RPC access, scoring and image cleanup when questions are deleted without storing original uploads.
- A lost connection never closes a quiz in the browser: the heartbeat keeps retrying and only a server answer that the session is not active closes it. `SERVER_SESSION_GRACE_MS` in `src/lib/quiz-session.ts` must match the server's last-seen window (`3 minutes` in `quiz_session_action`, `student_get_quiz`, `submit_attempt`, set by `docs/sql/0009_connection_grace_window.sql`). Quiz progress is kept in localStorage and cleared after submission. Why: network drops and power cuts must not cost students their answers or count as cheating.
- Focus violations record the question the student was on (`quiz_focus_violations.question_index`, original index, `docs/sql/0019_focus_question_index.sql`); the admin's justifications view and PDF flag those questions ("Restricted key used", "Retake requested") so the teacher can hold a viva on them. The student page falls back to the old `interrupt_quiz_session` call and the results panel to the old query until 0019 is applied. Why: teachers need to see which question a student tried to cheat on, not just that they left focus.
- Unsubmitted attempts still get a result: the student's browser autosaves answers to `quiz_answer_drafts` (`save_attempt_draft`, every ~10 s and when the quiz closes), and once the quiz has ended or passed its deadline plus 3-minute grace, the owner admin or super admin opening Results runs `finalize_quiz_attempts`, which scores the draft exactly like `submit_attempt` (`docs/sql/0020_auto_finalize_unsubmitted.sql`). Missing/short required justifications become unanswered; disabled students are skipped. Why: a power cut or restricted key must not cost a student the answers already solved.
- Admins pay for monthly packages (`docs/sql/0021_admin_packages.sql`): Basic Rs 1,000 and Pro Rs 2,000 (Pro adds the admin's own logo on their page and the student quiz page via `quiz_logo`, and the admin's own watermark text on the student quiz page and all quiz PDFs via `quiz_watermark`, `docs/sql/0023_admin_watermark.sql`; the student-identity watermark stays on every package). Prices live in `plan_price()` and `src/lib/packages.ts` and must match. Any signed-in user (students too, on the dashboard; `docs/sql/0022_self_serve_packages.sql`) pays by bank transfer to the account the super admin sets on the Payments tab, then sends transaction ID, bank and account holder (`request_package`); the super admin verifies or rejects (`review_package_payment`), and a verified payment makes the payer an active admin and opens one month after any month still running. Without an open package (`active_plan`) an admin cannot insert a quiz (`quizzes insert` policy) or start a draft (`guard_quiz_package` trigger), but keeps old quizzes, results, ending and deleting files; the super admin needs no package. The super admin can delete the files of all non-live quizzes of one admin (`delete_admin_quiz_files`, results kept) and download that admin's results backup as CSV. Why: owner made the app paid and wants old files cleared while results stay.
- Basic allows 4 quizzes a month and 40 students per quiz; Pro is unlimited (`docs/sql/0024_basic_limits.sql`, numbers repeated in `src/lib/packages.ts`). Limits are stamped on a payment when it is sent (`package_payments.quiz_limit`/`student_limit`, NULL = no limit), so payments sent earlier stay unlimited. A quiz counts once, at its first start (`quiz_starts`, which outlives a deleted quiz); drafts and restarts are free. The `guard_quiz_package` and `guard_quiz_student_limit` triggers enforce both; students already in a quiz always pass. The admin page reminds from 3 days before the package ends unless a payment is pending or already renewed. Why: owner wants a real difference between packages without changing what earlier buyers paid for.
- Premium (Rs 3,000, `docs/sql/0025_premium_package.sql`) is everything in Pro plus AI questions, question bank, quiz copy, question analysis, marks and certificates. The database enforces it (`require_premium()`, `guard_quiz_marking`); question analysis alone is only hidden in the UI because the admin can already read that data. `active_plan()` picks the best open plan by `plan_rank()`.
- Marks: a question's marks live in the questions JSON (`marks`, missing = 1) and `quizzes.negative_marks` is taken off per wrong answer (draft only, total never below 0). `attempts.score`/`total` always stay the count of correct answers and questions; `stamp_attempt_marks` fills `attempts.marks`/`max_marks` (NULL = plain marking) on every insert, so `submit_attempt` and `finalize_quiz_attempts` need no marking code. Show and grade results through `finalScore()`/`attemptBreakdown()` in `src/lib/quiz-results.ts`. `quizzes.certificate_percent` can change any time; certificates are drawn on a canvas in the browser because PDF fonts cannot show Urdu.
- AI questions run in the one server function `src/lib/ai-questions.functions.ts` (logic in `ai-questions.server.ts`) on Lovable's gateway (`LOVABLE_API_KEY`, optional `AI_MODEL`, Worker secrets). It reserves questions with `ai_begin` and settles them with `ai_finish` (300 a package month); the reservation id must never be sent to the browser, or a user could release used questions. PDFs are read to text in the browser and never uploaded. AI questions only reach a quiz after the teacher ticks them, and only as a draft.
- The super admin controls each admin from the sliders button in the Admins list (`docs/sql/0026_super_admin_controls.sql`, `src/lib/admin-controls.ts`): remove the package (ends every open and future month; payments stay in the history), switch off single features (`admins.blocked_features`, ids must match `FEATURES`), hide the student-identity watermark and the Quiz-WCIS/We Connect branding on any package, and replace the package's quiz, student and AI limits (NULL = the package's own, 0 = no limit, AI has no "no limit"). `open_package()` applies the limits, so every limit check must read them from it. Blocking a feature stops new use only: marks and certificates already set on a quiz stay. Ask `openFeatures()` in the UI, never the plan name. Why: owner wants to decide per admin what a package gives.
