import { useLocation } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useMyPackage } from "@/lib/packages";

const DEVELOPER_URL = "https://weconnectinnovativesolutions.com/";

export function DevCredit(): ReactElement | null {
  const { pathname } = useLocation();
  // Reads the package the admin page already loaded; it never asks for it itself.
  const pkg = useMyPackage(false);
  if (pathname.startsWith("/quiz/") || (pathname === "/admin" && pkg.data?.hideAppBranding === true)) {
    return null;
  }
  return (
    <div className="pointer-events-none fixed bottom-3 right-3 z-50">
      <div className="dev-credit-pill pointer-events-auto relative flex flex-wrap items-center gap-1 overflow-hidden rounded-full border border-border bg-card/90 px-3 py-1 text-xs text-muted-foreground shadow-sm">
        <span
          aria-hidden="true"
          className="dev-credit-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-primary/20 to-transparent"
        />
        <span>Developed by</span>
        <a
          href={DEVELOPER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="transition-colors hover:text-primary hover:underline"
        >
          WeConnect Innovative Solutions
        </a>
      </div>
    </div>
  );
}
