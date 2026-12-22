# Product Requirements Document (PRD) — QuizFlow (`Quiz-WCIS`)

## 1. Product Vision
QuizFlow (`Quiz-WCIS`) enables teachers/admins to create and run timed online quizzes directly from Excel spreadsheets (or manual entry), while students sign in with Google to take proctored, distraction-minimized assessments and teachers export graded results and focus reports as PDF or CSV.

---

## 2. Target Personas & Roles
Roles are determined server-side by authenticated email via `public.my_role()`:

| Role | Identification | Capabilities |
| --- | --- | --- |
| **Super Admin** | Email matching `app_config.super_admin_email` | Manage admins (add, activate/deactivate), view all quizzes, view/export all student records across the platform |
| **Admin (Teacher)** | Active email in `public.admins` (`active = true`) | Create quizzes from Excel or manually, edit draft quizzes, start/end/restart quizzes, review retake requests, view results & focus reports, export PDF/CSV, delete quiz files |
| **Inactive Admin** | Email in `public.admins` (`active = false`) | Blocked from admin actions; sees a deactivation notice on `/dashboard` |
| **Student** | Any other authenticated Google user | Open shared `/quiz/:quizId` links, enter name & roll number, take live quizzes in focus mode, request retake if interrupted, view submitted score |

---

## 3. Core User Flows

### 3.1 Authentication & Role Routing
1. User visits `/` or `/auth` and clicks **Continue with Google** (`GoogleButton.tsx`).
2. After Google OAuth completes via Supabase Auth, `SignInCard.tsx` redirects either to a saved `/quiz/:quizId` link (stored in `sessionStorage` under `quizcui-return-to`) or to `/dashboard`.
3. `/dashboard` queries `my_role()` and routes `super_admin` → `/super`, `admin` → `/admin`, or renders the student/inactive-admin view.

### 3.2 Quiz Creation & Lifecycle (Admin)
1. **Create Draft**: Admin enters quiz title, total duration (minutes), per-question timer (seconds, 5–3600s), optional justification requirement, and uploads an Excel file (`.xlsx`) using either **MCQ** or **True/False** template (`public/downloads/quiz-template.xlsx`, `true-false-template.xlsx`).
2. **Edit Draft**: While `status = 'draft'`, the admin can add/edit/remove questions (`QuestionEditor.tsx`), attach question images (normalized data URL or HTTPS link), configure shuffle settings (`shuffle_questions`, `shuffle_options`), and set `questions_per_attempt` (random subset size from the bank).
3. **Go Live**: Admin starts the quiz (`status = 'live'`, `started_at = now()`). Editing questions/settings is locked once live.
4. **End / Restart**: Admin can end a live quiz (`status = 'ended'`) and restart it later as long as `file_deleted = false`.
5. **Delete Quiz File**: Clears `questions` and `answer_key` and sets `file_deleted = true`, while preserving `attempts` as the permanent record.

### 3.3 Student Quiz Taking & Focus Mode
1. Student opens `/quiz/:quizId`, enters **Name** and **Roll Number**, and clicks Start.
2. Server creates/activates a `quiz_student_sessions` row with a unique `session_token` and (if `questions_per_attempt` is configured) randomly assigns `question_indices` via the `assign_session_questions` trigger.
3. Browser enters **Fullscreen Focus Mode** (`QuizFocusMode.tsx`), presents one question at a time with a per-question countdown timer, and blocks restricted shortcuts (`Escape`, `Ctrl/Meta/Alt` combos, `F1–F12`, `PrintScreen`, `ContextMenu`).
4. **Interruption & Retake Lock**:
   - Exiting fullscreen, switching tabs/windows, pressing restricted keys, or opening a second session triggers an audible Web Audio alarm (`playQuizAlarm`), closes the quiz locally, logs a `quiz_focus_violations` row, and sets the server session to `blocked`.
   - Reloading or opening on another device cannot bypass the lock. The student must submit a retake request (`status = 'requested'`), and the quiz owner or Super Admin must approve it (`review_quiz_retake`) before a fresh attempt can begin.
5. **Optional Justification Mode**: When `requires_justification = true`, students must enter a text reason (1–2000 chars) for each selected answer; expired questions without a justification are recorded as unanswered (`-1`).
6. **Submission & Scoring**: `submit_attempt` scores answers server-side against `answer_key`, stores question/option/reason snapshots, and returns `score` and `total`.

### 3.4 Results & Reporting
- Admins view student scores, focus violation counts, detailed focus logs, and justification responses in `ResultsPanel.tsx`.
- Admins can export **Complete Quiz PDF** (with score distribution bar chart, student table, focus report, and justification snapshots via `jspdf` + `jspdf-autotable`) or **CSV** (`downloadCsv`).

---

## 4. Feature & Roadmap Status
Based on `roadmap.md` and the current codebase:
- **Implemented & Verified**: Super Admin & Admin management, Excel MCQ & True/False upload, Google OAuth, PDF/CSV exports, fullscreen focus mode & violation logging, per-question timers, draft question editor & shuffle settings, server-side interruption lock & retake approval, optional justification mode (`0006`), random question subset per student (`0007`), and question image schema/renderer (`QuestionImage.tsx`, `question-image.ts`).
- **Remaining Roadmap Checkoffs**: End-to-end manual verification of Image MCQ / Mixed Excel templates, justification edge cases, and 50-to-10 random subset selection in live UI.
