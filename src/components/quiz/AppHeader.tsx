import type { ReactElement } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { BrandLogo } from "@/components/quiz/BrandLogo";
import { Button } from "@/components/ui/button";
import { getNeon } from "@/integrations/neon/client";

export function AppHeader({ subtitle, email, logo = "", hideBrand = false }: { subtitle: string; email: string; logo?: string; hideBrand?: boolean }): ReactElement {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  async function signOut(): Promise<void> {
    await queryClient.cancelQueries();
    queryClient.clear();
    await getNeon().auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }
  return (
    <header className="border-b-4 border-brand-blue bg-card">
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
        <Link to="/dashboard" className="flex min-w-0 items-center gap-3">
          {logo === "" ? (
            hideBrand ? null : <BrandLogo className="size-10" />
          ) : (
            <img src={logo} alt="Logo" className="size-10 shrink-0 object-contain" />
          )}
          <div className="min-w-0">
            <div className="font-display text-xl font-semibold text-primary">{hideBrand ? "Quiz" : "Quiz-WCIS"}</div>
            <div className="truncate text-xs text-muted-foreground">
              {subtitle} · {email}
            </div>
          </div>
        </Link>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void signOut();
          }}
        >
          <LogOut className="size-4" /> Logout
        </Button>
      </div>
    </header>
  );
}
