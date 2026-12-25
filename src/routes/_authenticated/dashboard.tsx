import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect } from "react";
import type { ReactElement } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AppHeader } from "@/components/quiz/AppHeader";
import { PackagePanel } from "@/components/quiz/PackagePanel";
import { Button } from "@/components/ui/button";
import { useMyPackage } from "@/lib/packages";
import { useMe } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Quiz-WCIS" },
      { name: "description", content: "View your Quiz-WCIS account and quiz access." },
      { property: "og:title", content: "Dashboard — Quiz-WCIS" },
      { property: "og:description", content: "View your Quiz-WCIS account and quiz access." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function Dashboard(): ReactElement {
  const { data, error, refetch } = useMe();
  const queryClient = useQueryClient();
  const needsPackage = data?.role === "student" || data?.role === "inactive_admin";
  const pkg = useMyPackage(needsPackage);
  const opened = pkg.data?.plan !== null && pkg.data?.plan !== undefined;
  // A verified payment makes this user an admin: read the role again so the admin page opens.
  useEffect(() => {
    if (needsPackage && opened) {
      void queryClient.invalidateQueries({ queryKey: ["me"] });
    }
  }, [needsPackage, opened, queryClient]);
  if (data === undefined && error !== null) {
    return (
      <div className="space-y-3 p-8">
        <p className="text-destructive">Could not load your account: {error.message}</p>
        <Button
          variant="outline"
          onClick={() => {
            void refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }
  if (data === undefined) {
    return <div className="p-8 text-muted-foreground">Loading...</div>;
  }
  if (data.role === "super_admin") {
    return <Navigate to="/super" replace />;
  }
  if (data.role === "admin") {
    return <Navigate to="/admin" replace />;
  }
  return (
    <div className="min-h-screen">
      <AppHeader subtitle={data.role === "inactive_admin" ? "Admin (inactive)" : "Student"} email={data.email} />
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="font-display text-3xl font-semibold">
          {data.role === "inactive_admin" ? "Your admin account is deactivated" : "Welcome!"}
        </h1>
        <p className="mt-3 text-muted-foreground">
          {data.role === "inactive_admin"
            ? "Contact the super admin to reactivate your account."
            : "Open the quiz link shared by your teacher to take a quiz."}
        </p>
        <div className="mt-10 text-left">
          <p className="mb-3 text-center text-sm text-muted-foreground">
            Teacher or institute? Buy a monthly package to create your own quizzes.
          </p>
          {pkg.error === null ? null : <p className="text-sm text-destructive">Could not load packages: {pkg.error.message}</p>}
          {pkg.data === undefined ? null : <PackagePanel pkg={pkg.data} title="Create your own quizzes" />}
        </div>
      </main>
    </div>
  );
}
