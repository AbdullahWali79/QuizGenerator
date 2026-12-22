import { createFileRoute, Navigate } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { AppHeader } from "@/components/quiz/AppHeader";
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
  const { data, isLoading } = useMe();
  if (isLoading || data === undefined) {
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
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="font-display text-3xl font-semibold">
          {data.role === "inactive_admin" ? "Your admin account is deactivated" : "Welcome!"}
        </h1>
        <p className="mt-3 text-muted-foreground">
          {data.role === "inactive_admin"
            ? "Contact the super admin to reactivate your account."
            : "Open the quiz link shared by your teacher to take a quiz."}
        </p>
      </main>
    </div>
  );
}
