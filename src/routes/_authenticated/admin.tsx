import { createFileRoute, Navigate } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { AppHeader } from "@/components/quiz/AppHeader";
import { QuizManager } from "@/components/quiz/QuizManager";
import { useMe } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Admin — Quiz-WCIS" },
      { name: "description", content: "Manage your Excel quizzes and student results." },
      { property: "og:title", content: "Admin — Quiz-WCIS" },
      { property: "og:description", content: "Manage your Excel quizzes and student results." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPage,
});

function AdminPage(): ReactElement {
  const { data } = useMe();
  if (data === undefined) {
    return <div className="p-8 text-muted-foreground">Loading...</div>;
  }
  if (data.role !== "admin") {
    return <Navigate to="/dashboard" replace />;
  }
  return (
    <div className="min-h-screen">
      <AppHeader subtitle="Admin" email={data.email} />
      <main className="mx-auto max-w-6xl px-4 py-8">
        <QuizManager canCreate adminFilter={data.email} />
      </main>
    </div>
  );
}
