# Project Report — QuizFlow (`Quiz-WCIS`)

## 1. Executive Summary
**QuizFlow** (`Quiz-WCIS`) is a full-stack online quiz platform built with TanStack Start, React 19, TypeScript, and Supabase, and deployed to Cloudflare Workers. It allows instructors to upload Excel-based MCQ and True/False quizzes, run timed single-question assessments with fullscreen focus monitoring and server-enforced retake locks, and export PDF/CSV grade reports.

---

## 2. Implementation & Configuration Summary
- **External Supabase Integration**:
  - Connected to Supabase project `unmhgotpuudlywfofmyo` via `.env`.
  - Updated `src/components/quiz/GoogleButton.tsx` to use standard `supabase.auth.signInWithOAuth({ provider: "google" })` so authentication works independently outside Lovable Cloud.
  - Database schema is defined across 8 PostgreSQL migrations (`drizzle/migrations/0000`–`0007`) with RLS and `SECURITY DEFINER` RPCs.
- **200-User Concurrency & Exam Features**:
  - All authenticated routes use `ssr: false`, offloading rendering, Excel parsing (`read-excel-file`), shuffling, and PDF generation (`jspdf`) to the client browser.
  - Waiting-room polling in `src/routes/_authenticated/quiz.$quizId.tsx` was tuned from `3000` ms to `8000` ms, and active `heartbeat` checks tolerate transient connection blips (< 30s) without falsely locking out students.
  - **Auto-Save Progress**: Real-time `sessionStorage` persistence (`src/lib/quiz-progress.ts`) restores `current`, `answers`, `justifications`, and shuffle orders across refreshes/interruptions.
  - **Early Submission & Result Breakdown**: Confirmation modal (`SubmitConfirmDialog.tsx`) and shared Total / Attempted / Correct / Wrong / Skipped / Score breakdown (`src/lib/quiz-results.ts`, `ResultBreakdownGrid.tsx`) across Student Result, Admin Results Table, and PDF Report.
  - **Question Bank Sampling**: Admin UI & server validation for `Questions per Student` (`questions_per_attempt`) with server-side random assignment (`docs/sql/0008_sampling_and_timer.sql`).
  - **Flexible Per-Question Timer**: `Question Time (Seconds)` supports `0` (disabled per-question timer with free **Previous** / **Next** navigation in `QuizQuestionRunner.tsx`) as well as strict `5–3600`s countdowns.

---

## 3. Verification Results

### 3.1 Automated Tests (`npm test`)
Ran Vitest (`v4.1.12`) across all 13 test suites — **58 / 58 tests passed**:
- `src/test/focus-mode.test.ts` (3 tests)
- `src/test/quiz-parse.test.ts` (5 tests)
- `src/test/quiz-justification.test.ts` (5 tests)
- `src/test/quiz-session.test.ts` (7 tests)
- `src/test/results-pdf.test.ts` (4 tests)
- `src/test/quiz-focus-mode.test.tsx` (7 tests)
- `src/test/shuffle.test.ts` (2 tests)
- `src/test/app-routing.test.tsx` (1 test)
- `src/test/quiz-progress.test.ts` (6 tests)
- `src/test/quiz-results.test.ts` (5 tests)
- `src/test/early-submit.test.tsx` (3 tests)
- `src/test/quiz-settings.test.ts` (7 tests)
- `src/test/quiz-question-runner.test.tsx` (3 tests)

### 3.2 Linting (`npm run lint`)
Ran `eslint . --quiet && oxlint` across 105 files (341 rules):
- **0 errors**
- 1 pre-existing warning on auto-generated `drizzle/schema.ts` (`unicorn/no-empty-file`), which is intentionally left blank per Lovable rules.

### 3.3 Production Build (`npm run build`)
- Built client and SSR bundles with Vite (`v8.1.7`) and Nitro (`3.0.260603-beta`).
- Output generated in `.output/` with Cloudflare Worker config at `.output/server/wrangler.json` and `.wrangler/deploy/config.json`.
- Verified live deployment at `https://alishbaiqbal123-quizflow.i-alishba1342.workers.dev/` serving HTML (`200 OK`), CSS (`/assets/styles-Bi79V6of.css`, `200 OK`), and JS (`/assets/index-DiTpkh55.js`, `200 OK`).

---

## 4. Known Considerations & Next Steps
1. **Supabase Free Tier Limits**: Free projects pause after 7 days of inactivity and include 5 GB/month egress. Wake the project before scheduled exams and prefer HTTPS image URLs over large base64 images.
2. **Roadmap Verification**: Complete manual end-to-end verification of the remaining unchecked items in `roadmap.md` (Image MCQ / Mixed Excel templates, justification mode UI edge cases, and 50-to-10 random question subset selection).
