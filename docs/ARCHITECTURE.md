# System Architecture — QuizFlow (`Quiz-WCIS`)

## 1. High-Level Architecture

```
Browser (React 19 + TanStack Start / Router / Query)
  ├── Public Routes: /, /auth (Google OAuth sign-in)
  ├── Authenticated Routes (ssr: false): /dashboard, /admin, /super, /quiz/$quizId
  └── Client-Side Engines:
        ├── Excel Parser (read-excel-file)
        ├── Focus Mode & Web Audio Alarm (focus-mode.ts, QuizFocusMode.tsx)
        └── PDF & CSV Export (jspdf, jspdf-autotable)
          │
          │ HTTPS (Supabase JS Client + JWT)
          ▼
Supabase Backend (PostgreSQL + Auth + PostgREST)
  ├── Google OAuth Provider
  ├── Tables with RLS: app_config, admins, quizzes, attempts,
  │                    quiz_focus_violations, quiz_student_sessions
  └── SECURITY DEFINER RPCs: my_role, student_get_quiz, submit_attempt,
                             quiz_session_action, interrupt_quiz_session,
                             review_quiz_retake, record_quiz_focus_violation
```

Hosting is handled by **Cloudflare Workers** (via Nitro in `vite.config.ts`), serving the SSR shell and static assets from `.output/public/`.

---

## 2. Routing Structure (`src/routes/`)
- `__root.tsx`: App shell, `<HeadContent />`, `<QueryClientProvider>`, `<Toaster />`, auth state listener (`SIGNED_IN`, `SIGNED_OUT`, `USER_UPDATED`).
- `index.tsx` (`/`) & `auth.tsx` (`/auth`): Render `SignInCard.tsx` + `GoogleButton.tsx`.
- `_authenticated/route.tsx`: Client-side auth guard (`ssr: false`); checks `supabase.auth.getUser()` and redirects unauthenticated users to `/auth`.
- `_authenticated/dashboard.tsx` (`/dashboard`): Reads `useMe()` (`my_role` RPC) and redirects `super_admin` → `/super`, `admin` → `/admin`.
- `_authenticated/admin.tsx` (`/admin`): Admin quiz dashboard (`QuizManager.tsx`).
- `_authenticated/super.tsx` (`/super`): Super Admin dashboard with tabs for **Admins**, **All quizzes**, and **All students**.
- `_authenticated/quiz.$quizId.tsx` (`/quiz/:quizId`): Student quiz runner, lobby polling (`8000` ms), heartbeat (`10000` ms), focus-mode enforcement, and submission.

---

## 3. Database Schema & Migrations (`drizzle/migrations/`)

| Migration | Purpose |
| --- | --- |
| `0000_quiz_app_schema.sql` | Core tables (`app_config`, `admins`, `quizzes`, `attempts`), RLS policies, `my_role`, `student_get_quiz`, `submit_attempt` |
| `0001_set_super_admin.sql` | Seeds `super_admin_email` in `public.app_config` |
| `0002_quiz_focus_violations.sql` | Creates `quiz_focus_violations` table and `record_quiz_focus_violation` RPC |
| `0003_per_question_seconds.sql` | Adds `question_seconds` (5–3600) to `quizzes` |
| `0004_quiz_shuffle_settings.sql` | Adds `shuffle_questions` and `shuffle_options` to `quizzes` |
| `0005_quiz_interruption_retake_approval.sql` | Creates `quiz_student_sessions`, `quiz_session_action`, `review_quiz_retake`, `interrupt_quiz_session` |
| `0006_optional_quiz_justifications.sql` | Adds `requires_justification` to `quizzes` and `justifications` to `attempts` |
| `0007_random_questions_per_student.sql` | Adds `questions_per_attempt`, `question_indices`, and `assign_session_questions` trigger |

---

## 4. Key Client Modules (`src/lib/`)
- `session.ts`: `useMe()` React Query hook wrapping `supabase.rpc("my_role")`.
- `quiz-parse.ts`: Zod `questionsSchema`, `isQuestionImage`, `rowsToQuiz`, `rowsToTrueFalseQuiz`, `resolveAnswer`, `shuffledOrder`, `gradeLabel`.
- `focus-mode.ts`: `isBlockedQuizShortcut`, `prepareQuizAlarm`, `playQuizAlarm`.
- `quiz-session.ts`: `quizSessionSchema`, `canBeginQuizSession`, `focusEventLabel`.
- `quiz-justification.ts`: `justificationResponsesSchema`, `hasJustification`, `prepareQuizAnswers`.
- `question-image.ts`: Client-side image normalization/validation helpers.
- `results-pdf.ts`: `createResultsPdf` and `downloadCsv`.
