# System Requirements Specification — QuizFlow (`Quiz-WCIS`)

## 1. Functional Requirements

### 1.1 Authentication & Authorization
- **FR-01**: Users authenticate via Google OAuth using Supabase Auth (`supabase.auth.signInWithOAuth`).
- **FR-02**: Unauthenticated requests to `/_authenticated/*` routes must redirect to `/auth` and preserve `/quiz/:quizId` return paths in `sessionStorage`.
- **FR-03**: User roles (`super_admin`, `admin`, `inactive_admin`, `student`) must be resolved server-side from the authenticated JWT email (`public.my_role()`).
- **FR-04**: Only the Super Admin (configured in `public.app_config`) may add, activate, or deactivate admins in `public.admins`.

### 1.2 Quiz Authoring & Management
- **FR-05**: Admins can parse MCQ and True/False quizzes client-side from `.xlsx` spreadsheets using `read-excel-file` (`rowsToQuiz`, `rowsToTrueFalseQuiz`). Uploaded Excel files must never be stored on the server.
- **FR-06**: Admins can add, edit, or delete questions, configure duration, per-question seconds (5–3600), shuffle settings (`shuffle_questions`, `shuffle_options`), `requires_justification`, and `questions_per_attempt` only while `status = 'draft'`.
- **FR-07**: Question images must be either validated HTTPS URLs (no embedded credentials) or base64 `jpeg`/`png`/`webp` data URLs ≤ 600,000 characters (`isQuestionImage`).
- **FR-08**: Admins can transition quizzes `draft → live → ended` and restart `ended → live` while `file_deleted = false`.
- **FR-09**: Deleting a quiz file clears `questions` and `answer_key` and sets `file_deleted = true`, preserving all rows in `attempts`.

### 1.3 Quiz Execution, Security & Scoring
- **FR-10**: `answer_key` must never be exposed to students; students fetch questions only via `student_get_quiz(_quiz_id)` while `status = 'live'` and unsubmitted.
- **FR-11**: Question/option shuffling occurs in the browser, but answers are submitted keyed by original question and option indices so `submit_attempt` scores server-side.
- **FR-12**: When `questions_per_attempt` is set, the database trigger `assign_session_questions` selects a random subset of question indices per student session, and `submit_attempt` scores only those assigned questions.
- **FR-13**: When `requires_justification = true`, `submit_attempt` validates non-empty justifications (≤ 2000 chars) for selected options and stores snapshots on `attempts`.
- **FR-14**: Focus violations (`fullscreen_exit`, `tab_switch`, `keyboard_shortcut`, `menu_access`, `quiz_closed`, `session_reopened`) lock the student's `quiz_student_sessions` row (`status = 'blocked'`), play an audio alert, and require admin/super-admin approval (`review_quiz_retake`) to resume.

### 1.4 Reporting
- **FR-15**: Admins and Super Admins can view and export quiz results as PDF (`createResultsPdf`) and CSV (`downloadCsv`), including unsubmitted focus violation logs.

---

## 2. Non-Functional Requirements

### 2.1 Security & Data Integrity
- **NFR-01**: Row-Level Security (RLS) must remain enabled on `app_config`, `admins`, `quizzes`, `attempts`, `quiz_focus_violations`, and `quiz_student_sessions`.
- **NFR-02**: Privileged RPCs (`is_super_admin`, `is_active_admin`, `my_role`, `student_get_quiz`, `submit_attempt`, `record_quiz_focus_violation`, `quiz_session_action`, `review_quiz_retake`, `interrupt_quiz_session`) must be `SECURITY DEFINER` with `SET search_path = public` and `REVOKE EXECUTE ... FROM public, anon`.
- **NFR-03**: No secret keys (such as Google OAuth Client Secret or Supabase service role keys) may be committed to the repository or exposed to browser code.

### 2.2 Performance & Concurrency (200 Concurrent Users)
- **NFR-04**: All `_authenticated` routes run client-side (`ssr: false`), keeping server compute minimal during exams.
- **NFR-05**: Waiting-room polling (`quiz-session` and `student-quiz` queries) is set to `8000` ms (`8s`) and stops immediately once `ready === true` and `status === 'live'`, leaving only the `10_000` ms (`10s`) session heartbeat (~20 req/sec for 200 concurrent students).
- **NFR-06**: To stay within Supabase Free Tier egress (5 GB/month), quizzes with images should prefer external HTTPS image URLs over large base64 data URLs.

### 2.3 Code Quality & Linting
- **NFR-07**: All source changes must pass `npm run lint` (`eslint . --quiet && oxlint` with `tools/oxlint/strict.ts` — no `as` casts, no `any`, no `console`, explicit boolean conditions, braces on all `if` statements, return types on exports) and `npm test`.
