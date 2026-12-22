import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useEffect } from "react";
import type { ReactElement } from "react";
import { GoogleButton } from "@/components/quiz/GoogleButton";
import { getNeon } from "@/integrations/neon/client";
import { RETURN_KEY } from "@/lib/session";

interface PortfolioItem {
  name: string;
  role: string;
  href: string;
  image: string;
}

const PORTFOLIO_ITEMS: ReadonlyArray<PortfolioItem> = [
  {
    name: "WeConnect Innovative Solutions",
    role: "Supervision & Development",
    href: "https://weconnectinnovativesolutions.com/",
    image: "/images/weconnect-team.webp",
  },
  {
    name: "Alishba Iqbal",
    role: "Lead Full Stack Engineer",
    href: "https://alishbaiqbal123.vercel.app/",
    image: "/images/developer.png",
  },
];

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
        <section aria-labelledby="dev-team-heading" className="mt-6">
          <h2
            id="dev-team-heading"
            className="mb-3 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Development Team
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {PORTFOLIO_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col items-center rounded-2xl border border-border bg-card p-3 text-center shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
              >
                {/* Team photo, size-24 circle. */}
                <div className="size-24 shrink-0 overflow-hidden rounded-full bg-muted shadow-md">
                  <img
                    src={item.image}
                    alt={item.name}
                    width={96}
                    height={96}
                    className="size-full object-cover grayscale transition-all duration-300 group-hover:scale-[1.05] group-hover:grayscale-0"
                  />
                </div>
                <span className="mt-2.5 inline-flex items-start gap-1 text-xs font-semibold leading-snug text-foreground">
                  {item.name}
                  <ArrowUpRight
                    className="mt-0.5 size-3 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
                    aria-hidden="true"
                  />
                </span>
                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{item.role}</p>
              </a>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}

