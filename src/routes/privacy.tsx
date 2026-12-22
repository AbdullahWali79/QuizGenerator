import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { BrandLogo } from "@/components/quiz/BrandLogo";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — Quiz-WCIS" },
      { name: "description", content: "Privacy Policy for Quiz-WCIS online quiz and assessment platform." },
      { property: "og:title", content: "Privacy Policy — Quiz-WCIS" },
      { property: "og:description", content: "Privacy Policy for Quiz-WCIS online quiz and assessment platform." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage(): ReactElement {
  return (
    <main className="min-h-screen bg-background px-4 py-12 text-foreground">
      <article className="mx-auto max-w-3xl space-y-6 rounded-xl border border-border bg-card p-6 shadow-sm sm:p-10">
        <header className="space-y-2 border-b border-border pb-5">
          <div className="flex items-center justify-between gap-3">
            <Link to="/" className="flex items-center gap-2 font-display text-xl font-semibold text-primary hover:underline">
              <BrandLogo className="size-9" />
              Quiz-WCIS
            </Link>
            <Link to="/terms" className="text-sm text-primary hover:underline">
              Terms of Service
            </Link>
          </div>
          <h1 className="font-display text-3xl font-semibold">Privacy Policy</h1>
          <p className="text-xs text-muted-foreground">Effective Date: December 8, 2026</p>
        </header>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">1. Overview</h2>
          <p className="text-muted-foreground">
            Quiz-WCIS by We Connect Innovative Solutions (&ldquo;QuizFlow&rdquo;) is an online quiz and academic assessment platform where instructors create
            timed quizzes from Excel spreadsheets and students sign in with Google to complete proctored assessments.
            This Privacy Policy explains what information we collect, how we use it, and how we protect it.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">2. Google User Data We Collect</h2>
          <p className="text-muted-foreground">
            When you click <strong>Continue with Google</strong>, we authenticate you using Google OAuth 2.0 (OpenID
            Connect) and access only your basic account identifiers:
          </p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Your Google email address (used to identify your student, admin, or super-admin role).</li>
            <li>Your unique authentication user ID issued for session management.</li>
          </ul>
          <p className="text-muted-foreground">
            Quiz-WCIS does <strong>not</strong> request access to your Gmail messages, Google Drive files, contacts,
            calendar, or any sensitive or restricted Google scopes.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">3. Assessment Information Collected</h2>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>
              <strong>Student Quiz Submissions:</strong> The student name and roll number you enter before starting a
              quiz, selected option indices, optional written answer justifications, and server-calculated scores.
            </li>
            <li>
              <strong>Quiz Focus Mode Logs:</strong> During an active quiz, browser events such as exiting fullscreen,
              switching tabs or windows, or pressing restricted shortcuts are recorded so instructors can review exam
              integrity and approve retake requests.
            </li>
            <li>
              <strong>Temporary Browser Storage:</strong> Active quiz progress and authentication session tokens are
              stored locally in your browser&apos;s <code>sessionStorage</code> and <code>localStorage</code> so brief
              network drops do not erase in-progress answers.
            </li>
            <li>
              <strong>Excel &amp; PDF Files:</strong> Excel quiz sheets uploaded by instructors and PDF/CSV result
              reports are processed directly inside the user&apos;s browser; raw Excel files are never stored on our
              servers.
            </li>
          </ul>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">4. How We Use &amp; Share Information</h2>
          <p className="text-muted-foreground">
            We use collected information strictly to authenticate users, deliver assigned quiz questions, prevent
            unauthorized retakes, calculate grades, and display results to the quiz instructor and platform
            administrators. We <strong>never</strong> sell, rent, or share user data with advertisers or unrelated third
            parties, and we do not use Google user data for advertising or AI model training.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">5. Data Security &amp; Retention</h2>
          <p className="text-muted-foreground">
            All data is transmitted over HTTPS and stored in a PostgreSQL database (Supabase) enforced by Row-Level
            Security (RLS) policies. Quiz answer keys remain strictly server-side and are never sent to student
            browsers. Instructors may delete quiz question banks after grading, and users may request access to or
            deletion of their records at any time.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">6. Contact Us</h2>
          <p className="text-muted-foreground">
            For privacy questions or data deletion requests, contact{" "}
            <a
              className="text-primary underline"
              href="https://weconnectinnovativesolutions.com/"
              target="_blank"
              rel="noopener noreferrer"
            >
              We Connect Innovative Solutions
            </a>
            .
          </p>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5 text-xs text-muted-foreground">
          <Link to="/" className="text-primary hover:underline">
            &larr; Back to Quiz-WCIS Home
          </Link>
          <Link to="/terms" className="text-primary hover:underline">
            View Terms of Service
          </Link>
        </footer>
      </article>
    </main>
  );
}
