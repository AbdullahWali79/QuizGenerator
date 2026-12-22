import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import type { ReactElement } from "react";
import { GoogleButton } from "@/components/quiz/GoogleButton";
import { getNeon } from "@/integrations/neon/client";
import { RETURN_KEY } from "@/lib/session";

export function SignInCard(): ReactElement {
  const navigate = useNavigate();
  useEffect(() => {
    function go(): void {
      const target = sessionStorage.getItem(RETURN_KEY);
      sessionStorage.removeItem(RETURN_KEY);
      if (target !== null && target.startsWith("/quiz/")) {
        window.location.assign(target);
        return;
      }
      void navigate({ to: "/dashboard", replace: true });
    }
    void (async (): Promise<void> => {
      const { data } = await getNeon().auth.getSession();
      if (data.session !== null) {
        go();
      }
    })();
    const { data } = getNeon().auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session !== null) {
        go();
      }
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, [navigate]);

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <img
            src="/weconnect-logo-full.png"
            alt="WeConnect Innovative Solutions logo"
            width={800}
            height={560}
            className="mx-auto mb-4 h-32 w-auto object-contain"
          />
          <h1 className="font-display text-4xl font-semibold text-primary">Quiz-WCIS</h1>
          <p className="mt-1 text-sm font-medium text-foreground">We Connect Innovative Solutions</p>
          <p className="mt-2 text-muted-foreground">
            Online quizzes — admins create quizzes from Excel, and students sign in with Google to take them.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
          <GoogleButton />
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Admins and students can both sign in with this button.
          </p>
        </div>
        <nav aria-label="Legal links" className="mt-5 flex justify-center gap-4 text-xs text-muted-foreground">
          <Link to="/privacy" className="underline-offset-4 hover:text-primary hover:underline">
            Privacy Policy
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/terms" className="underline-offset-4 hover:text-primary hover:underline">
            Terms of Service
          </Link>
        </nav>
      </div>
    </main>
  );
}

