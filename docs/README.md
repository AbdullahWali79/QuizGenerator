# QuizFlow (`Quiz-WCIS`) Documentation

Welcome to the **QuizFlow** documentation folder. QuizFlow (branded in the UI as **Quiz-WCIS**) is an online quiz management and proctored assessment web application built with **TanStack Start**, **React 19**, **TypeScript**, **Tailwind CSS v4**, and **Supabase** (PostgreSQL + Auth + RLS + RPCs), deployed on **Cloudflare Workers**.

## Document Index

| Document | Description |
| --- | --- |
| [PRD.md](./PRD.md) | Product Requirements Document: vision, personas, user flows, feature specifications, and roadmap status |
| [REQUIREMENTS.md](./REQUIREMENTS.md) | Functional and non-functional requirements, security rules, and 200-user concurrency constraints |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | System architecture, routing, database schema, RLS policies, RPC functions, and client modules |
| [PROJECT_REPORT.md](./PROJECT_REPORT.md) | Technical project report: implementation summary, test/lint verification, and deployment setup |
| [sql/0008_sampling_and_timer.sql](./sql/0008_sampling_and_timer.sql) | Idempotent Supabase SQL update for `question_seconds = 0`, `questions_per_attempt` validation, and stable retake sampling |

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** v20+ (verified on `v24.13.0`) and **npm** (`11.6.2`)
- A **Supabase** project with Google OAuth enabled and the SQL migrations in `drizzle/migrations/` (`0000`–`0007`) applied

### 1. Install Dependencies
```powershell
npm install
```

### 2. Configure Environment (`.env`)
```env
SUPABASE_PROJECT_ID="<your-project-ref>"
SUPABASE_URL="https://<your-project-ref>.supabase.co"
SUPABASE_PUBLISHABLE_KEY="<your-publishable-key>"
VITE_SUPABASE_PROJECT_ID="<your-project-ref>"
VITE_SUPABASE_URL="https://<your-project-ref>.supabase.co"
VITE_SUPABASE_PUBLISHABLE_KEY="<your-publishable-key>"
```

### 3. Run Locally
```powershell
npm run dev
```
The app runs at `http://localhost:8080/`.

### 4. Quality Checks & Production Build
```powershell
npm run lint     # ESLint + Oxlint strict checks
npm test         # Vitest unit & component tests (58 tests across 13 suites)
npm run build    # Production Vite + Nitro Cloudflare Worker build
```

---

## Tech Stack
- **Framework**: TanStack Start (`@tanstack/react-start`) + TanStack Router + TanStack Query
- **UI**: React 19, Tailwind CSS v4, Radix UI (`src/components/ui/`), Lucide icons, Sonner toasts
- **Client-Side File Processing**: `read-excel-file` (Excel import), `jspdf` + `jspdf-autotable` (PDF reports)
- **Backend / Auth / DB**: Supabase (`@supabase/supabase-js`) with PostgreSQL Row-Level Security (RLS) and `SECURITY DEFINER` RPCs
- **Deployment Target**: Cloudflare Workers via Nitro (`npx nitro deploy --prebuilt`)
