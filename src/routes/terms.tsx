import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { BrandLogo } from "@/components/quiz/BrandLogo";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Service — Quiz-WCIS" },
      { name: "description", content: "Terms of Service for using the Quiz-WCIS online quiz platform." },
      { property: "og:title", content: "Terms of Service — Quiz-WCIS" },
      { property: "og:description", content: "Terms of Service for using the Quiz-WCIS online quiz platform." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TermsPage,
});

function TermsPage(): ReactElement {
  return (
    <main className="min-h-screen bg-background px-4 py-12 text-foreground">
      <article className="mx-auto max-w-3xl space-y-6 rounded-xl border border-border bg-card p-6 shadow-sm sm:p-10">
        <header className="space-y-2 border-b border-border pb-5">
          <div className="flex items-center justify-between gap-3">
            <Link to="/" className="flex items-center gap-2 font-display text-xl font-semibold text-primary hover:underline">
              <BrandLogo className="size-9" />
              Quiz-WCIS
            </Link>
            <Link to="/privacy" className="text-sm text-primary hover:underline">
              Privacy Policy
            </Link>
          </div>
          <h1 className="font-display text-3xl font-semibold">Terms of Service</h1>
          <p className="text-xs text-muted-foreground">Effective Date: December 8, 2026</p>
        </header>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">1. Acceptance of Terms</h2>
          <p className="text-muted-foreground">
            By signing in to or using Quiz-WCIS by We Connect Innovative Solutions (&ldquo;QuizFlow&rdquo;), you agree to these Terms of Service and our{" "}
            <Link to="/privacy" className="text-primary underline">
              Privacy Policy
            </Link>
            . If you do not agree, do not access or use the platform.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">2. Permitted Educational Use &amp; Accounts</h2>
          <p className="text-muted-foreground">
            Quiz-WCIS is provided for educational quizzes, classroom tests, and institutional assessments. Users sign in
            with their own Google account. You must not impersonate another student or administrator, share an active
            quiz session across multiple devices, or attempt to extract hidden answer keys or interfere with platform
            security.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">3. Student Conduct &amp; Quiz Focus Mode</h2>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Students must enter their true name and roll number before starting an assessment.</li>
            <li>
              Live quizzes run in browser Focus Mode. Exiting fullscreen, switching tabs or applications, using
              restricted keyboard shortcuts, or closing an unsubmitted session automatically locks the attempt and logs
              a focus event for the instructor.
            </li>
            <li>
              Locked attempts cannot be resumed without explicit approval from the quiz administrator or super
              administrator.
            </li>
            <li>
              Where an instructor requires written justifications, selected options without a valid written reason are
              counted as unanswered upon time expiry or submission.
            </li>
          </ul>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">4. Instructor Content &amp; Reports</h2>
          <p className="text-muted-foreground">
            Administrators retain ownership of the quiz questions they author or upload via Excel templates and are
            responsible for ensuring they have the right to distribute that material and to handle exported PDF/CSV
            student grade reports in accordance with their institution&apos;s policies.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">5. Disclaimer &amp; Limitation of Liability</h2>
          <p className="text-muted-foreground">
            Quiz-WCIS is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis. While Quiz-WCIS includes
            local progress auto-save and transient network retries, users remain responsible for maintaining a stable
            internet connection and submitting assessments before the quiz timer expires. To the maximum extent
            permitted by law, Quiz-WCIS and its operators are not liable for indirect or consequential damages arising
            from use of the service.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">6. Contact</h2>
          <p className="text-muted-foreground">
            Questions regarding these Terms may be directed to{" "}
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
          <Link to="/privacy" className="text-primary hover:underline">
            View Privacy Policy
          </Link>
        </footer>
      </article>
    </main>
  );
}
